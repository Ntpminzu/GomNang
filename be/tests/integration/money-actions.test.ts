import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { eq } from 'drizzle-orm'
import type { Dashboard } from '@gomnang/domain/dashboard.ts'
import type { MoneyContribution } from '@gomnang/domain/money.ts'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { auditLog, authSessions, contributionProofs, files, moneyContributions, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('money actions preserve receipts, ownership, and totals', async (t) => {
  const { db, close } = await openDb(null)
  const app = createApp({
    db, secret: new TextEncoder().encode('reconciliation-secret-at-least-32-bytes'),
    devLoginEnabled: true, today: () => '2026-12-02', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: null },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  type Actor = { id: string; token: string }
  const headers = (actor?: Actor) => actor ? { authorization: `Bearer ${actor.token}` } : undefined

  async function register(name: string, role: 'user' | 'admin' | 'verifier' = 'user'): Promise<Actor> {
    const response = await fetch(base + '/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, phone: '0901234567', email: `${name}@example.test`, password: 'test-password-123', confirmPassword: 'test-password-123' }),
    })
    assert.equal(response.status, 201)
    const { token, user } = await response.json() as { token: string; user: { id: string } }
    if (role !== 'user') await db.update(users).set({ role }).where(eq(users.id, user.id))
    return { token, id: user.id }
  }

  const owner = await register('owner')
  const donor = await register('donor')
  const other = await register('other')
  const admin = await register('admin', 'admin')
  const verifier = await register('verifier', 'verifier')

  async function makeProject(name: string, coordinator = owner, targetQty = 100_000) {
    const [project] = await db.insert(projects).values({
      name, goal: 'Fund supplies for local students', location: 'Town hall', beneficiaryGroup: 'Students',
      startDate: '2026-12-01', endDate: '2026-12-10', status: 'in_progress', coordinatorId: coordinator.id,
      payout: { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '009876543' },
    }).returning()
    const [need] = await db.insert(needItems).values({
      projectId: project.id, targetQty, kind: 'money', label: 'Books', unit: 'VND', position: 0,
    }).returning()
    return { project, need, path: `/api/projects/${project.id}` }
  }

  function sendBill(target: Awaited<ReturnType<typeof makeProject>>, amountVnd: number, key = randomUUID()) {
    const form = new FormData()
    form.set('metadata', JSON.stringify({ needItemId: target.need.id, amountVnd, transactionCode: '000125', anonymous: true }))
    form.set('image', new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3)], { type: 'image/png' }), 'bill.png')
    return fetch(base + target.path + '/money-contributions', {
      method: 'POST', headers: { ...headers(donor), 'Idempotency-Key': key }, body: form,
    })
  }
  async function submit(target: Awaited<ReturnType<typeof makeProject>>, amountVnd: number, key = randomUUID()) {
    const response = await sendBill(target, amountVnd, key)
    assert.equal(response.status, 201, await response.clone().text())
    return response.json() as Promise<{ id: string; status: string; amountVnd: number }>
  }

  const get = (path: string, actor?: Actor) => fetch(base + path, { headers: headers(actor) })
  const post = (path: string, actor: Actor, input: unknown) => fetch(base + path, {
    method: 'POST', headers: { ...headers(actor), 'content-type': 'application/json' }, body: JSON.stringify(input),
  })
  const patch = (id: string, actor: Actor, input: unknown = { action: 'confirm' }) =>
    fetch(base + `/api/money-contributions/${id}`, {
      method: 'PATCH', headers: { ...headers(actor), 'content-type': 'application/json' }, body: JSON.stringify(input),
    })
  async function expectError(response: Response, status: number, code: string) {
    const data = await response.json() as { error: { code: string } }
    assert.equal(response.status, status, JSON.stringify(data))
    assert.equal(data.error.code, code)
  }
  async function dashboard(actor: Actor) {
    const response = await get('/api/me/dashboard', actor)
    assert.equal(response.status, 200)
    return response.json() as Promise<Dashboard>
  }

  const live = await makeProject('Live project')
  const entry = await submit(live, 125_000)
  const action = { action: 'request_info', reason: 'Ảnh thiếu thời điểm chuyển khoản.' }
  async function stream(actor?: Actor) {
    const controller = new AbortController()
    t.after(() => controller.abort())
    const response = await fetch(base + live.path + '/contributions/events', { headers: headers(actor), signal: controller.signal })
    assert.equal(response.status, 200)
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let events = ''
    void (async () => {
      try {
        for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) events += decoder.decode(chunk.value, { stream: true })
      } catch (error) {
        if (!controller.signal.aborted) throw error
      }
    })()
    const wait = async (event: string) => {
      const deadline = Date.now() + 3_000
      while (!events.includes(event) && Date.now() < deadline) await delay(10)
      assert.ok(events.includes(event), events)
    }
    await wait('event: ready')
    return { wait, changed: () => events.includes('event: contributions-changed'), close: () => controller.abort() }
  }
  function resubmit(id: string, actor = donor) {
    const form = new FormData()
    form.set('metadata', JSON.stringify({ transactionCode: '000125' }))
    form.set('image', new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 2, 3, 4)], { type: 'image/png' }), 'again.png')
    return fetch(base + `/api/money-contributions/${id}/proofs`, { method: 'POST', headers: headers(actor), body: form })
  }
  await expectError(await patch(entry.id, owner, { action: 'request_info', reason: '  ' }), 422, 'REASON_REQUIRED')
  await expectError(await patch(entry.id, owner, { action: 'request_info', reason: 'abc' }), 422, 'VALIDATION_FAILED')
  await expectError(await patch(entry.id, donor, action), 403, 'NOT_COORDINATOR')
  for (const actor of [other, admin, verifier]) {
    await expectError(await patch(entry.id, actor, action), 404, 'MONEY_CONTRIBUTION_NOT_FOUND')
    await expectError(await resubmit(entry.id, actor), 404, 'MONEY_CONTRIBUTION_NOT_FOUND')
  }
  await expectError(await patch(entry.id, owner, { action: 'withdraw' }), 404, 'MONEY_CONTRIBUTION_NOT_FOUND')
  const [ownerStream, guestStream, otherStream] = await Promise.all([stream(owner), stream(), stream(other)])
  for (let i = 1; i <= 4; i++) {
    const requested = await patch(entry.id, owner, action)
    assert.equal(requested.status, 200, await requested.clone().text())
    assert.equal((await requested.json() as MoneyContribution).reason, action.reason)
    if (i === 1) {
      await ownerStream.wait('event: contributions-changed')
      await delay(150)
      assert.equal(guestStream.changed(), false)
      assert.equal(otherStream.changed(), false)
      for (const listener of [ownerStream, guestStream, otherStream]) listener.close()
    }
    assert.ok(!(await dashboard(owner)).tasks.some((task) => task.kind === 'reconcile_money'))
    const mine = await get('/api/me/money-contributions', donor)
    assert.equal(mine.status, 200)
    assert.match(mine.headers.get('cache-control') ?? '', /no-store/)
    const current = (await mine.json() as MoneyContribution[]).find((row) => row.id === entry.id)
    assert.ok(current)
    assert.equal(current.reason, action.reason)
    assert.equal(current.duplicate, null)
    assert.deepEqual(current.proofs.map((proof) => proof.submissionNo), Array.from({ length: i }, (_, j) => j + 1))
    const response = await resubmit(entry.id)
    assert.equal(response.status, 200, await response.clone().text())
    const updated = await response.json() as MoneyContribution
    assert.equal(updated.proofs.length, Math.min(i + 1, 4))
    assert.equal(updated.amountVnd, 125_000)
    assert.equal(updated.status, i === 4 ? 'rejected' : 'submitted')
    assert.equal(updated.reason, i === 4 ? 'Quá số lần nộp lại' : null)
    assert.equal(updated.duplicate, null)
    if (i === 1) {
      const [stored] = await (await get(live.path + '/money-contributions', owner)).json() as MoneyContribution[]
      assert.deepEqual(stored.duplicate, { image: false, transactionCode: false })
      const separate = await submit(live, 50)
      const queue = await (await get(live.path + '/money-contributions', owner)).json() as MoneyContribution[]
      assert.equal(queue.find((row) => row.id === entry.id)?.duplicate?.transactionCode, true)
      assert.equal(queue.find((row) => row.id === separate.id)?.duplicate?.image, true)
      assert.equal((await patch(separate.id, donor, { action: 'withdraw' })).status, 200)
    }
  }
  assert.equal((await db.select().from(files)).length, 5)
  assert.equal((await db.select().from(contributionProofs).where(eq(contributionProofs.contributionId, entry.id))).length, 4)
  assert.equal((await db.select().from(auditLog).where(eq(auditLog.entityId, entry.id))).length, 8)
  await expectError(await resubmit(entry.id), 409, 'INVALID_TRANSITION')
  await expectError(await patch(entry.id, donor, { action: 'withdraw' }), 409, 'INVALID_TRANSITION')
  assert.deepEqual(await (await get('/api/me/money-contributions', other)).json(), [])
  const detail = await (await get(live.path)).json() as ProjectDetail
  assert.equal(detail.needs[0].confirmedQty, 0)
  assert.equal(detail.auditLog.some((event) => event.entityId === entry.id), false)

  for (const condition of ['hidden', 'cancelled']) {
    const target = await makeProject(condition)
    const bill = await submit(target, 100)
    assert.equal((await patch(bill.id, owner, action)).status, 200)
    if (condition === 'hidden') {
      await db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Moderation review' }).where(eq(projects.id, target.project.id))
    } else {
      assert.equal((await post(target.path + '/cancel', owner, { reason: 'Dừng dự án vì không thể tổ chức đúng thời gian.' })).status, 200)
    }
    await expectError(await resubmit(bill.id), 409, 'PROJECT_NOT_ACCEPTING')
    const withdrawal = await patch(bill.id, donor, { action: 'withdraw' })
    assert.equal(withdrawal.status, 200)
    assert.equal((await withdrawal.json() as MoneyContribution).status, 'withdrawn')
  }
  const concurrent = await submit(live, 10)
  const results = await Promise.all([patch(concurrent.id, owner), patch(concurrent.id, donor, { action: 'withdraw' })])
  assert.deepEqual(results.map((row) => row.status).sort(), [200, 409])
  assert.equal((await db.select().from(moneyContributions).where(eq(moneyContributions.id, concurrent.id))).length, 1)
  const lockedOwnerProject = await makeProject('Owner session revoked')
  const pending = await submit(lockedOwnerProject, 10)
  const disputed = await submit(lockedOwnerProject, 20)
  assert.equal((await patch(disputed.id, owner, action)).status, 200)
  const competing = await Promise.all([resubmit(disputed.id), patch(disputed.id, donor, { action: 'withdraw' })])
  assert.ok(competing[0].status === 200 || competing[0].status === 409)
  assert.equal(competing[1].status, 200)
  const [withdrawn] = await db.select().from(moneyContributions).where(eq(moneyContributions.id, disputed.id))
  assert.equal(withdrawn.status, 'withdrawn')
  assert.equal((await db.select().from(contributionProofs).where(eq(contributionProofs.contributionId, disputed.id))).length,
    competing[0].status === 200 ? 2 : 1)
  await db.update(authSessions).set({ revokedAt: new Date() }).where(eq(authSessions.userId, owner.id))
  assert.equal((await patch(pending.id, owner, action)).status, 401)
  assert.equal((await patch(pending.id, donor, { action: 'withdraw' })).status, 200)
})
