import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { eq, sql } from 'drizzle-orm'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { projects, needItems, verificationSubmissions, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'

const payout = { bankCode: 'VCB', accountName: 'NGUYEN VAN A', accountNumber: '00123456789' }
const draft = {
  name: 'Nau 100 phan com cho tre em',
  goal: 'Nau 100 phan com cho tre em tai mai am cuoi tuan.',
  beneficiaryGroup: 'Tre em', address: { provinceCode: '79', wardCode: '26800', detail: 'Điểm trường Linh Xuân' },
  startDate: '2027-01-01', endDate: '2027-01-02', payout,
  needItems: [{ label: 'Chi phi', kind: 'money', unit: 'ignored', targetQty: 500_000 }],
}

test('SCRUM-22/24 HTTP contract and transactional snapshots', async (t) => {
  const { db, close } = await openDb(null)
  let today = '2026-11-30'
  const app = createApp({
    db, secret: new TextEncoder().encode('test-project-contract-secret-at-least-32-characters'),
    devLoginEnabled: true, today: () => today,
    chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: { async complete() { return fixtureCompletion('ok') } } },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call(method: string, path: string, token?: string, body?: unknown) {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: JSON.parse(await res.text()), location: res.headers.get('location') }
  }
  async function register(email: string) {
    const response = await call('POST', '/api/auth/register', undefined, {
      name: 'Nguyen Van A', phone: '0901234567', email, password: 'test-password-123', confirmPassword: 'test-password-123',
    })
    assert.equal(response.status, 201, JSON.stringify(response.body))
    return response.body
  }
  const owner = await register('owner@example.test')
  const other = await register('other@example.test')
  const reviewer = await register('reviewer@example.test')
  await db.update(users).set({ role: 'verifier' }).where(eq(users.id, reviewer.user.id))
  let id: string

  await t.test('public administrative catalog returns the right wards and validates province codes', async () => {
    const provinces = await call('GET', '/api/locations/provinces')
    const wards = await call('GET', '/api/locations/provinces/79/wards')
    assert.equal(provinces.status, 200)
    assert.equal(provinces.body.items.length, 34)
    assert.equal(wards.status, 200)
    assert.equal(wards.body.catalogVersion, provinces.body.catalogVersion)
    assert.ok(wards.body.items.every((row: { provinceCode: string }) => row.provinceCode === '79'))
    assert.ok(wards.body.items.some((row: { code: string }) => row.code === '26800'))
    assert.equal((await call('GET', '/api/locations/provinces/7/wards')).status, 400)
    const missing = await call('GET', '/api/locations/provinces/00/wards')
    assert.equal(missing.status, 404)
    assert.equal(missing.body.error.code, 'PROVINCE_NOT_FOUND')
  })

  await t.test('catalog, draft validation, normalized VND and payout round-trip', async () => {
    const catalog = await call('GET', '/api/banks')
    assert.equal(catalog.status, 200)
    assert.equal(new Set(catalog.body.items.map((b: { code: string }) => b.code)).size, catalog.body.items.length)
    const missing = await call('POST', '/api/projects', owner.token, { ...draft, payout: null })
    assert.equal(missing.status, 422)
    assert.ok(missing.body.error.details['payout.accountNumber'])
    const malformed = await call('POST', '/api/projects', owner.token, { ...draft, payout: { ...payout, accountNumber: 123 } })
    assert.equal(malformed.status, 400)
    const longUnit = await call('POST', '/api/projects', owner.token, {
      ...draft, needItems: [{ label: 'Books', kind: 'goods', unit: 'x'.repeat(31), targetQty: 1 }],
    })
    assert.equal(longUnit.status, 400)
    const created = await call('POST', '/api/projects', owner.token, { ...draft, treasurerId: owner.user.id })
    assert.equal(created.status, 201, JSON.stringify(created.body))
    id = created.body.id
    assert.equal(created.location, `/api/projects/${id}`)
    assert.deepEqual(created.body.payout, payout)
    assert.equal(created.body.treasurer, null)
    assert.equal(created.body.needs[0].unit, 'VND')
    assert.equal(created.body.needs[0].moneyUnitReviewRequired, false)
    assert.equal(created.body.location, 'Điểm trường Linh Xuân, Phường Linh Xuân, Thành phố Hồ Chí Minh')
    assert.equal(created.body.address.wardCode, draft.address.wardCode)
    const { address, ...oldBody } = draft
    assert.equal((await call('PUT', '/api/projects/' + id, owner.token, { ...oldBody, location: 'Địa chỉ cũ' })).status, 400)
    const invalid = await call('PUT', '/api/projects/' + id, owner.token, { ...draft, address: { ...address, provinceCode: '01' } })
    assert.equal(invalid.status, 422)
    assert.ok(invalid.body.error.details['address.wardCode'])
    const read = await call('GET', `/api/projects/${id}`, owner.token)
    assert.deepEqual(read.body.payout, payout)
    assert.equal((await call('GET', `/api/projects/${id}`, other.token)).status, 404)
    assert.equal((await call('PUT', `/api/projects/${id}`, other.token, draft)).status, 404)
  })

  await t.test('create, edit and submit share the goal and per-kind target bounds', async () => {
    const input = {
      ...draft, goal: '  a  ', needItems: [
        { label: 'Sách', kind: 'goods', unit: 'quyển', targetQty: 10_000_001 },
        { ...draft.needItems[0], targetQty: 10_000_000 },
      ],
    }
    const created = await call('POST', '/api/projects', owner.token, input)
    assert.equal(created.status, 201, JSON.stringify(created.body))
    assert.equal(created.body.goal, 'a')
    const path = created.location
    assert.ok(path)
    const changeQty = (index: number, targetQty: unknown) => ({
      ...input, needItems: input.needItems.map((need, i) => i === index ? { ...need, targetQty } : need),
    })
    for (const [method, url] of [['POST', '/api/projects'], ['PUT', path]]) {
      for (const [index, qty] of [[1, 10_000_001], [0, 9_007_199_254_740_992], [0, 1.5], [0, 0], [0, -1]]) {
        const response = await call(method, url, owner.token, changeQty(index, qty))
        assert.equal(response.status, 422, JSON.stringify(response.body))
        assert.equal(response.body.error.code, 'VALIDATION_FAILED')
        assert.ok(response.body.error.details[`needItems.${index}.targetQty`])
      }
      assert.equal((await call(method, url, owner.token, changeQty(0, '12'))).status, 400)
      assert.equal((await call(method, url, owner.token, { ...input, goal: ' ' })).status, 422)
      assert.equal((await call(method, url, owner.token, { ...input, goal: 'a'.repeat(2001) })).status, 400)
    }
    const updated = await call('PUT', path, owner.token, changeQty(0, 9_007_199_254_740_991))
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    assert.equal(updated.body.needs[0].targetQty, 9_007_199_254_740_991)
    const submitted = await call('POST', path + '/submit', owner.token)
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body))
    assert.equal(submitted.body.status, 'pending_verification')
    const [round] = await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, created.body.id))
    assert.equal(round.snapshot.goal, 'a')
    assert.equal(round.snapshot.needItems[0].targetQty, 9_007_199_254_740_991)
    assert.equal(round.snapshot.needItems[1].targetQty, 10_000_000)

    const older = await call('POST', '/api/projects', owner.token, draft)
    assert.equal(older.status, 201)
    assert.ok(older.location)
    await db.update(needItems).set({ targetQty: 10_000_001 }).where(eq(needItems.projectId, older.body.id))
    const rejected = await call('POST', older.location + '/submit', owner.token)
    assert.equal(rejected.status, 422)
    assert.ok(rejected.body.error.details['needItems.0.targetQty'])
    assert.equal((await call('GET', older.location, owner.token)).body.status, 'draft')
    assert.equal((await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, older.body.id))).length, 0)
  })

  await t.test('submit snapshots once, preserves account and rejects duplicate submit', async () => {
    const results = await Promise.all([
      call('POST', `/api/projects/${id}/submit`, owner.token),
      call('POST', `/api/projects/${id}/submit`, owner.token),
    ])
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
    const snapshots = await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, id))
    assert.equal(snapshots.length, 1)
    assert.equal(snapshots[0].submissionNo, 1)
    assert.equal(snapshots[0].schemaVersion, 2)
    assert.equal(snapshots[0].snapshot.address?.wardName, 'Phường Linh Xuân')
    assert.deepEqual(snapshots[0].snapshot.payout, payout)
    assert.equal(snapshots[0].snapshot.bankName, 'Vietcombank')
    assert.ok(snapshots[0].snapshot.needItems[0].id)
    assert.equal(snapshots[0].snapshot.needItems[0].position, 0)
    assert.ok(snapshots[0].ruleAssessment.verdict)
    assert.equal((await call('PUT', `/api/projects/${id}`, owner.token, draft)).status, 409)
  })

  await t.test('resubmit creates next snapshot and old snapshot stays immutable', async () => {
    const reviewed = await call('POST', `/api/projects/${id}/review`, reviewer.token, { expectedSubmissionNo: 1, decision: 'reject', reason: 'Can bo sung ho so day du' })
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body))
    await db.update(projects).set({ addressDetail: null }).where(eq(projects.id, id))
    assert.equal((await call('POST', `/api/projects/${id}/submit`, owner.token)).status, 422)
    const updated = await call('PUT', `/api/projects/${id}`, owner.token, {
      ...draft, goal: draft.goal + ' Da bo sung.', address: { ...draft.address, detail: 'Cổng trường' },
    })
    assert.equal(updated.status, 200)
    assert.equal((await call('POST', `/api/projects/${id}/submit`, owner.token)).status, 200)
    const snapshots = await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, id))
    assert.deepEqual(snapshots.map((r) => r.submissionNo).sort(), [1, 2])
    assert.equal(snapshots.find((r) => r.submissionNo === 1)!.snapshot.goal, draft.goal)
    assert.equal(snapshots.find((r) => r.submissionNo === 1)!.snapshot.address?.detail, draft.address.detail)
    assert.equal(snapshots.find((r) => r.submissionNo === 2)!.snapshot.address?.detail, 'Cổng trường')
    await assert.rejects(db.execute(sql`delete from verification_submissions where project_id = ${id}`))
  })

  await t.test('legacy draft needs an address, while a previously pending legacy draft can be approved', async () => {
    const created = await call('POST', '/api/projects', owner.token, draft)
    const path = created.location!
    const legacyId = created.body.id
    await db.update(projects).set({ location: 'Điểm trường, Quận Gò Vấp', wardCode: null, addressDetail: null }).where(eq(projects.id, legacyId))
    const old = await call('GET', path, owner.token)
    assert.equal(old.body.location, 'Điểm trường, Quận Gò Vấp')
    assert.equal(old.body.address, null)
    const blocked = await call('POST', path + '/submit', owner.token)
    assert.equal(blocked.status, 422)
    assert.ok(blocked.body.error.details.address)
    assert.equal((await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, legacyId))).length, 0)
    await db.update(projects).set({ status: 'pending_verification' }).where(eq(projects.id, legacyId))
    const approved = await call('POST', path + '/review', reviewer.token, { decision: 'approve', expectedSubmissionNo: null })
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    assert.equal((await call('GET', path)).body.address, null)
  })

  await t.test('legacy invalid draft stays draft on submit and public projection hides payout', async () => {
    const created = await call('POST', '/api/projects', owner.token, draft)
    const legacyId = created.body.id
    await db.update(projects).set({ payout: null }).where(eq(projects.id, legacyId))
    assert.equal((await call('POST', `/api/projects/${legacyId}/submit`, owner.token)).status, 422)
    assert.equal((await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, legacyId))).length, 0)
    assert.equal((await db.select().from(projects).where(eq(projects.id, legacyId)))[0].status, 'draft')
    await db.update(projects).set({ status: 'published', payout }).where(eq(projects.id, legacyId))
    assert.equal((await call('GET', `/api/projects/${legacyId}`)).body.payout, null)
    assert.equal((await call('GET', `/api/projects/${legacyId}`, other.token)).body.payout, null)
    assert.deepEqual((await call('GET', `/api/projects/${legacyId}`, reviewer.token)).body.payout, payout)
    const [need] = await db.select().from(needItems).where(eq(needItems.projectId, legacyId))
    await db.update(needItems).set({ moneyUnitReviewRequired: true }).where(eq(needItems.id, need.id))
    const pledge = await call('POST', `/api/projects/${legacyId}/contributions`, other.token, { needItemId: need.id, quantity: 1 })
    assert.equal(pledge.status, 409)
  })

  await t.test('removing money clears payout and expired draft cannot submit', async () => {
    const created = await call('POST', '/api/projects', owner.token, draft)
    const changed = await call('PUT', `/api/projects/${created.body.id}`, owner.token, {
      ...draft, needItems: [{ label: 'Sach', kind: 'goods', unit: 'quyen', targetQty: 10 }],
    })
    assert.equal(changed.status, 200)
    assert.equal(changed.body.payout, null)
    today = '2027-01-03'
    assert.equal((await call('POST', `/api/projects/${created.body.id}/submit`, owner.token)).status, 422)
  })

  await t.test('audit write failure rolls back snapshot, assessment and status', async () => {
    today = '2026-11-30'
    const created = await call('POST', '/api/projects', owner.token, draft)
    const projectId = created.body.id
    await db.execute(sql.raw(`
      create function fail_submission_audit() returns trigger language plpgsql as $$
      begin
        if NEW.to_state = 'pending_verification' then raise exception 'TEST_AUDIT_FAILURE'; end if;
        return NEW;
      end $$;
    `))
    await db.execute(sql.raw('create trigger test_fail_submission before insert on audit_log for each row execute function fail_submission_audit()'))
    try {
      assert.equal((await call('POST', `/api/projects/${projectId}/submit`, owner.token)).status, 500)
      assert.equal((await db.select().from(verificationSubmissions).where(eq(verificationSubmissions.projectId, projectId))).length, 0)
      const result = await db.execute(sql`select (select count(*) from assessments where project_id = ${projectId}) as assessments,
        (select count(*) from audit_log where project_id = ${projectId} and to_state = 'pending_verification') as transitions`)
      assert.equal(Number(result.rows[0].assessments), 0)
      assert.equal(Number(result.rows[0].transitions), 0)
      assert.equal((await db.select().from(projects).where(eq(projects.id, projectId)))[0].status, 'draft')
    } finally {
      await db.execute(sql.raw('drop trigger test_fail_submission on audit_log'))
      await db.execute(sql.raw('drop function fail_submission_audit()'))
    }
  })
})
