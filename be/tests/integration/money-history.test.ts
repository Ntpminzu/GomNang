import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import sharp from 'sharp'
import type { MoneyContribution, MoneyHistoryItem } from '@gomnang/domain/money.ts'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { auditLog, contributions, files, moneyContributions, moneyPublicImages, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('money history exposes only the latest confirmed original bill and owner money proof', async (t) => {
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

  async function makeProject(name: string, coordinator = owner, targetQty = 200_000) {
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
  const first = await submit(live, 125_000, original)
  const second = await submit(live, 2_000, original)
  const historyPath = live.path + '/money-history'
  async function history() {
    const response = await get(historyPath)
    assert.equal(response.status, 200, await response.clone().text())
    return response.json() as Promise<MoneyHistoryItem[]>
  }
  const filePath = (id: string) => `/api/files/${id}`
  const queue = await get(live.path + '/money-contributions', owner)
  const originalId = (await queue.json() as MoneyContribution[]).find((row) => row.id === first.id)!.proofs[0].image.id
  const ownerProofPath = (id: string) => `/api/owner-contributions/${id}/proof`
  assert.deepEqual(await history(), [])
  for (const actor of [undefined, other, admin, verifier]) await expectError(await get(filePath(originalId), actor), 404, 'FILE_NOT_FOUND')
  for (const actor of [owner, donor]) assert.equal((await get(filePath(originalId), actor)).status, 200)

  assert.equal((await patch(first.id, owner, { action: 'request_info', reason: 'Vui long gui lai anh.' })).status, 200)
  const latest = Uint8Array.from(await sharp(original).webp().toBuffer())
  const form = new FormData()
  form.set('metadata', '{}')
  form.set('image', new Blob([latest], { type: 'image/webp' }), 'donor-name.webp')
  const resubmit = await fetch(base + `/api/money-contributions/${first.id}/proofs`, {
    method: 'POST', headers: headers(donor), body: form,
  })
  assert.equal(resubmit.status, 200, await resubmit.clone().text())
  const latestId = (await resubmit.json() as MoneyContribution).proofs.at(-1)!.image.id
  await expectError(await get(filePath(latestId)), 404, 'FILE_NOT_FOUND')
  await expectError(await patch(first.id, owner, { action: 'confirm', publicImageFileId: latestId, redactionConfirmed: true }), 400, 'BAD_REQUEST')

  await db.execute(sql.raw("create function fail_money_history_audit() returns trigger language plpgsql as $$ begin raise exception 'TEST_AUDIT_FAILURE'; end $$"))
  await db.execute(sql.raw('create trigger fail_money_history_audit before insert on audit_log for each row execute function fail_money_history_audit()'))
  try {
    assert.equal((await patch(first.id, owner)).status, 500)
    assert.deepEqual(await history(), [])
    await expectError(await get(filePath(latestId)), 404, 'FILE_NOT_FOUND')
  } finally {
    await db.execute(sql.raw('drop trigger fail_money_history_audit on audit_log'))
  }

  assert.equal((await patch(first.id, owner)).status, 200)
  assert.equal((await patch(second.id, owner)).status, 200)
  const [oldCopy] = await db.insert(files).values({ projectId: live.project.id, uploadedBy: owner.id,
    name: 'legacy.png', mime: 'image/png', size: redacted.length, data: redacted, purpose: 'money_proof_redacted' }).returning()
  await db.insert(moneyPublicImages).values({ projectId: live.project.id, contributionId: first.id, fileId: oldCopy.id, publishedAt: new Date() })

  const ownerRequest = await fetch(base + live.path + `/owner-contributions?needItemId=${live.need.id}&quantity=700`, {
    method: 'POST', headers: { ...headers(owner), 'Idempotency-Key': randomUUID(), 'content-type': 'application/octet-stream' }, body: original, signal: AbortSignal.timeout(5000),
  })
  assert.equal(ownerRequest.status, 201, await ownerRequest.clone().text())
  const self = await ownerRequest.json() as { id: string }
  const [noImage] = await db.insert(contributions).values({ projectId: live.project.id, needItemId: live.need.id,
    contributorId: owner.id, ownerDeclarationKey: randomUUID(), status: 'confirmed', quantity: 500 }).returning()

  const items = await history()
  assert.equal(items.length, 4)
  assert.equal(items.find((row) => row.id === first.id)?.donorName, 'Nhà hảo tâm ẩn danh')
  assert.deepEqual(items.find((row) => row.id === first.id)?.publicImage,
    { id: latestId, name: 'bill-chuyen-khoan.webp', mime: 'image/webp', size: latest.length })
  assert.equal(items.find((row) => row.id === self.id)?.source, 'owner_declared')
  assert.equal(items.find((row) => row.id === self.id)?.publicImage?.id, self.id)
  assert.equal(items.find((row) => row.id === noImage.id)?.publicImage, null)
  await expectError(await get(ownerProofPath(noImage.id)), 404, 'FILE_NOT_FOUND')
  await expectError(await get(ownerProofPath('invalid')), 404, 'FILE_NOT_FOUND')
  await expectError(await get(ownerProofPath(first.id)), 404, 'FILE_NOT_FOUND')
  await expectError(await get(filePath(self.id)), 404, 'FILE_NOT_FOUND')
  await expectError(await get(filePath(oldCopy.id)), 404, 'FILE_NOT_FOUND')
  await expectError(await fetch(base + `/api/money-contributions/${first.id}/public-image`, {
    method: 'POST', headers: headers(owner),
  }), 404, 'NOT_FOUND')
  assert.equal((await get(filePath(oldCopy.id), owner)).status, 200)

  const [withAudit, withoutAudit] = await db.insert(moneyContributions).values([300, 400].map((amountVnd) => ({
    projectId: live.project.id, needItemId: live.need.id, contributorId: donor.id, status: 'confirmed' as const,
    amountVnd, idempotencyKey: randomUUID(), requestFingerprint: 'legacy',
  }))).returning()
  const [event] = await db.insert(auditLog).values({ projectId: live.project.id, entityType: 'contribution', entityId: withAudit.id,
    fromState: 'submitted', toState: 'confirmed', actorId: owner.id }).returning()
  const legacy = await history()
  assert.equal(legacy.find((row) => row.id === withAudit.id)?.confirmedAt, event.at.toISOString())
  assert.equal(legacy.at(-1)?.id, withoutAudit.id)
  assert.equal(legacy.at(-1)?.confirmedAt, null)
  await expectError(await get(filePath(originalId)), 404, 'FILE_NOT_FOUND')
  assert.equal((await get(filePath(originalId), donor)).status, 200)
  for (const [path, bytes] of [[filePath(latestId), latest], [ownerProofPath(self.id), original]] as const) {
    const response = await get(path)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-disposition') ?? '', /bill-chuyen-khoan\.(webp|png)$/)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.match(response.headers.get('content-security-policy') ?? '', /sandbox/)
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes)
  }

  await db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Moderation review' }).where(eq(projects.id, live.project.id))
  await expectError(await get(historyPath), 404, 'PROJECT_NOT_FOUND')
  await expectError(await get(filePath(latestId)), 404, 'FILE_NOT_FOUND')
  await expectError(await get(ownerProofPath(self.id)), 404, 'FILE_NOT_FOUND')
  assert.equal((await get(filePath(latestId), owner)).status, 200)
  await db.update(projects).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projects.id, live.project.id))
  assert.equal((await get(filePath(latestId))).status, 200)
  assert.equal((await get(ownerProofPath(self.id))).status, 200)

  await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, live.project.id))
  await expectError(await get(historyPath), 404, 'PROJECT_NOT_FOUND')
  await expectError(await get(filePath(latestId), owner), 404, 'FILE_NOT_FOUND')
  await expectError(await get(ownerProofPath(self.id)), 404, 'FILE_NOT_FOUND')
})
