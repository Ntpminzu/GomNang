import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import type { ProjectDetail, UserRef } from '@gomnang/domain/types.ts'
import type { Dashboard } from '@gomnang/domain/dashboard.ts'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { contributions, needItems, projectChangeRequests, projectPayoutVersions, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('transfer instructions require the latest approved account and dashboard notice requires participation', async (t) => {
  const { db, close } = await openDb(null)
  const server = createApp({
    db, secret: new TextEncoder().encode('transfer-instructions-secret-at-least-32-bytes'),
    devLoginEnabled: true, today: () => '2026-12-01', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: null },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  async function call<T>(method: string, path: string, token?: string, body?: unknown) {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(10_000),
    })
    return { status: response.status, headers: response.headers, body: await response.json() as T }
  }
  async function register(name: string, role: 'user' | 'admin' | 'verifier' = 'user') {
    const { status, body } = await call<{ token: string; user: UserRef }>('POST', '/api/auth/register', undefined, {
      name, phone: '0901234567', email: `${name}@example.test`, password: 'test-password-123', confirmPassword: 'test-password-123',
    })
    assert.equal(status, 201)
    if (role !== 'user') await db.update(users).set({ role }).where(eq(users.id, body.user.id))
    return { token: body.token, id: body.user.id }
  }
  const owner = await register('owner')
  const donor = await register('donor')
  const outsider = await register('outsider')
  const verifier = await register('reviewer', 'verifier')
  const admin = await register('administrator', 'admin')
  const payout = { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '001234567' }
  const [project] = await db.insert(projects).values({
    name: 'Project requesting funds', goal: 'Fund school supplies for local students', location: 'Town hall',
    beneficiaryGroup: 'Students', startDate: '2026-11-25', endDate: '2026-12-03', status: 'published', coordinatorId: owner.id, payout,
  }).returning()
  const [open, full, legacy] = await db.insert(needItems).values([
    { projectId: project.id, targetQty: 100_000, kind: 'money', label: 'Books', unit: 'VND', position: 0 },
    { projectId: project.id, targetQty: 100_000, kind: 'money', label: 'Pens', unit: 'VND', position: 1 },
    { projectId: project.id, targetQty: 100, kind: 'money', label: 'Supplies', unit: 'VND', position: 2, moneyUnitReviewRequired: true },
  ]).returning()
  await db.insert(contributions).values([
    { projectId: project.id, needItemId: open.id, contributorId: donor.id, quantity: 100_000, status: 'committed' },
    { projectId: project.id, needItemId: full.id, contributorId: donor.id, quantity: 100_000, status: 'confirmed' },
  ])
  const path = `/api/projects/${project.id}`
  const detail = (token?: string) => call<ProjectDetail>('GET', path, token)
  const unverified = await detail(donor.token)
  assert.equal(unverified.body.transferInstructions, null)
  assert.deepEqual(unverified.body.moneyContributionNeedIds, [open.id])
  assert.equal(unverified.body.transferUnavailableReason, 'PAYOUT_NOT_VERIFIED')
  const approve = async (account: typeof payout, at: Date, projectId = project.id, status: 'approved' | 'rejected' = 'approved') => {
    const [request] = await db.insert(projectChangeRequests).values({
      projectId, requestedBy: owner.id, before: { payout }, proposed: { payout: account },
      status, decidedBy: admin.id, decidedAt: at, reason: status === 'rejected' ? 'Fixture chưa được duyệt.' : null,
    }).returning()
    await db.insert(projectPayoutVersions).values({ projectId, ...account, changeRequestId: request.id, approvedAt: at })
  }
  await approve(payout, new Date('2026-11-30T00:00:00Z'), project.id, 'rejected')
  assert.equal((await detail(donor.token)).body.transferInstructions, null)
  await approve(payout, new Date('2026-12-01T00:00:00Z'))
  const first = await detail(donor.token)
  assert.ok(first.body.transferInstructions)
  assert.equal(first.body.transferInstructions.accountNumber, '001234567')
  assert.deepEqual(first.body.moneyContributionNeedIds, [open.id])
  assert.match(first.body.transferInstructions.suggestedContent, /^GN P[A-Z0-9]+ U[A-Z0-9]+$/)
  assert.notEqual(first.body.transferInstructions.suggestedContent, (await detail(outsider.token)).body.transferInstructions?.suggestedContent)
  assert.equal(first.body.transferInstructions.suggestedContent, (await detail(donor.token)).body.transferInstructions?.suggestedContent)
  const [secondProject] = await db.insert(projects).values({ ...project, id: undefined, name: 'Another funded project' }).returning()
  await db.insert(needItems).values({ ...open, id: undefined, projectId: secondProject.id })
  await approve(payout, new Date('2026-12-01T00:00:00Z'), secondProject.id)
  const second = (await call<ProjectDetail>('GET', `/api/projects/${secondProject.id}`, donor.token)).body.transferInstructions
  assert.ok(second)
  const codes = (content: string) => content.split(' ').slice(1)
  assert.notEqual(codes(second.suggestedContent)[0], codes(first.body.transferInstructions.suggestedContent)[0])
  assert.equal(codes(second.suggestedContent)[1], codes(first.body.transferInstructions.suggestedContent)[1])
  assert.equal(first.headers.get('cache-control'), 'private, no-store')
  assert.equal((await detail()).body.transferUnavailableReason, 'LOGIN_REQUIRED')
  assert.equal((await detail(owner.token)).body.transferUnavailableReason, 'OWNER_CANNOT_CONTRIBUTE')
  for (const staff of [admin, verifier]) {
    const response = await detail(staff.token)
    assert.equal(response.status, 200)
    assert.equal(response.body.transferInstructions, null)
    assert.equal(response.body.transferUnavailableReason, 'USER_ROLE_REQUIRED')
    assert.deepEqual(response.body.moneyContributionNeedIds, [])
  }
  assert.ok(!first.body.moneyContributionNeedIds?.includes(legacy.id))

  const newPayout = { ...payout, accountNumber: '0098765' }
  await approve(newPayout, new Date('2026-12-01T00:01:00Z'))
  assert.equal((await detail(donor.token)).body.transferInstructions, null, 'older matching record does not verify current payout')
  await db.update(projects).set({ payout: newPayout }).where(eq(projects.id, project.id))
  assert.equal((await detail(donor.token)).body.transferInstructions?.accountNumber, '0098765')
  const moderationPath = `/api/admin/projects/${project.id}`
  assert.equal((await call('POST', moderationPath + '/hide', admin.token, { reason: 'Đang kiểm tra thông tin.' })).status, 200)
  assert.equal((await detail(donor.token)).status, 404)
  assert.equal((await detail(outsider.token)).status, 404)
  const participant = await call<Dashboard>('GET', '/api/me/dashboard', donor.token)
  assert.ok(participant.body.contributions.some((row) => row.projectId === project.id && row.availability === 'unavailable'))
  const directOnly = await call<Dashboard>('GET', '/api/me/dashboard', outsider.token)
  assert.ok(!directOnly.body.contributions.some((row) => row.projectId === project.id))
  assert.equal((await call('POST', moderationPath + '/restore', admin.token, { reason: 'Đã kiểm tra thông tin.' })).status, 200)
  assert.equal((await detail(donor.token)).body.transferInstructions?.accountNumber, '0098765')
})
