import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import type { MoneyContribution, MoneyHistoryItem } from '@gomnang/domain/money.ts'
import type { FileMeta } from '@gomnang/domain/types.ts'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { auditLog, contributions, files, moneyContributions, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('money history only exposes confirmed entries and approved redactions', async (t) => {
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

  function sendBill(target: Awaited<ReturnType<typeof makeProject>>, amountVnd: number, image: Uint8Array<ArrayBuffer>, key = randomUUID()) {
    const form = new FormData()
    form.set('metadata', JSON.stringify({ needItemId: target.need.id, amountVnd, transactionCode: '000125', anonymous: true }))
    form.set('image', new Blob([image], { type: 'image/png' }), 'bill.png')
    return fetch(base + target.path + '/money-contributions', {
      method: 'POST', headers: { ...headers(donor), 'Idempotency-Key': key }, body: form,
    })
  }
  async function submit(target: Awaited<ReturnType<typeof makeProject>>, amountVnd: number, image: Uint8Array<ArrayBuffer>) {
    const response = await sendBill(target, amountVnd, image)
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

  const original = Uint8Array.from(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#fff' } }).png().toBuffer())
  const redacted = Uint8Array.from(await sharp({ create: { width: 4, height: 4, channels: 3, background: '#000' } }).png().toBuffer())
  const live = await makeProject('Public project')
  const otherProject = await makeProject('Other project')
  const first = await submit(live, 125_000, original)
  const second = await submit(live, 2_000, original)
  const foreignBill = await submit(otherProject, 5_000, original)
  const historyPath = live.path + '/money-history'
  async function history() {
    const response = await get(historyPath)
    assert.equal(response.status, 200, await response.clone().text())
    return response.json() as Promise<MoneyHistoryItem[]>
  }
  const filePath = (id: string) => `/api/files/${id}`
  const upload = (id: string, actor: Actor, image = redacted) => fetch(base + `/api/money-contributions/${id}/public-image`, {
    method: 'POST', headers: { ...headers(actor), 'content-type': 'image/png', 'x-file-name': 'da-che.png' }, body: image,
  })
  async function uploadDraft(id: string) {
    const response = await upload(id, owner)
    assert.equal(response.status, 201, await response.clone().text())
    return response.json() as Promise<FileMeta>
  }
  const confirm = (id: string, fileId: string) => patch(id, owner, { action: 'confirm', publicImageFileId: fileId, redactionConfirmed: true })

  assert.deepEqual(await history(), [])
  await expectError(await upload(first.id, owner, Uint8Array.of(37, 80, 68, 70, 45)), 415, 'UNSUPPORTED_FILE_TYPE')
  await expectError(await upload(first.id, owner, new Uint8Array(3 * 1024 * 1024 + 1)), 413, 'FILE_TOO_LARGE')
  await expectError(await upload(first.id, owner, original), 422, 'INVALID_PUBLIC_IMAGE')
  const equivalent = Uint8Array.from(await sharp(original).webp({ lossless: true }).toBuffer())
  await expectError(await upload(first.id, owner, equivalent), 422, 'INVALID_PUBLIC_IMAGE')
  await expectError(await upload(first.id, donor), 403, 'SELF_CONFIRMATION')
  for (const actor of [other, admin, verifier]) await expectError(await upload(first.id, actor), 404, 'MONEY_CONTRIBUTION_NOT_FOUND')
  const wrong = await uploadDraft(foreignBill.id)
  await expectError(await confirm(first.id, wrong.id), 422, 'INVALID_PUBLIC_IMAGE')
  const queue = await get(live.path + '/money-contributions', owner)
  const [row] = await queue.json() as MoneyContribution[]
  const originalId = row.proofs[0].image.id
  await expectError(await confirm(first.id, originalId), 422, 'INVALID_PUBLIC_IMAGE')
  const replaced = await uploadDraft(first.id)
  const current = await uploadDraft(first.id)
  assert.equal(current.name, 'chung-tu-da-che.jpg')
  await expectError(await get(filePath(replaced.id), owner), 404, 'FILE_NOT_FOUND')
  await expectError(await confirm(first.id, replaced.id), 422, 'INVALID_PUBLIC_IMAGE')
  await expectError(await patch(first.id, owner, { action: 'confirm', publicImageFileId: current.id }), 422, 'INVALID_PUBLIC_IMAGE')
  await expectError(await get(filePath(current.id)), 404, 'FILE_NOT_FOUND')
  await expectError(await get(filePath(current.id), donor), 404, 'FILE_NOT_FOUND')
  assert.equal((await get(filePath(current.id), owner)).status, 200)
  assert.deepEqual(await history(), [])
  await db.execute(sql.raw("create function fail_money_history_audit() returns trigger language plpgsql as $$ begin raise exception 'TEST_AUDIT_FAILURE'; end $$"))
  await db.execute(sql.raw('create trigger fail_money_history_audit before insert on audit_log for each row execute function fail_money_history_audit()'))
  try {
    assert.equal((await confirm(first.id, current.id)).status, 500)
    assert.deepEqual(await history(), [])
    await expectError(await get(filePath(current.id)), 404, 'FILE_NOT_FOUND')
  } finally {
    await db.execute(sql.raw('drop trigger fail_money_history_audit on audit_log'))
  }
  const confirmed = await confirm(first.id, current.id)
  assert.equal(confirmed.status, 200, await confirmed.clone().text())
  assert.deepEqual((await confirmed.json() as MoneyContribution).publicImage, current)
  assert.equal((await patch(second.id, owner)).status, 200)
  const [self] = await db.insert(contributions).values({ projectId: live.project.id, needItemId: live.need.id,
    contributorId: owner.id, ownerDeclarationKey: randomUUID(), status: 'confirmed', quantity: 700 }).returning()
  const historyItems = await history()
  assert.equal(historyItems.length, 3)
  assert.equal(historyItems.find((row) => row.id === self.id)?.source, 'owner_declared')
  const publicRow = historyItems.find((row) => row.id === first.id)!
  assert.deepEqual(publicRow, { id: first.id, donorName: 'Nhà hảo tâm ẩn danh', amountVnd: 125_000,
    needLabel: 'Books', confirmedAt: publicRow.confirmedAt, publicImage: current })
  assert.equal(historyItems.find((row) => row.id === second.id)?.publicImage, null)
  const [withAudit, withoutAudit] = await db.insert(moneyContributions).values([300, 400].map((amountVnd) => ({
    projectId: live.project.id, needItemId: live.need.id, contributorId: donor.id, status: 'confirmed' as const,
    amountVnd, idempotencyKey: randomUUID(), requestFingerprint: 'legacy',
  }))).returning()
  const [event] = await db.insert(auditLog).values({ projectId: live.project.id, entityType: 'contribution', entityId: withAudit.id,
    fromState: 'submitted', toState: 'confirmed', actorId: owner.id }).returning()
  const legacyHistory = await history()
  assert.equal(legacyHistory.find((row) => row.id === withAudit.id)?.confirmedAt, event.at.toISOString())
  assert.equal(legacyHistory.some((row) => row.id === withoutAudit.id), false)
  assert.equal((await patch(foreignBill.id, owner, { action: 'reject', reason: 'Không tìm thấy giao dịch.' })).status, 200)
  await expectError(await get(filePath(wrong.id), owner), 404, 'FILE_NOT_FOUND')
  const publicFile = await get(filePath(current.id))
  assert.equal(publicFile.status, 200)
  assert.equal(publicFile.headers.get('x-content-type-options'), 'nosniff')
  assert.match(publicFile.headers.get('content-security-policy') ?? '', /sandbox/)
  assert.notDeepEqual(new Uint8Array(await publicFile.arrayBuffer()), original)
  for (const actor of [undefined, other, admin, verifier]) await expectError(await get(filePath(originalId), actor), 404, 'FILE_NOT_FOUND')
  for (const actor of [owner, donor]) assert.equal((await get(filePath(originalId), actor)).status, 200)
  await db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Moderation review' }).where(eq(projects.id, live.project.id))
  await expectError(await get(historyPath), 404, 'PROJECT_NOT_FOUND')
  await expectError(await get(filePath(current.id)), 404, 'FILE_NOT_FOUND')
  assert.equal((await get(filePath(current.id), owner)).status, 200)
  assert.equal((await db.select().from(files).where(eq(files.id, originalId))).length, 1)
})
