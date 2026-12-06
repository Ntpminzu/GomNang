import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import type { TestContext } from 'node:test'
import { eq } from 'drizzle-orm'
import type { FileMeta, ProjectDetail } from '@gomnang/domain/types.ts'
import { createApp } from '../../src/app.ts'
import { openDb, type Db } from '../../src/infrastructure/database/client.ts'
import { contributions, files, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from './chat-fixture.ts'

type Actor = { id: string; token: string }
const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3)

export async function expectError(response: Response, status: number, code: string) {
  assert.equal(response.status, status, await response.clone().text())
  const body = await response.json() as { error: { code: string } }
  assert.equal(body.error.code, code)
}

export async function expenseFixture(t: TestContext, open: () => Promise<{ db: Db; close: () => Promise<void> }> = () => openDb(null)) {
  const { db, close } = await open()
  const app = createApp({ db, secret: new TextEncoder().encode('expense-fixture-secret-at-least-32-bytes'),
    devLoginEnabled: true, today: () => '2026-12-02', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: null } })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const auth = (actor?: Actor): Record<string, string> => actor ? { authorization: `Bearer ${actor.token}` } : {}
  const get = (path: string, actor?: Actor) => fetch(base + path, { headers: auth(actor) })
  const post = (path: string, body: unknown, actor?: Actor) => fetch(base + path, {
    method: 'POST', headers: { ...auth(actor), 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  async function register(name: string, role: 'user' | 'admin' | 'verifier' = 'user'): Promise<Actor> {
    const response = await post('/api/auth/register', { name, phone: '0901234567', email: `${name}@example.test`,
      password: 'test-password-123', confirmPassword: 'test-password-123' })
    assert.equal(response.status, 201)
    const { token, user } = await response.json() as { token: string; user: { id: string } }
    if (role !== 'user') await db.update(users).set({ role }).where(eq(users.id, user.id))
    return { token, id: user.id }
  }

  const owner = await register('owner')
  const treasurer = await register('treasurer')
  const donor = await register('donor')
  const admin = await register('admin', 'admin')
  const verifier = await register('verifier', 'verifier')
  async function makeProject(name: string, funds = 100_000, withConfirmedFunds = true) {
    const [project] = await db.insert(projects).values({ name, goal: 'Fund supplies for local students', location: 'Town hall',
      beneficiaryGroup: 'Students', startDate: '2026-12-01', endDate: '2026-12-10', status: 'in_progress',
      coordinatorId: owner.id, treasurerId: treasurer.id }).returning()
    const [need] = await db.insert(needItems).values({ projectId: project.id, targetQty: funds, kind: 'money',
      label: 'Books', unit: 'VND', position: 0 }).returning()
    if (withConfirmedFunds) await db.insert(contributions).values({ projectId: project.id, needItemId: need.id, contributorId: donor.id,
      status: 'confirmed', quantity: funds })
    return { id: project.id, needId: need.id, path: `/api/projects/${project.id}` }
  }
  async function seedFile(projectId: string, actor = owner) {
    const [file] = await db.insert(files).values({ data: png, mime: 'image/png', size: png.length, name: 'receipt.png',
      projectId, uploadedBy: actor.id, purpose: 'expense_receipt' }).returning({ id: files.id })
    return file.id
  }
  const upload = (path: string, actor?: Actor) => fetch(base + path + '/receipts', { method: 'POST', body: png, headers: {
    ...auth(actor), 'content-type': 'image/png', 'x-file-name': encodeURIComponent('chứng từ.png'),
  } })
  async function uploadedFile(path: string, actor = owner) {
    const response = await upload(path, actor)
    assert.equal(response.status, 201, await response.clone().text())
    return response.json() as Promise<FileMeta>
  }
  async function detail(path: string, actor?: Actor) {
    const response = await get(path, actor)
    assert.equal(response.status, 200, await response.clone().text())
    return response.json() as Promise<ProjectDetail>
  }
  const hide = (projectId: string) => db.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.id,
    hiddenReason: 'Fixture checks expense file privacy' }).where(eq(projects.id, projectId))
  const readFile = (id: string, actor?: Actor) => get(`/api/files/${id}`, actor)
  const patch = (path: string, body: unknown, actor?: Actor) => fetch(base + path, {
    method: 'PATCH', headers: { ...auth(actor), 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  return { db, owner, treasurer, donor, admin, verifier, makeProject, seedFile, upload, uploadedFile, get, post, patch, detail, hide, readFile }
}
