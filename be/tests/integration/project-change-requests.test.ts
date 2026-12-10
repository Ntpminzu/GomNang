import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/pglite'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { openPglite } from '../../src/infrastructure/database/pglite.ts'
import { contributions, needItems, projectChangeRequests, projectPayoutVersions, projects, users, verificationDecisions, verificationSubmissions } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'
import type { ApiErrorBody, ProjectDetail, UserRef } from '@gomnang/domain/types.ts'
import type { ChangeRequestDetail } from '@gomnang/domain/project-changes.ts'

test('public project changes preserve contributions and recheck confirmed quantity before approving', async (t) => {
  const { db, close } = await openDb(null)
  const app = createApp({
    db, secret: new TextEncoder().encode('project-changes-test-secret-at-least-32-characters'),
    devLoginEnabled: true, today: () => '2026-12-01', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: null },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  async function call<T = unknown>(method: string, path: string, token?: string, body?: unknown) {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(10_000),
    })
    return { status: response.status, body: await response.json() as T }
  }
  async function register(name: string, role: 'user' | 'verifier' = 'user') {
    const { status, body } = await call<{ token: string; user: UserRef }>('POST', '/api/auth/register', undefined, {
      name, phone: '0901234567', email: `${name}@example.test`, password: 'test-password-123', confirmPassword: 'test-password-123',
    })
    assert.equal(status, 201)
    if (role === 'verifier') await db.update(users).set({ role }).where(eq(users.id, body.user.id))
    return { token: body.token as string, id: body.user.id as string }
  }
  const owner = await register('owner', 'verifier')
  const reviewer = await register('reviewer', 'verifier')
  const secondReviewer = await register('second_reviewer', 'verifier')
  const other = await register('contributor')
  const payout = { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '001234567' }
  const [project] = await db.insert(projects).values({
    name: 'Community project', goal: 'Previous public goal of the project', beneficiaryGroup: 'Students',
    location: 'Điểm trường Linh Xuân, Phường Linh Xuân, Thành phố Hồ Chí Minh',
    startDate: '2026-01-01', endDate: '2026-01-02', status: 'published', coordinatorId: owner.id, payout,
  }).returning()
  const [need, money] = await db.insert(needItems).values([
    { label: 'Books', unit: 'book', targetQty: 100, kind: 'goods', projectId: project.id, position: 0 },
    { label: 'Funding', unit: 'VND', targetQty: 100_000, kind: 'money', projectId: project.id, position: 1 },
  ]).returning()
  const [existing, active] = await db.insert(contributions).values([
    { projectId: project.id, needItemId: need.id, contributorId: other.id, quantity: 50, status: 'confirmed' },
    { projectId: project.id, needItemId: need.id, contributorId: other.id, quantity: 30, status: 'delivered' },
  ]).returning()
  const base = `/api/projects/${project.id}/change-requests`
  const patch = { needItems: [{ id: need.id, targetQty: 60 }] }
  const createRequest = (body: unknown) => call<ChangeRequestDetail>('POST', base, owner.token, body)
  const adjudicate = (id: string, token = reviewer.token, body: unknown = { decision: 'approve' }) =>
    call<ApiErrorBody>('POST', `${base}/${id}/review`, token, body)

  const denied = await call<ApiErrorBody>('POST', base, owner.token, patch)
  assert.equal(denied.status, 403)
  assert.equal(denied.body.error.code, 'USER_ROLE_REQUIRED')
  await db.update(users).set({ role: 'user' }).where(eq(users.id, owner.id))
  const missingAddress = await call<ApiErrorBody>('POST', base, owner.token, patch)
  assert.equal(missingAddress.status, 422)
  assert.ok(missingAddress.body.error.details?.address)
  const legacyGoal = 'A goal submitted for review before the address update'
  const [legacyRequest] = await db.insert(projectChangeRequests).values({
    projectId: project.id, requestedBy: owner.id, before: { goal: project.goal }, proposed: { goal: legacyGoal },
  }).returning()
  assert.equal((await adjudicate(legacyRequest.id)).status, 200)
  assert.equal((await call<ProjectDetail>('GET', '/api/projects/' + project.id)).body.address, null)
  await db.update(projects).set({ goal: project.goal }).where(eq(projects.id, project.id))

  const address = { provinceCode: '79', wardCode: '26800', detail: 'Điểm trường Linh Xuân' }
  const shift = { date: '2026-01-01', start: '08:00', end: '10:00', place: 'Cổng tập kết riêng' }
  const [volunteer] = await db.insert(needItems).values({
    label: 'Volunteer', unit: 'người', targetQty: 5, kind: 'labor', projectId: project.id, position: 2, shift,
  }).returning()
  const readPublic = () => call<ProjectDetail>('GET', '/api/projects/' + project.id)
  const invalidAddress = await call<ApiErrorBody>('POST', base, owner.token, { address: { ...address, provinceCode: '01' } })
  assert.equal(invalidAddress.status, 422)
  assert.ok(invalidAddress.body.error.details?.['address.wardCode'])
  const addressRequest = await createRequest({ address })
  assert.equal(addressRequest.status, 201, JSON.stringify(addressRequest.body))
  assert.deepEqual(addressRequest.body.before.address, { location: project.location, address: null })
  assert.equal(addressRequest.body.proposed.address?.address?.wardCode, '26800')
  assert.equal(addressRequest.body.proposed.address?.location, project.location)
  assert.equal((await readPublic()).body.location, project.location)
  assert.equal((await adjudicate(addressRequest.body.id, owner.token)).status, 403)
  assert.equal((await adjudicate(addressRequest.body.id)).status, 200)
  assert.equal((await adjudicate(addressRequest.body.id)).status, 409)
  const newAddress = addressRequest.body.proposed.address!
  assert.deepEqual((await readPublic()).body.address, newAddress.address)
  assert.deepEqual((await readPublic()).body.needs.find((n) => n.id === volunteer.id)?.shift, shift)
  const newSelection = { address: { ...address, detail: 'Điểm hẹn mới' } }
  for (const disposition of ['reject', 'withdraw'] as const) {
    const created = await createRequest(newSelection)
    assert.equal(created.status, 201)
    const result = disposition === 'reject'
      ? await adjudicate(created.body.id, reviewer.token, { decision: 'reject', reason: 'Kiểm lại nơi tập kết.' })
      : await call('POST', base + '/' + created.body.id + '/withdraw', owner.token, {})
    assert.equal(result.status, 200)
    assert.equal((await readPublic()).body.location, newAddress.location)
  }
  const conflicting = await createRequest(newSelection)
  assert.equal(conflicting.status, 201)
  await db.update(projects).set({ addressDetail: 'Đã cập nhật' }).where(eq(projects.id, project.id))
  assert.equal((await adjudicate(conflicting.body.id)).body.error.code, 'PROJECT_CONTENT_CHANGED')
  assert.equal((await call('POST', base + '/' + conflicting.body.id + '/withdraw', owner.token, {})).status, 200)
  await db.update(projects).set({ addressDetail: address.detail }).where(eq(projects.id, project.id))
  const [staleCode] = await db.insert(projectChangeRequests).values({
    projectId: project.id, requestedBy: owner.id, before: { address: newAddress },
    proposed: { address: { ...newAddress, address: { ...newAddress.address!, wardCode: '99999' } } },
  }).returning()
  assert.equal((await adjudicate(staleCode.id)).body.error.code, 'PROJECT_CONTENT_CHANGED')
  assert.deepEqual((await readPublic()).body.address, newAddress.address)
  assert.equal((await call('POST', base + '/' + staleCode.id + '/withdraw', owner.token, {})).status, 200)

  const wins = await Promise.all([createRequest(patch), createRequest(patch)])
  assert.deepEqual(wins.map((r) => r.status).sort(), [201, 409], JSON.stringify(wins))
  const pending = wins.find((r) => r.status === 201)!.body
  assert.equal(pending.before.needItems?.[0].targetQty, 100)
  assert.equal((await call('GET', `${base}/${pending.id}`, other.token)).status, 404)
  await db.update(users).set({ role: 'verifier' }).where(eq(users.id, owner.id))
  assert.equal((await adjudicate(pending.id, owner.token)).body.error.code, 'CONFLICT_OF_INTEREST')
  await db.update(users).set({ role: 'user' }).where(eq(users.id, owner.id))
  assert.equal((await adjudicate(pending.id, owner.token)).body.error.code, 'CONFLICT_OF_INTEREST')
  const live = await call<ProjectDetail>('GET', `/api/projects/${project.id}`)
  assert.equal(live.body.needs[0].targetQty, 100)
  await db.update(contributions).set({ status: 'confirmed' }).where(eq(contributions.id, active.id))
  assert.equal((await adjudicate(pending.id)).status, 422)
  assert.equal((await call<ChangeRequestDetail>('GET', `${base}/${pending.id}`, owner.token)).body.status, 'pending')
  assert.equal((await call<ChangeRequestDetail>('POST', `${base}/${pending.id}/withdraw`, owner.token, {})).body.status, 'withdrawn')
  assert.equal((await createRequest({ needItems: [{ ...patch.needItems[0], label: 'Forbidden' }] })).status, 400)
  const repair = await createRequest({ ...patch, needItems: [{ id: need.id, targetQty: 85 }], payout })
  assert.equal(repair.status, 201, JSON.stringify(repair.body))
  const approved = await adjudicate(repair.body.id)
  assert.equal(approved.status, 200, JSON.stringify(approved.body))
  const changed = await call<ProjectDetail>('GET', `/api/projects/${project.id}`)
  assert.equal(changed.body.needs[0].id, need.id)
  assert.equal(changed.body.needs[0].targetQty, 85)
  assert.equal(changed.body.needs[0].confirmedQty, 80)
  assert.equal(changed.body.payoutChangedAt, null)
  assert.equal((await db.select().from(contributions).where(eq(contributions.id, existing.id)))[0].quantity, 50)
  const swapped = await createRequest({ payout: { ...payout, accountNumber: '002345678' }, needItems: [{ id: money.id, targetQty: 110_000 }] })
  assert.equal(swapped.status, 201)
  assert.equal((await adjudicate(swapped.body.id, reviewer.token, { decision: 'reject', reason: '  ' })).status, 422)
  await db.execute(sql.raw(`create function fail_change_audit() returns trigger language plpgsql as $$
     begin raise exception 'TEST_CHANGE_AUDIT_FAILURE'; end $$`))
  await db.execute(sql.raw('create trigger fail_change_audit before insert on audit_log for each row execute function fail_change_audit()'))
  try {
    assert.equal((await adjudicate(swapped.body.id)).status, 500)
    assert.equal((await db.select().from(projects).where(eq(projects.id, project.id)))[0].payout?.accountNumber, payout.accountNumber)
    assert.equal((await db.select().from(needItems).where(eq(needItems.id, money.id)))[0].targetQty, 100_000)
    assert.equal((await call<ChangeRequestDetail>('GET', `${base}/${swapped.body.id}`, owner.token)).body.status, 'pending')
    assert.equal((await db.select().from(projectPayoutVersions)).length, 1)
  } finally {
    await db.execute(sql.raw('drop trigger fail_change_audit on audit_log'))
  }
  const race = await Promise.all([adjudicate(swapped.body.id), adjudicate(swapped.body.id, secondReviewer.token)])
  assert.deepEqual(race.map((response) => response.status).sort(), [200, 409])
  assert.match((await call<ProjectDetail>('GET', `/api/projects/${project.id}`)).body.payoutChangedAt ?? '', /Z$/)
  const versions = await db.select().from(projectPayoutVersions)
  assert.deepEqual(versions.map((version) => version.accountNumber).sort(), ['001234567', '002345678'])
  assert.equal(versions.filter((version) => version.changed).length, 1)
  const goal = 'A new and sufficiently detailed goal for the revised project'
  const goalRequest = await createRequest({ goal })
  assert.equal(goalRequest.status, 201)
  const denial = 'Lý do riêng chỉ chủ dự án và verifier được xem.'
  assert.equal((await adjudicate(goalRequest.body.id, reviewer.token, { decision: 'reject', reason: denial })).status, 200)
  const rejected = await call<ChangeRequestDetail>('GET', `${base}/${goalRequest.body.id}`, owner.token)
  assert.equal(rejected.body.reason, denial)
  const publicAfterReject = (await call<ProjectDetail>('GET', `/api/projects/${project.id}`)).body
  assert.equal(publicAfterReject.goal, project.goal)
  assert.ok(!publicAfterReject.auditLog.some((row) => row.entityId === goalRequest.body.id))
  assert.equal((await createRequest({ goal: ' ' })).status, 422)
  assert.equal((await createRequest({ goal: 'a'.repeat(2001) })).status, 400)
  for (const [id, targetQty] of [[money.id, 10_000_001], [need.id, 9_007_199_254_740_992], [need.id, 1.5], [need.id, 79]]) {
    const invalid = await call<ApiErrorBody>('POST', base, owner.token, { needItems: [{ id, targetQty }] })
    assert.equal(invalid.status, 422)
    assert.equal(invalid.body.error.code, 'VALIDATION_FAILED')
    assert.ok(invalid.body.error.details?.['needItems.0.targetQty'])
  }
  const expanded = await createRequest({
    goal: '  a  ', needItems: [{ id: need.id, targetQty: 9_007_199_254_740_991 }, { id: money.id, targetQty: 10_000_000 }],
  })
  assert.equal(expanded.status, 201, JSON.stringify(expanded.body))
  assert.equal((await adjudicate(expanded.body.id)).status, 200)
  const expandedProject = (await call<ProjectDetail>('GET', `/api/projects/${project.id}`)).body
  assert.equal(expandedProject.goal, 'a')
  assert.equal(expandedProject.needs[0].targetQty, 9_007_199_254_740_991)
  assert.equal(expandedProject.needs[1].targetQty, 10_000_000)
  const outOfDate = await createRequest({ goal })
  assert.equal(outOfDate.status, 201)
  await db.update(projects).set({ goal }).where(eq(projects.id, project.id))
  assert.equal((await adjudicate(outOfDate.body.id)).body.error.code, 'PROJECT_CONTENT_CHANGED')

  // Place the existing fixture at the expiry boundary while preserving the application write rules.
  await db.transaction(async (tx) => {
    await tx.execute(sql.raw('alter table project_payout_versions disable trigger project_payout_history_update_delete'))
    await tx.update(projectPayoutVersions).set({ approvedAt: sql`clock_timestamp() - interval '720 hours'` })
      .where(eq(projectPayoutVersions.changeRequestId, swapped.body.id))
    await tx.execute(sql.raw('alter table project_payout_versions enable trigger project_payout_history_update_delete'))
  })
  assert.equal((await call<ProjectDetail>('GET', `/api/projects/${project.id}`)).body.payoutChangedAt, null)
})

