import assert from 'node:assert/strict'
import type { ApiErrorBody, ProjectDetail, UserRef } from '@gomnang/domain/types.ts'
import type { VerificationProjectDetail, VerificationSubmissionHistory } from '@gomnang/domain/verification.ts'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { eq, sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/pglite'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { openPglite } from '../../src/infrastructure/database/pglite.ts'
import { assessments, projects, users, verificationSubmissions } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'

const payout = { bankCode: 'VCB', accountName: 'CHU DU AN', accountNumber: '00123456789' }
const legacyLocation = 'Phuong Linh Trung Thu Duc'
const draft = {
  name: 'Bep an cong dong tren dia ban Phuong Linh Trung', goal: 'Nau 100 phan com cho tre em tai mai am cuoi tuan.',
  beneficiaryGroup: 'Tre em', address: { provinceCode: '79', wardCode: '26800', detail: 'Bếp ăn cộng đồng' },
  startDate: '2027-01-01', endDate: '2027-01-02',
  payout, needItems: [{ label: 'Chi phi', kind: 'money', unit: 'VND', targetQty: 500_000 }],
}
const rejection = { expectedSubmissionNo: 1, decision: 'reject', reason: 'Bo sung gio phat com.' }

test('0021 upgrades a populated 0020 schema and preserves its project and snapshot', async (t) => {
  const { client, close } = await openPglite(null)
  t.after(close)
  const db = drizzle(client)
  const migrations = readMigrationFiles({ migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) })
  for (const migration of migrations.slice(0, 21)) await client.exec(migration.sql.join('\n'))
  const { rows: [owner] } = await client.query<{ id: string }>(
    "insert into users (email, display_name, phone) values ('migration@example.test', 'Owner', '0901234567') returning id",
  )
  const { needItems: _needItems, address: _address, ...content } = draft
  const { rows: [project] } = await client.query<{ id: string }>(
    `insert into projects (name,goal,beneficiary_group,location,start_date,end_date,payout,coordinator_id,status,rejection_reason)
     values ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9) returning id`,
    [content.name, content.goal, content.beneficiaryGroup, legacyLocation, content.startDate, content.endDate,
      JSON.stringify(content.payout), owner.id, rejection.reason],
  )
  const beforeProjects = (await client.query('select * from projects')).rows
  const [submission] = await db.insert(verificationSubmissions).values({
    projectId: project.id, submittedBy: owner.id, submissionNo: 1,
    snapshot: { ...content, location: legacyLocation, treasurerId: null, bankName: 'Vietcombank', needItems: [] },
    ruleAssessment: { verdict: 'PASS', signals: [], similarProjects: [] },
  }).returning()
  assert.deepEqual((await client.query("select to_regclass('verification_decisions') as relation")).rows, [{ relation: null }])
  await client.exec(migrations[21].sql.join('\n'))
  assert.deepEqual((await client.query('select * from projects')).rows, beforeProjects)
  assert.deepEqual(await db.select().from(verificationSubmissions), [submission])
  assert.deepEqual((await client.query('select id from verification_decisions')).rows, [])
  assert.deepEqual((await client.query("select relrowsecurity from pg_class where oid = 'verification_decisions'::regclass")).rows,
    [{ relrowsecurity: true }])
  await assert.rejects(client.exec('delete from verification_submissions'), /VERIFICATION_SNAPSHOT_IMMUTABLE/)
})

