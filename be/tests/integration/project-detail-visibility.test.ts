import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { assessments, auditLog, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'
process.env.LOG_SILENT = '1'

test('SCRUM-20 HTTP permissions and private dossier projections', async (t) => {
  const { db, close } = await openDb(null)
  const server = createApp({ db, secret: new TextEncoder().encode('test-scrum20-secret-at-least-32-characters'),
    devLoginEnabled: true, today: () => '2026-11-30', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: { async complete() { return fixtureCompletion('ok') } } },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call(method: string, path: string, token?: string, input?: unknown) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: input === undefined ? undefined : JSON.stringify(input) })
    return { status: res.status, body: await res.json() as any, cache: res.headers.get('cache-control') }
  }
  async function register(name: string, role: 'user' | 'verifier' | 'admin' = 'user') {
    const res = await call('POST', '/api/auth/register', undefined, { name, email: `${name}@test.test`, phone: '0901234567', password: 'test-password', confirmPassword: 'test-password' })
    assert.equal(res.status, 201)
    await db.update(users).set({ role }).where(eq(users.id, res.body.user.id))
    return res.body as { token: string; user: { id: string } }
  }
  const owner = await register('Owner'), verifier = await register('Verifier', 'verifier'), admin = await register('Admin', 'admin'),
    old = await register('Treasurer'), other = await register('Other')
  const payout = { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '00123456789' }
  const baseProject = { name: 'Books for children', goal: 'Give 100 books to children', beneficiaryGroup: 'Children', location: 'Phường Linh Trung',
    startDate: '2027-01-01', endDate: '2027-01-02', coordinatorId: owner.user.id, treasurerId: old.user.id, payout }
  const rows = await db.insert(projects).values(['draft','pending_verification','published','in_progress','completed','cancelled'].map((status) =>
    ({ ...baseProject, status: status as typeof projects.$inferInsert.status, rejectionReason: 'PRIVATE_SECRET_SENTINEL' }))).returning()
  for (const p of rows) {
    await db.insert(assessments).values({ projectId: p.id, source: 'rules', verdict: 'FLAG', signals: [{ code: 'TEST', field: 'goal', message: 'PRIVATE_SECRET_SENTINEL' }], similarProjects: [] })
    await db.insert(auditLog).values([
      { projectId: p.id, entityType: 'project', entityId: p.id, fromState: 'pending_verification', toState: 'draft', actorId: verifier.user.id, reason: 'PRIVATE_SECRET_SENTINEL' },
      { projectId: p.id, entityType: 'project', entityId: p.id, fromState: 'pending_verification', toState: 'published', actorId: verifier.user.id, reason: 'PRIVATE_SECRET_SENTINEL' },
      { projectId: p.id, entityType: 'project', entityId: p.id, fromState: 'published', toState: 'cancelled', actorId: owner.user.id, reason: 'Public cancellation reason' },
    ])
  }
  await t.test('read matrix and field filtering cover every role and lifecycle', async () => {
    for (const p of rows) for (const [who, token] of [['guest', undefined], ['owner', owner.token], ['verifier', verifier.token], ['admin', admin.token], ['old', old.token], ['other', other.token]] as const) {
      const readable = who === 'owner' || who === 'admin' || !['draft','pending_verification'].includes(p.status) || (p.status === 'pending_verification' && who === 'verifier')
      const res = await call('GET', `/api/projects/${p.id}`, token)
      assert.equal(res.status, readable ? 200 : 404, `${p.status}/${who}`)
      if (!readable) continue
      assert.equal(res.cache, token ? 'private, no-store' : 'no-store')
      const privateDossier = who === 'owner' || who === 'admin' || (p.status === 'pending_verification' && who === 'verifier')
      assert.equal(res.body.permissions.view.privateDossier, privateDossier)
      assert.equal(JSON.stringify(res.body).includes('PRIVATE_SECRET_SENTINEL'), privateDossier)
      assert.equal(res.body.latestAssessment !== null, privateDossier)
      assert.equal(res.body.rejectionReason !== null, privateDossier)
      assert.equal(res.body.payout !== null, who === 'owner' || who === 'verifier')
      if (!privateDossier) { assert.equal(res.body.auditLog.length, 2); assert.equal(res.body.auditLog[0].reason, null) }
      if (who === 'guest') assert.ok(Object.values(res.body.permissions.actions).every((v) => v === false))
    }
  })
  await t.test('hidden and deleted projects stay restricted; admin context cannot be spoofed', async () => {
    const p = rows.find((p) => p.status === 'published')!
    const normalAdmin = await call('GET', `/api/projects/${p.id}`, admin.token)
    assert.equal(normalAdmin.body.payout, null)
    const adminDetail = await call('GET', `/api/admin/projects/${p.id}`, admin.token)
    assert.deepEqual(adminDetail.body.payout, payout)
    assert.equal(adminDetail.body.permissions.view.payout, true)
    const spoof = await call('GET', `/api/projects/${p.id}?context=admin&role=admin`, other.token)
    assert.equal(spoof.body.permissions.view.privateDossier, false)
    assert.equal(spoof.body.payout, null)
    await db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.user.id, hiddenReason: 'Hidden for review.' }).where(eq(projects.id, p.id))
    for (const token of [undefined, verifier.token, old.token, other.token]) assert.equal((await call('GET', `/api/projects/${p.id}`, token)).status, 404)
    for (const token of [owner.token, admin.token]) {
      const r = await call('GET', `/api/projects/${p.id}`, token)
      assert.equal(r.status, 200); assert.equal(r.body.permissions.view.moderation, true); assert.equal(r.body.permissions.actions.start, false)
    }
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, p.id))
    assert.equal((await call('GET', `/api/projects/${p.id}`, owner.token)).status, 404)
    assert.equal((await call('GET', '/api/projects/not-a-uuid')).status, 404)
    assert.equal((await call('GET', `/api/projects/${rows[0].id}`, 'invalid-token')).status, 401)
  })
  await t.test('assessment references respect viewer access to other private dossiers in detail and queue', async () => {
    const draft = rows[0], pending = rows[1]
    await db.update(assessments).set({ similarProjects: [{ id: draft.id, name: 'PRIVATE_DRAFT_TARGET', similarity: 1 }],
      signals: [{ code: 'POSSIBLE_DUPLICATE', field: 'name', message: 'Duplicate PRIVATE_DRAFT_TARGET' }] }).where(eq(assessments.projectId, pending.id))
    for (const token of [verifier.token]) {
      const res = await call('GET', `/api/projects/${pending.id}`, token)
      assert.equal(res.status, 200)
      assert.equal(JSON.stringify(res.body.latestAssessment).includes('PRIVATE_DRAFT_TARGET'), false)
      assert.equal(res.body.latestAssessment.verdict, 'FLAG')
      const queue = await call('GET', '/api/verification-queue', token)
      assert.equal(JSON.stringify(queue.body.find((p: any) => p.id === pending.id).latestAssessment).includes(draft.id), false)
    }
    assert.equal(JSON.stringify((await call('GET', `/api/projects/${pending.id}`, admin.token)).body.latestAssessment).includes(draft.id), true)
    // Same owner can read the draft target; an owner of another pending project cannot.
    const [b] = await db.insert(projects).values({ ...baseProject, coordinatorId: other.user.id, status: 'pending_verification' }).returning()
    await db.insert(assessments).values({ projectId: b.id, source: 'rules', verdict: 'FLAG', signals: [], similarProjects: [{ id: draft.id, name: 'PRIVATE_DRAFT_TARGET', similarity: 1 }] })
    assert.equal(JSON.stringify((await call('GET', `/api/projects/${b.id}`, other.token)).body.latestAssessment).includes(draft.id), false)
  })
  await t.test('create/update/submit/review/lifecycle responses recalculate permissions after commit', async () => {
    const input = { name: 'Give 100 new books', goal: 'Give 100 books to children at school', beneficiaryGroup: 'Children',
      address: { provinceCode: '79', wardCode: '26800', detail: 'Điểm trường Linh Xuân' },
      startDate: '2027-01-01', endDate: '2027-01-02', payout: null, needItems: [{ label: 'Books', kind: 'goods', unit: 'book', targetQty: 100 }] }
    const created = await call('POST', '/api/projects', owner.token, input)
    assert.equal(created.status, 201); assert.equal(created.body.permissions.actions.editDraft, true)
    const id = created.body.id
    const updated = await call('PUT', `/api/projects/${id}`, owner.token, { ...input, name: 'Give 100 school books' })
    assert.equal(updated.status, 200); assert.equal(updated.body.permissions.actions.submit, true)
    const submitted = await call('POST', `/api/projects/${id}/submit`, owner.token)
    assert.equal(submitted.status, 200); assert.equal(submitted.body.permissions.actions.editDraft, false)
    assert.equal(submitted.body.permissions.actions.submit, false); assert.equal(submitted.body.permissions.view.assessment, true)
    const waiting = await call('GET', `/api/projects/${id}`, verifier.token)
    assert.equal(waiting.body.permissions.actions.review, true)
    const approved = await call('POST', `/api/projects/${id}/review`, verifier.token, { expectedSubmissionNo: 1, decision: 'approve' })
    assert.equal(approved.status, 200); assert.equal(approved.body.permissions.actions.review, false)
    assert.equal(approved.body.latestAssessment, null)
    const started = await call('POST', `/api/projects/${id}/start`, owner.token)
    assert.equal(started.status, 200); assert.equal(started.body.permissions.actions.complete, true)
    const completed = await call('POST', `/api/projects/${id}/complete`, owner.token, { report: 'Distributed all school books and finished the activity successfully.' })
    assert.equal(completed.status, 200); assert.equal(completed.body.permissions.actions.complete, false)
  })
  await t.test('reject acknowledges success without returning draft; owner retains reason and history', async () => {
    const [p] = await db.insert(projects).values({ ...baseProject, status: 'pending_verification' }).returning()
    const reason = 'Please specify the delivery location.'
    const result = await call('POST', `/api/projects/${p.id}/review`, verifier.token, { expectedSubmissionNo: null, decision: 'reject', reason })
    assert.equal(result.status, 200)
    assert.deepEqual(result.body, { id: p.id, status: 'draft', accessLost: true })
    assert.equal((await call('GET', `/api/projects/${p.id}`, verifier.token)).status, 404)
    const own = await call('GET', `/api/projects/${p.id}`, owner.token)
    assert.equal(own.body.rejectionReason, reason)
    assert.equal(own.body.permissions.actions.editDraft, true)
    assert.ok(own.body.auditLog.some((a: any) => a.toState === 'draft' && a.reason === reason))
  })
})