test('verified payout backfill requires an exact immutable approved round and preserves the source', async (t) => {
  const { client, close } = await openPglite(null)
  t.after(close)
  const db = drizzle(client)
  const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) })
  for (const migration of migrations.slice(0, 24)) await client.exec(migration.sql.join('\n'))
  const { rows: [owner, verifier] } = await client.query<{ id: string }>(
    `insert into users (email, display_name, role) values
     ('old_owner@example.test', 'Owner', 'user'), ('old_verifier@example.test', 'Verifier', 'verifier') returning id`,
  )
  const payout = { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '001234567' }
  const details = {
    name: 'Historical project', goal: 'Historical goal of a project', location: 'Town hall', beneficiaryGroup: 'Students',
    startDate: '2026-01-01', endDate: '2026-01-02', payout,
  }
  const { rows: [trusted, changed, legacy] } = await client.query<{ id: string }>(
    `insert into projects (name, goal, beneficiary_group, location, start_date, end_date, payout, coordinator_id, status)
     select $1, $2, $3, $4, $5::date, $6::date, $7::jsonb, $8::uuid, 'published'::project_status
     from generate_series(1, 3) returning id`,
    [details.name, details.goal, details.beneficiaryGroup, details.location, details.startDate, details.endDate, JSON.stringify(payout), owner.id],
  )
  for (const row of [trusted, changed]) {
    await db.insert(verificationSubmissions).values({
      projectId: row.id, submissionNo: 1, submittedBy: owner.id,
      snapshot: { ...details, payout: row === changed ? { ...payout, accountNumber: '777' } : payout,
        treasurerId: null, bankName: 'Vietcombank', needItems: [] },
      ruleAssessment: { verdict: 'PASS', signals: [], similarProjects: [] },
    })
  }
  const decisions = await db.insert(verificationDecisions).values([trusted, changed, legacy].map((row) => ({
    projectId: row.id, submissionNo: row === legacy ? null : 1, decision: 'approve' as const, reviewedBy: verifier.id,
  }))).returning()
  await client.exec(migrations[24].sql.join('\n'))
  const [version] = await db.select().from(projectPayoutVersions)
  assert.deepEqual([version.projectId, version.accountNumber, version.changed, version.verificationDecisionId],
    [trusted.id, payout.accountNumber, false, decisions[0].id])
  assert.equal((await db.select().from(projectPayoutVersions)).length, 1)
  await assert.rejects(client.exec("update project_payout_versions set account_number = '999'"), /immutable/)
})