test('SCRUM-34/36 verification history over HTTP', async (t) => {
  const { db, close } = await openDb(null)
  let onModelCall = async () => {}
  const app = createApp({
    db, secret: new TextEncoder().encode('verification-history-test-secret-at-least-32-characters'),
    devLoginEnabled: true, today: () => '2026-12-01', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: { async complete() {
      await onModelCall()
      return { ...fixtureCompletion('ok'), content: JSON.stringify({ verdict: 'PASS', signals: [] }) }
    } } },
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  await once(server, 'listening')
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call<T = unknown>(method: string, path: string, token?: string, body?: unknown) {
    const res = await fetch(base + path, { method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12_000),
    })
    return { status: res.status, body: await res.json() as T, cache: res.headers.get('cache-control') }
  }
  async function register(name: string, role: 'user' | 'verifier' | 'admin') {
    const res = await call<{ token: string; user: UserRef }>('POST', '/api/auth/register', undefined, {
      name, phone: '0901234567', email: `${name.toLowerCase()}@example.test`, password: 'test-password-123', confirmPassword: 'test-password-123',
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const auth = { token: res.body.token, user: { id: res.body.user.id, name: res.body.user.name } }
    if (role !== 'user') await db.update(users).set({ role }).where(eq(users.id, auth.user.id))
    return auth
  }
  const owner = await register('Owner', 'user')
  const verifier = await register('Reviewer', 'verifier')
  const otherVerifier = await register('ReviewerTwo', 'verifier')
  const other = await register('Outsider', 'user')
  const admin = await register('Moderator', 'admin')
  async function newProject(token = owner.token) {
    const res = await call<ProjectDetail>('POST', '/api/projects', token, draft)
    assert.equal(res.status, 201, JSON.stringify(res.body))
    return `/api/projects/${res.body.id}`
  }
  const idOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  async function submit(path: string, token = owner.token) {
    const res = await call('POST', `${path}/submit`, token)
    assert.equal(res.status, 200, JSON.stringify(res.body))
  }
  function expectError(res: Awaited<ReturnType<typeof call>>, status: number, code: string) {
    assert.equal(res.status, status, JSON.stringify(res.body))
    assert.ok(res.body && typeof res.body === 'object')
    assert.deepEqual(Object.keys(res.body), ['error'])
    assert.equal((res.body as ApiErrorBody).error.code, code)
  }

  await t.test('owner view and verification view enforce distinct rights', async () => {
    for (const staff of [verifier, admin]) {
      expectError(await call('POST', '/api/projects', staff.token, draft), 403, 'USER_ROLE_REQUIRED')
    }
    const ownPath = await newProject()
    assert.equal((await call('POST', `${ownPath}/claim`, verifier.token, { expectedSubmissionNo: 1 })).status, 404)
    assert.equal((await call('POST', `${ownPath}/release`, verifier.token, { expectedSubmissionNo: 1 })).status, 404)
    assert.equal((await call('POST', `/api/admin/projects/${idOf(ownPath)}/assign`, admin.token, { verifierId: verifier.user.id })).status, 404)
    await submit(ownPath)
    await db.update(projects).set({ coordinatorId: verifier.user.id }).where(eq(projects.id, idOf(ownPath)))
    assert.equal((await call('GET', ownPath, verifier.token)).status, 200)
    assert.equal((await call('GET', `${ownPath}/submissions`, verifier.token)).status, 200)
    expectError(await call('GET', `${ownPath}?view=verification`, verifier.token), 403, 'CONFLICT_OF_INTEREST')
    expectError(await call('POST', `${ownPath}/review`, verifier.token, { expectedSubmissionNo: 1, decision: 'approve' }), 403, 'CONFLICT_OF_INTEREST')
    expectError(await call('POST', `${ownPath}/ai-assessment`, verifier.token, { expectedSubmissionNo: null }), 403, 'CONFLICT_OF_INTEREST')
    expectError(await call('GET', `${ownPath}?view=verification`, owner.token), 403, 'NOT_VERIFIER')
    expectError(await call('GET', `${ownPath}?view=verification`), 401, 'AUTH_REQUIRED')
    expectError(await call('GET', `${ownPath}?view=verification&view=verification`, otherVerifier.token), 400, 'BAD_REQUEST')
    expectError(await call('GET', `${ownPath}?view=other`, otherVerifier.token), 400, 'BAD_REQUEST')
    expectError(await call('POST', `${ownPath}/ai-assessment`, otherVerifier.token, { expectedSubmissionNo: 2147483648 }), 400, 'BAD_REQUEST')
    expectError(await call('POST', `${ownPath}/review`, otherVerifier.token, { decision: 'approve', expectedSubmissionNo: '1' }), 400, 'BAD_REQUEST')

    const path = await newProject()
    expectError(await call('POST', `${path}/review`, verifier.token, rejection), 404, 'PROJECT_NOT_FOUND')
    assert.deepEqual((await call('GET', `${path}/submissions`, owner.token)).body,
      { items: [], activeSubmissionNo: null, legacyRejectionReason: null, legacyDecision: null })
    await submit(path)
    await db.update(projects).set({ treasurerId: verifier.user.id }).where(eq(projects.id, idOf(path)))
    const detail = await call<VerificationProjectDetail>('GET', `${path}?view=verification`, verifier.token)
    assert.equal(detail.status, 200)
    assert.equal(detail.cache, 'no-store')
    assert.equal(detail.body.payoutBankName, 'Vietcombank')
    assert.deepEqual(detail.body.payout, payout)
    assert.equal(detail.body.treasurer?.id, verifier.user.id)
    assert.equal(detail.body.permissions.actions.review, true)
    assert.equal(detail.body.permissions.actions.requestAi, true)
    assert.equal(detail.body.submissionHistory.activeSubmissionNo, 1)
    const list = await call<VerificationSubmissionHistory>('GET', `${path}/submissions`, verifier.token)
    assert.equal(list.cache, 'no-store')
    assert.deepEqual(detail.body.submissionHistory, list.body)
    assert.equal(list.body.items[0].status, 'pending')
    assert.equal(list.body.items[0].decision, null)
    assert.equal(Object.hasOwn(list.body.items[0], 'ruleAssessment'), false)
    expectError(await call('GET', `${path}/submissions`, admin.token), 404, 'PROJECT_NOT_FOUND')
    expectError(await call('GET', `${path}/submissions`, other.token), 404, 'PROJECT_NOT_FOUND')
    expectError(await call('GET', `${path}/submissions`), 401, 'AUTH_REQUIRED')
  })

  await t.test('reject, edit payout, resubmit and approve attach decisions to separate immutable snapshots', async () => {
    const path = await newProject()
    await submit(path)
    const rejected = await call('POST', `${path}/review`, verifier.token, { ...rejection, expectedSubmissionNo: 1 })
    assert.equal(rejected.status, 200)
    assert.deepEqual(rejected.body, { id: idOf(path), status: 'draft', accessLost: true })
    for (const suffix of ['', '?view=verification', '/submissions']) {
      expectError(await call('GET', path + suffix, otherVerifier.token), 404, 'PROJECT_NOT_FOUND')
    }
    expectError(await call('POST', `${path}/review`, otherVerifier.token, rejection), 409, 'PROJECT_NOT_PENDING')
    expectError(await call('POST', `${path}/ai-assessment`, otherVerifier.token, { expectedSubmissionNo: null }), 409, 'PROJECT_NOT_PENDING')
    const newPayout = { ...payout, bankCode: 'BIDV', accountNumber: '00098765432' }
    assert.equal((await call('PUT', path, owner.token, { ...draft, payout: newPayout })).status, 200)
    expectError(await call('POST', `${path}/review`, verifier.token, rejection), 409, 'PROJECT_NOT_PENDING')
    await submit(path)
    expectError(await call('POST', `${path}/review`, verifier.token, { decision: 'approve', expectedSubmissionNo: 1 }), 409, 'SUBMISSION_CHANGED')
    expectError(await call('POST', `${path}/ai-assessment`, verifier.token, { expectedSubmissionNo: 1 }), 409, 'SUBMISSION_CHANGED')
    const competing = await Promise.all([verifier, otherVerifier].map(({ token }) =>
      call('POST', `${path}/review`, token, { decision: 'approve', expectedSubmissionNo: 2 })))
    assert.deepEqual(competing.map((result) => result.status).sort(), [200, 409])
    expectError(competing.find((result) => result.status === 409)!, 409, 'PROJECT_NOT_PENDING')
    const history = await call<VerificationSubmissionHistory>('GET', `${path}/submissions`, otherVerifier.token)
    assert.equal(history.status, 200)
    const [latest, first] = history.body.items
    assert.equal(history.body.items.length, 2)
    assert.equal(history.body.activeSubmissionNo, null)
    assert.deepEqual([latest.submissionNo, first.submissionNo], [2, 1])
    assert.deepEqual([latest.status, first.status], ['approved', 'rejected'])
    assert.deepEqual(latest.snapshot.payout, newPayout)
    assert.deepEqual(first.snapshot.payout, payout)
    assert.deepEqual([latest.snapshot.bankName, first.snapshot.bankName], ['BIDV', 'Vietcombank'])
    assert.ok(latest.decision && first.decision)
    assert.equal(latest.decision.reason, null)
    assert.equal(first.decision.reason, rejection.reason)
    assert.deepEqual(first.decision.reviewedBy, verifier.user)
    assert.match(first.decision.reviewedAt, /Z$/)
    expectError(await call('GET', `${path}?view=verification`, verifier.token), 409, 'PROJECT_NOT_PENDING')
    expectError(await call('GET', `${path}/submissions`, other.token), 404, 'PROJECT_NOT_FOUND')
    assert.equal(Object.hasOwn((await call<ProjectDetail>('GET', path)).body, 'submissionHistory'), false)

    await db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.user.id, hiddenReason: 'Hidden for test' }).where(eq(projects.id, idOf(path)))
    expectError(await call('GET', `${path}/submissions`, verifier.token), 404, 'PROJECT_NOT_FOUND')
    expectError(await call('GET', `${path}?view=verification`, verifier.token), 404, 'PROJECT_NOT_FOUND')
    expectError(await call('POST', `${path}/ai-assessment`, verifier.token, { expectedSubmissionNo: null }), 404, 'PROJECT_NOT_FOUND')
    assert.equal((await call('GET', `${path}/submissions`, owner.token)).status, 200)
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, idOf(path)))
    expectError(await call('GET', `${path}/submissions`, owner.token), 404, 'PROJECT_NOT_FOUND')
  })

  await t.test('legacy drafts expose fallback and legacy pending decisions survive resubmission', async () => {
    const path = await newProject()
    await db.update(projects).set({ rejectionReason: 'Ly do cu' }).where(eq(projects.id, idOf(path)))
    assert.deepEqual((await call('GET', `${path}/submissions`, owner.token)).body,
      { items: [], activeSubmissionNo: null, legacyRejectionReason: 'Ly do cu', legacyDecision: null })
    await db.update(projects).set({ status: 'pending_verification', rejectionReason: null }).where(eq(projects.id, idOf(path)))
    assert.equal((await call('POST', `${path}/review`, verifier.token, { ...rejection, expectedSubmissionNo: null })).status, 200)
    const before = (await call<VerificationSubmissionHistory>('GET', `${path}/submissions`, owner.token)).body
    assert.deepEqual(before.items, [])
    assert.equal(before.legacyRejectionReason, rejection.reason)
    assert.equal(before.legacyDecision?.decision, 'reject')
    await submit(path)
    const after = (await call<VerificationSubmissionHistory>('GET', `${path}/submissions`, verifier.token)).body
    assert.deepEqual(after.legacyDecision, before.legacyDecision)
    assert.equal(after.legacyRejectionReason, null)
    await db.update(projects).set({ status: 'published' }).where(eq(projects.id, idOf(path)))
    const historical = (await call<VerificationSubmissionHistory>('GET', `${path}/submissions`, verifier.token)).body
    assert.equal(historical.items[0].status, 'unknown')
    assert.equal(historical.items[0].decision, null)
  })

  await t.test('decision rolls back with audit failure and database enforces its history constraints', async () => {
    const path = await newProject()
    const id = idOf(path)
    await submit(path)
    await db.execute(sql.raw(`create function fail_verification_audit() returns trigger language plpgsql as $$
      begin
        if NEW.from_state = 'pending_verification' then raise exception 'TEST_REVIEW_AUDIT_FAILURE'; end if;
        return NEW;
      end $$;`))
    await db.execute(sql.raw('create trigger test_fail_review before insert on audit_log for each row execute function fail_verification_audit()'))
    try {
      assert.equal((await call('POST', `${path}/review`, verifier.token, rejection)).status, 500)
      const history = (await call<VerificationSubmissionHistory>('GET', `${path}/submissions`, verifier.token)).body
      assert.equal(history.activeSubmissionNo, 1)
      assert.equal(history.items[0].decision, null)
      const stored = await db.execute(sql`select id from verification_decisions where project_id = ${id}`)
      assert.equal(stored.rows.length, 0)
    } finally {
      await db.execute(sql.raw('drop trigger test_fail_review on audit_log'))
    }
    assert.equal((await call('POST', `${path}/review`, verifier.token, rejection)).status, 200)
    const unrelated = idOf(await newProject())
    const insert = (projectId: string, no: number | null, decision: string, reason: string | null) => db.execute(sql`
      insert into verification_decisions (project_id, submission_no, decision, reason, reviewed_by)
      values (${projectId}, ${no}, ${decision}, ${reason}, ${verifier.user.id})`)
    await assert.rejects(insert(unrelated, 1, 'approve', null), (error: Error) => (error.cause as { code?: string })?.code === '23503')
    await assert.rejects(insert(unrelated, null, 'reject', null), (error: Error) => (error.cause as { code?: string })?.code === '23514')
    await assert.rejects(insert(unrelated, null, 'reject', '\t\n'), (error: Error) => (error.cause as { code?: string })?.code === '23514')
    await assert.rejects(insert(id, 1, 'approve', null), (error: Error) => (error.cause as { code?: string })?.code === '23505')
    for (const statement of ['update verification_decisions set reason = null', 'delete from verification_decisions', 'truncate verification_decisions cascade']) {
      await assert.rejects(db.execute(sql.raw(statement)), (error: Error) => /append-only/.test(String(error.cause)))
    }
  })

  await t.test('AI result from a previous submission cannot be saved after resubmission', { timeout: 15_000 }, async () => {
    const path = await newProject()
    await submit(path)
    let signalEntered!: () => void
    let releaseModel!: () => void
    const entered = new Promise<void>((resolve) => { signalEntered = resolve })
    const release = new Promise<void>((resolve) => { releaseModel = resolve })
    onModelCall = async () => { signalEntered(); await release }
    const assessment = call('POST', `${path}/ai-assessment`, verifier.token, { expectedSubmissionNo: 1 })
    try {
      await Promise.race([entered, assessment.then((res) => { throw new Error(`Model was not called: HTTP ${res.status}`) })])
      assert.equal((await call('POST', `${path}/review`, otherVerifier.token, rejection)).status, 200)
      await submit(path)
    } finally {
      releaseModel()
      onModelCall = async () => {}
    }
    expectError(await assessment, 409, 'SUBMISSION_CHANGED')
    const rows = await db.select().from(assessments).where(eq(assessments.projectId, idOf(path)))
    assert.deepEqual(rows.map((row) => row.source), ['rules', 'rules'])
  })

  await t.test('hiding a project while AI is running prevents saving the assessment', { timeout: 15_000 }, async () => {
    const path = await newProject()
    await submit(path)
    let signalEntered!: () => void
    let releaseModel!: () => void
    const entered = new Promise<void>((resolve) => { signalEntered = resolve })
    const release = new Promise<void>((resolve) => { releaseModel = resolve })
    onModelCall = async () => { signalEntered(); await release }
    const assessment = call('POST', `${path}/ai-assessment`, verifier.token, { expectedSubmissionNo: 1 })
    try {
      await Promise.race([entered, assessment.then((res) => { throw new Error(`Model was not called: HTTP ${res.status}`) })])
      const hidden = await call('POST', `/api/admin/projects/${idOf(path)}/hide`, admin.token, { reason: 'Tạm ẩn để xác minh thêm.' })
      assert.equal(hidden.status, 200)
    } finally {
      releaseModel()
      onModelCall = async () => {}
    }
    expectError(await assessment, 404, 'PROJECT_NOT_FOUND')
    const rows = await db.select().from(assessments).where(eq(assessments.projectId, idOf(path)))
    assert.deepEqual(rows.map((row) => row.source), ['rules'])
  })
})
