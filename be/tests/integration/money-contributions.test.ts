import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import type { Dashboard } from '@gomnang/domain/dashboard.ts'
import { RECEIPT_MAX_BYTES } from '@gomnang/domain/files.ts'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { contributionProofs, contributions, files, moneyContributions, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'

const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3])

test('only amount and bill are needed to create a private pending contribution', async (t) => {
  const { db, close } = await openDb(null)
  const app = createApp({
    db, secret: new TextEncoder().encode('money-contribution-secret-at-least-32-bytes'),
    devLoginEnabled: true, today: () => '2026-12-01', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: null },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const headers = (token?: string): Record<string, string> => token ? { authorization: `Bearer ${token}` } : {}
  async function register(name: string, role: 'user' | 'admin' | 'verifier' = 'user') {
    const response = await fetch(base + '/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, phone: '0901234567', email: `${name}@example.test`, password: 'test-password-123', confirmPassword: 'test-password-123' }),
    })
    const account = await response.json() as { token: string; user: { id: string } }
    assert.equal(response.status, 201)
    if (role !== 'user') await db.update(users).set({ role }).where(eq(users.id, account.user.id))
    return { token: account.token, id: account.user.id }
  }
  const verifier = await register('reviewer', 'verifier')
  const owner = await register('owner'), sender = await register('sender'), other = await register('other'), admin = await register('administrator', 'admin')
  const [project] = await db.insert(projects).values({
    name: 'Community project', goal: 'Fund supplies for local students', location: 'Town hall', beneficiaryGroup: 'Students',
    startDate: '2026-11-25', endDate: '2026-12-03', status: 'in_progress', coordinatorId: owner.id,
    payout: { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '009876543' },
  }).returning()
  const [need] = await db.insert(needItems).values({
    projectId: project.id, targetQty: 100_000, kind: 'money', label: 'Books', unit: 'VND', position: 0,
  }).returning()
  const projectUrl = `/api/projects/${project.id}`
  async function submit(token: string, key = randomUUID(), bytes: Uint8Array<ArrayBuffer> = png,
    metadata: Record<string, unknown> = { needItemId: need.id, amountVnd: 250_000 }) {
    const form = new FormData()
    form.set('metadata', JSON.stringify(metadata))
    form.set('image', new Blob([bytes], { type: 'image/png' }), 'bill.png')
    const res = await fetch(base + projectUrl + '/money-contributions', {
      method: 'POST', headers: { ...headers(token), 'Idempotency-Key': key }, body: form,
    })
    return { status: res.status, body: await res.json() as { id?: string; status?: string; amountVnd?: number; error?: { code: string } } }
  }
  assert.equal((await submit('', randomUUID())).status, 401)
  for (const staff of [admin, verifier]) {
    const response = await submit(staff.token, randomUUID())
    assert.equal(response.status, 403)
    assert.equal(response.body.error?.code, 'USER_ROLE_REQUIRED')
  }
  const key = randomUUID()
  const concurrent = await Promise.all([submit(sender.token, key), submit(sender.token, key)])
  assert.deepEqual(concurrent.map((item) => item.status), [201, 201], JSON.stringify(concurrent))
  assert.deepEqual(concurrent[0].body, concurrent[1].body)
  assert.equal(concurrent[0].body.status, 'submitted')
  assert.equal(concurrent[0].body.amountVnd, 250_000)
  assert.equal((await db.select().from(files)).length, 1)
  assert.equal((await submit(owner.token)).body.error?.code, 'SELF_PLEDGE')
  assert.equal((await submit(sender.token, key, png, { needItemId: need.id, amountVnd: 2 })).body.error?.code, 'IDEMPOTENCY_KEY_REUSED')
  assert.equal((await submit(sender.token, randomUUID(), new Uint8Array())).body.error?.code, 'EMPTY_FILE')
  const tooBig = new Uint8Array(RECEIPT_MAX_BYTES + 1)
  tooBig.set(png)
  assert.equal((await submit(sender.token, randomUUID(), tooBig)).status, 413)
  assert.equal((await submit(sender.token, randomUUID(), Uint8Array.from([37, 80, 68, 70, 45]))).status, 415)
  assert.equal((await db.select().from(files)).length, 1)
  const [file] = await db.select().from(files)
  for (const [token, status] of [[sender.token, 200], [owner.token, 200], [other.token, 404], [admin.token, 404], ['', 404]] as const) {
    const res = await fetch(base + `/api/files/${file.id}`, { headers: headers(token) })
    assert.equal(res.status, status)
    const data = new Uint8Array(await res.arrayBuffer())
    if (status === 200) assert.deepEqual(data, png)
  }
  const dashboard = async (token: string) =>
    (await fetch(base + '/api/me/dashboard', { headers: headers(token) })).json() as Promise<Dashboard>
  const publicDetail = await (await fetch(base + projectUrl)).json() as ProjectDetail
  assert.equal(publicDetail.needs[0].confirmedQty, 0)
  assert.equal(publicDetail.contributions.length, 0)
  assert.equal(publicDetail.pendingMoneyContributionCount, undefined)
  const ownerDetail = await (await fetch(base + projectUrl, { headers: headers(owner.token) })).json() as ProjectDetail
  assert.equal(ownerDetail.pendingMoneyContributionCount, 1)
  assert.equal(ownerDetail.permissions.actions.complete, false)
  const adminDetail = await fetch(base + `/api/admin/projects/${project.id}`, { headers: headers(admin.token) })
  assert.equal((await adminDetail.json() as { pendingMoneyCount: number }).pendingMoneyCount, 1)
  assert.ok((await dashboard(sender.token)).contributions.some((row) => row.status === 'submitted' && row.quantity === 250_000))
  assert.equal((await dashboard(other.token)).contributions.length, 0)
  const prematureClose = await fetch(base + projectUrl + '/complete', {
    method: 'POST', headers: { ...headers(owner.token), 'content-type': 'application/json' },
    body: JSON.stringify({ report: 'Đã hoàn tất hoạt động và ghi chép kết quả thực hiện.' }),
  })
  assert.equal(prematureClose.status, 409)
  assert.equal((await prematureClose.json() as { error: { code: string } }).error.code, 'PENDING_MONEY_CONTRIBUTIONS')
  assert.ok(!(await dashboard(owner.token)).tasks.some((row) => row.kind === 'complete_project' && row.projectId === project.id))
  const exactLimit = new Uint8Array(RECEIPT_MAX_BYTES)
  exactLimit.set(png)
  const duplicateMetadata = { needItemId: need.id, amountVnd: 20_000, transactionCode: ' 0088 ', anonymous: true }
  assert.equal((await submit(sender.token, randomUUID(), exactLimit, duplicateMetadata)).status, 201)
  const secondReceipt = await submit(other.token, randomUUID(), png, duplicateMetadata)
  assert.equal(secondReceipt.status, 201)
  assert.equal(Object.hasOwn(secondReceipt.body, 'duplicateImage'), false)
  const proofs = await db.select().from(contributionProofs)
  assert.equal(proofs.filter((row) => row.duplicateImage).length, 2)
  assert.equal(proofs.filter((row) => row.duplicateTransactionCode).length, 2)
  assert.equal(proofs.filter((row) => row.transactionCode === '0088').length, 2)

  await db.execute(sql.raw(`create function fail_insert_proof() returns trigger language plpgsql as $$
     begin raise exception 'TEST_PROOF_FAILURE'; end $$`))
  await db.execute(sql.raw('create trigger fail_insert_proof before insert on contribution_proofs for each row execute function fail_insert_proof()'))
  try {
    assert.equal((await submit(sender.token, randomUUID(), png)).status, 500)
    assert.equal((await db.select().from(files)).length, 3)
    assert.equal((await db.select().from(contributionProofs)).length, 3)
    assert.equal((await db.select().from(moneyContributions)).length, 3)
  } finally {
    await db.execute(sql.raw('drop trigger fail_insert_proof on contribution_proofs'))
  }

  await db.update(projects).set({ treasurerId: sender.id }).where(eq(projects.id, project.id))
  await db.insert(contributions).values({
    projectId: project.id, needItemId: need.id, contributorId: other.id, quantity: 1_000, status: 'confirmed',
  })
  const reusedFile = await fetch(base + projectUrl + '/expenses', {
    method: 'POST', headers: { ...headers(owner.token), 'content-type': 'application/json' },
    body: JSON.stringify({ needItemId: need.id, receiptFileId: file.id, amount: 100, description: 'Vật tư cần bổ sung' }),
  })
  assert.equal(reusedFile.status, 422)
  assert.equal((await reusedFile.json() as { error: { code: string } }).error.code, 'INVALID_RECEIPT_FILE')
  const oldRoute = await fetch(base + projectUrl + '/contributions', {
    method: 'POST', headers: { ...headers(sender.token), 'content-type': 'application/json' },
    body: JSON.stringify({ needItemId: need.id, quantity: 1 }),
  })
  assert.equal(oldRoute.status, 409)
  await db.update(projects).set({ status: 'completed' }).where(eq(projects.id, project.id))
  assert.equal((await submit(sender.token, key)).status, 201)
  assert.equal((await submit(sender.token)).body.error?.code, 'PROJECT_NOT_ACCEPTING')
  const closedLegacyRoute = await fetch(base + projectUrl + '/contributions', {
    method: 'POST', headers: { ...headers(sender.token), 'content-type': 'application/json' },
    body: JSON.stringify({ needItemId: need.id, quantity: 1 }),
  })
  assert.equal((await closedLegacyRoute.json() as { error: { code: string } }).error.code, 'PROJECT_NOT_ACCEPTING')
  const hidden = await fetch(base + `/api/admin/projects/${project.id}/hide`, {
    method: 'POST', headers: { ...headers(admin.token), 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'Tạm ẩn để kiểm thông tin.' }),
  })
  assert.equal(hidden.status, 200)
  assert.equal((await submit(sender.token)).status, 404)
  assert.equal((await submit(admin.token)).body.error?.code, 'USER_ROLE_REQUIRED')
  assert.ok((await dashboard(sender.token)).contributions.some((row) => row.availability === 'unavailable'))
  assert.equal((await dashboard(admin.token)).contributions.length, 0)
})
