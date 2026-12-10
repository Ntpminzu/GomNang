import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import type { ProjectPage } from '@gomnang/domain/catalog.ts'
import type { Dashboard } from '@gomnang/domain/dashboard.ts'
import type { MoneyContribution } from '@gomnang/domain/money.ts'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { ledgerLines } from '@gomnang/domain/views.ts'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { auditLog, contributions, moneyContributions, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('owners reconcile money once and see their actionable bills on the dashboard', async (t) => {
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
  await db.update(projects).set({ treasurerId: other.id }).where(eq(projects.id, live.project.id))
  const queue = live.path + '/money-contributions'
  const retryKey = randomUUID()
  const first = await submit(live, 125_000, retryKey)
  const second = await submit(live, 5_000)
  const [legacy] = await db.insert(contributions).values({
    projectId: live.project.id, needItemId: live.need.id, contributorId: owner.id, quantity: 2_000, status: 'confirmed',
  }).returning()

  const eventsResponse = await fetch(base + live.path + '/contributions/events', { signal: AbortSignal.timeout(20_000) })
  assert.equal(eventsResponse.status, 200)
  const reader = eventsResponse.body!.getReader()
  t.after(() => reader.cancel().catch(() => {}))
  let events = ''
  const collectEvents = (async () => {
    const decoder = new TextDecoder()
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read())
        events += decoder.decode(chunk.value, { stream: true })
    } catch (error) {
      if (!eventsResponse.body?.locked) throw error
    }
  })()
  t.after(() => collectEvents)
  const changeEvents = () => events.split('event: contributions-changed').length - 1
  async function waitForEvent(event: string) {
    const deadline = Date.now() + 3_000
    while (!events.includes(event) && Date.now() < deadline) await delay(10)
    assert.ok(events.includes(event), events)
  }
  await waitForEvent('event: ready')

  await t.test('queue and original proof are scoped to the owner and existing file permissions', async () => {
    await expectError(await get(queue), 401, 'AUTH_REQUIRED')
    for (const actor of [donor, other, admin, verifier])
      await expectError(await get(queue, actor), 404, 'PROJECT_NOT_FOUND')
    await expectError(await get(queue + '?status=unknown', owner), 400, 'BAD_REQUEST')
    await expectError(await get(queue + '?status=submitted&status=confirmed', owner), 400, 'BAD_REQUEST')
    const result = await get(queue + '?status=submitted,needs_info', owner)
    assert.equal(result.status, 200, await result.clone().text())
    const items = await result.json() as MoneyContribution[]
    assert.deepEqual(items.map((row) => row.id), [first.id, second.id])
    assert.equal(items[0].amountVnd, 125_000)
    assert.deepEqual(items[0].duplicate, { image: true, transactionCode: true })
    assert.equal(items[0].contributor.id, donor.id)
    assert.equal(items[0].proofs[0].transactionCode, '000125')
    assert.equal(items[0].decidedAt, null)
    assert.equal('publicImage' in items[0], false)
    assert.deepEqual(await (await get(queue + '?status=confirmed', owner)).json(), [])
    const file = `/api/files/${items[0].proofs[0].image.id}`
    for (const actor of [owner, donor]) assert.equal((await get(file, actor)).status, 200)
    for (const actor of [other, admin, verifier]) assert.equal((await get(file, actor)).status, 404)
  })

  await t.test('confirmation preserves the full amount, protects privacy and rejects retries', async () => {
    await expectError(await patch(first.id, donor), 403, 'SELF_CONFIRMATION')
    for (const actor of [other, admin, verifier])
      await expectError(await patch(first.id, actor), 404, 'MONEY_CONTRIBUTION_NOT_FOUND')
    await expectError(await patch(first.id, owner, { action: 'confirm', amountVnd: 12 }), 400, 'BAD_REQUEST')
    await expectError(await patch(first.id, owner, { action: 'reject', reason: 'x' }), 422, 'VALIDATION_FAILED')
    assert.equal(((await (await get(live.path)).json()) as ProjectDetail).needs[0].confirmedQty, 2_000)
    const receipt = await fetch(base + live.path + '/receipts', {
      method: 'POST', headers: { ...headers(owner), 'content-type': 'image/png' },
      body: Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3),
    })
    assert.equal(receipt.status, 201)
    const expense = { needItemId: live.need.id, amount: 125_000, description: 'Vật tư cho thư viện',
      receiptFileId: (await receipt.json() as { id: string }).id }
    await expectError(await post(live.path + '/expenses', owner, expense), 409, 'EXCEEDS_BALANCE')
    const responses = await Promise.all([patch(first.id, owner), patch(first.id, owner)])
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409])
    const changed = await responses.find((response) => response.status === 200)!.json() as MoneyContribution
    await expectError(responses.find((response) => response.status === 409)!, 409, 'MONEY_CONTRIBUTION_NOT_SUBMITTED')
    assert.equal(changed.status, 'confirmed')
    assert.equal(changed.amountVnd, 125_000)
    assert.ok(changed.decidedAt)
    assert.equal('publicImage' in changed, false)
    await waitForEvent('event: contributions-changed')
    assert.equal(changeEvents(), 1)
    const [stored] = await db.select().from(moneyContributions).where(eq(moneyContributions.id, first.id))
    assert.equal(stored.confirmedBy, owner.id)
    assert.equal(stored.confirmedAt?.toISOString(), changed.decidedAt)
    const [audit] = await db.select().from(auditLog).where(eq(auditLog.entityId, first.id))
    assert.equal(audit.actorId, owner.id)
    assert.equal(audit.fromState, 'submitted')
    assert.equal(audit.toState, 'confirmed')
    assert.equal((await db.select().from(auditLog).where(eq(auditLog.entityId, first.id))).length, 1)
    assert.deepEqual(await submit(live, 125_000, retryKey), first)
    const detail = await (await get(live.path)).json() as ProjectDetail
    assert.deepEqual(detail.contributions.map((item) => item.id), [legacy.id])
    assert.equal(detail.needs[0].confirmedQty, 127_000)
    assert.equal(detail.needs[0].committedQty, 127_000)
    assert.equal(detail.needs[0].deliveredQty, 127_000)
    assert.equal(ledgerLines(detail.needs, detail.expenses)[0].received, 127_000)
    assert.equal(detail.auditLog.some((entry) => entry.entityId === first.id), false)
    const ownerDetail = await (await get(live.path, owner)).json() as ProjectDetail
    assert.equal(ownerDetail.auditLog.some((entry) => entry.entityId === first.id), true)
    const adminDetail = await (await get(live.path, admin)).json() as ProjectDetail
    assert.equal(adminDetail.auditLog.some((entry) => entry.entityId === first.id), false)
    const catalog = await (await get('/api/projects')).json() as ProjectPage
    assert.equal(catalog.items.find((item) => item.id === live.project.id)?.needs[0].confirmedQty, 127_000)
    assert.equal((await dashboard(donor)).contributions.find((item) => item.id === first.id)?.status, 'confirmed')
    assert.equal((await dashboard(owner)).projects.find((item) => item.id === live.project.id)?.needs[0].confirmedQty, 127_000)
    const targetChange = await post(live.path + '/change-requests', owner, {
      needItems: [{ id: live.need.id, targetQty: 126_000 }],
      address: { provinceCode: '79', wardCode: '26800', detail: 'Điểm tập kết' },
    })
    await expectError(targetChange, 422, 'VALIDATION_FAILED')
    assert.equal((await post(live.path + '/expenses', owner, expense)).status, 201)
  })

  await t.test('failed audit rolls back and removes no work from the dashboard', async () => {
    const before = changeEvents()
    await db.execute(sql.raw("create function fail_confirmation_audit() returns trigger language plpgsql as $$ begin raise exception 'TEST_AUDIT_FAILURE'; end $$"))
    await db.execute(sql.raw('create trigger fail_confirmation_audit before insert on audit_log for each row execute function fail_confirmation_audit()'))
    try {
      assert.equal((await patch(second.id, owner)).status, 500)
    } finally {
      await db.execute(sql.raw('drop trigger fail_confirmation_audit on audit_log'))
    }
    const [row] = await db.select().from(moneyContributions).where(eq(moneyContributions.id, second.id))
    assert.equal(row.status, 'submitted')
    assert.equal(row.confirmedBy, null)
    assert.equal(row.confirmedAt, null)
    assert.equal((await db.select().from(auditLog).where(eq(auditLog.entityId, second.id))).length, 0)
    assert.equal((await dashboard(owner)).tasks.find((item) => item.kind === 'reconcile_money' && item.projectId === live.project.id)?.count, 1)
    await delay(100)
    assert.equal(changeEvents(), before)
  })

  await t.test('hidden and cancelled projects remain actionable only for their owner', async () => {
    const hidden = await makeProject('Hidden project')
    const closed = await makeProject('Cancelled project')
    const finished = await makeProject('Completed project')
    const outside = await makeProject('Other owner project', other)
    const hiddenBill = await submit(hidden, 10)
    const needsInfo = await submit(hidden, 20)
    const closedBill = await submit(closed, 30)
    const finishedBill = await submit(finished, 40)
    await submit(outside, 50)
    await db.update(moneyContributions).set({ status: 'needs_info' }).where(eq(moneyContributions.id, needsInfo.id))
    await db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Moderation review' }).where(eq(projects.id, hidden.project.id))
    assert.equal((await post(closed.path + '/cancel', owner, { reason: 'Dừng dự án vì không thể tổ chức đúng thời gian.' })).status, 200)
    await db.update(projects).set({ status: 'completed' }).where(eq(projects.id, finished.project.id))
    const tasks = (data: Dashboard) => data.tasks.filter((item) => item.kind === 'reconcile_money')
    assert.deepEqual(new Map(tasks(await dashboard(owner)).map((task) => [task.projectId, task.count])), new Map([
      [live.project.id, 1], [hidden.project.id, 1], [closed.project.id, 1],
    ]))
    for (const actor of [donor, admin, verifier]) assert.deepEqual(tasks(await dashboard(actor)), [])
    const result = await get(hidden.path + '/money-contributions', owner)
    assert.equal(result.status, 200)
    assert.deepEqual((await result.json() as MoneyContribution[]).map((item) => item.status), ['submitted', 'needs_info'])
    await expectError(await patch(needsInfo.id, owner), 409, 'MONEY_CONTRIBUTION_NOT_SUBMITTED')
    await expectError(await patch(finishedBill.id, owner), 409, 'PROJECT_NOT_RECONCILABLE')
    assert.equal((await patch(hiddenBill.id, owner)).status, 200)
    assert.equal((await patch(closedBill.id, owner)).status, 200)
    const cancelledDetail = await (await get(closed.path)).json() as ProjectDetail
    assert.equal(cancelledDetail.status, 'cancelled')
    assert.equal(cancelledDetail.needs[0].confirmedQty, 30)
    await expectError(await sendBill(closed, 10), 409, 'PROJECT_NOT_ACCEPTING')
    await expectError(await sendBill(hidden, 10), 404, 'PROJECT_NOT_FOUND')
    assert.deepEqual(tasks(await dashboard(owner)).map((item) => item.projectId), [live.project.id])
    assert.equal((await patch(second.id, owner)).status, 200)
    assert.deepEqual(tasks(await dashboard(owner)), [])
  })

  await t.test('amounts remain exact at the safe integer boundary', async () => {
    const target = await makeProject('Large project', owner, Number.MAX_SAFE_INTEGER)
    const large = await submit(target, Number.MAX_SAFE_INTEGER)
    const excess = await submit(target, 1)
    const [secondNeed] = await db.insert(needItems).values({
      projectId: target.project.id, targetQty: 100, kind: 'money', label: 'Other money need', unit: 'VND', position: 1,
    }).returning()
    const secondNeedBill = await submit({ ...target, need: secondNeed }, 1)
    const [delivered] = await db.insert(contributions).values({
      projectId: target.project.id, needItemId: secondNeed.id, contributorId: donor.id, quantity: 1, status: 'delivered',
    }).returning()
    assert.equal((await patch(large.id, owner)).status, 200)
    await expectError(await patch(excess.id, owner), 409, 'MONEY_TOTAL_OUT_OF_RANGE')
    await expectError(await patch(secondNeedBill.id, owner), 409, 'MONEY_TOTAL_OUT_OF_RANGE')
    await expectError(await post(`/api/contributions/${delivered.id}/transition`, owner, { to: 'confirmed' }), 409, 'MONEY_TOTAL_OUT_OF_RANGE')
    const proof = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#ffffff' } }).png().toBuffer()
    const own = await fetch(base + target.path + `/owner-contributions?needItemId=${secondNeed.id}&quantity=1`, {
      method: 'POST', headers: { ...headers(owner), 'content-type': 'image/png', 'Idempotency-Key': randomUUID() },
      body: Uint8Array.from(proof),
    })
    await expectError(own, 409, 'MONEY_TOTAL_OUT_OF_RANGE')
    const detail = await (await get(target.path)).json() as ProjectDetail
    assert.equal(detail.needs[0].confirmedQty, Number.MAX_SAFE_INTEGER)
    assert.equal(detail.needs[1].confirmedQty, 0)
  })
})

