import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { DEMO_CONTRIBUTIONS, DEMO_IDS, DEMO_USERS } from '@gomnang/domain/demo-data.ts'
import { createActionTools, changeDraft, confirmDraft, storeDraft } from '../../src/modules/chat/agent-actions.service.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { seedIfEmpty } from '../../src/infrastructure/database/seed.ts'
import { agentActionDrafts, contributions } from '../../src/infrastructure/database/schema.ts'
import { createContributionEvents } from '../../src/modules/contributions/contributions.events.ts'
import * as audit from '../../src/infrastructure/audit/audit.repository.ts'
import * as projects from '../../src/modules/projects/projects.repository.ts'
import * as contributionRepository from '../../src/modules/contributions/contributions.repository.ts'
import { createApp } from '../../src/app.ts'
import { users } from '../../src/infrastructure/database/schema.ts'
import { fixtureEmbedder, fixtureGuard } from '../helpers/chat-fixture.ts'
import { hashSync } from 'bcryptjs'
import type { AddressInfo } from 'node:net'

const input = { message: 'Báo đã bàn giao', history: [] }
const row = DEMO_CONTRIBUTIONS.find(c => c.status === 'committed')!
const actor = DEMO_USERS.find(user => user.id === row.contributorId)!
const other = DEMO_USERS.find(user => user.role === 'user' && user.id !== actor.id)!

test('handover confirmation is versioned, atomic and retries with one receipt and SSE', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  await seedIfEmpty(db)
  let time = new Date('2026-12-05T00:00:00Z').getTime()
  const events = createContributionEvents()
  const deliveries: string[] = []
  const deps = { db, projects, contributions: contributionRepository, audit, now: () => new Date(time), events: {
    ...events, publish(id: string) { deliveries.push(id); events.publish(id) },
  } }
  const tools = createActionTools(deps)

  await assert.rejects(tools.prepareHandover!({ contributionId: row.id }, {
    ...input, context: { kind: 'handover', contributionId: DEMO_IDS.projects.hoaMai },
  }, actor), { code: 'AGENT_TARGET_CONFLICT' })
  const created = (await tools.prepareHandover!({ contributionId: row.id, note: 'đã trao' }, input, actor)).draft!
  assert.equal(created.version, 1)
  await assert.rejects(confirmDraft(deps, created.id, 1, other), { code: 'AGENT_DRAFT_NOT_FOUND' })
  const changed = await changeDraft(deps, created.id, { version: 1, changes: { note: 'đã giao tận tay' } }, actor)
  assert.equal(changed?.version, 2)
  assert.equal(changed?.expiresAt, created.expiresAt)
  await assert.rejects(confirmDraft(deps, created.id, 1, actor), { code: 'AGENT_DRAFT_VERSION_CHANGED' })

  // Force audit to fail after the contribution status changed within the transaction.
  await assert.rejects(confirmDraft({ ...deps, audit: {
    ...audit, async appendAudit() { throw new Error('fixture audit rollback') },
  } }, created.id, 2, actor), /fixture audit rollback/)
  assert.equal((await db.select().from(contributions).where(eq(contributions.id, row.id)))[0]?.status, 'committed')
  assert.equal(deliveries.length, 0)
  const [first, retry] = await Promise.all([
    confirmDraft(deps, created.id, 2, actor),
    confirmDraft(deps, created.id, 2, actor),
  ])
  assert.deepEqual(first, retry)
  assert.equal(first.result.status, 'delivered')
  assert.equal(deliveries.length, 1)
  time += 30 * 60_000
  assert.deepEqual(await confirmDraft(deps, created.id, 2, actor), first)
  time += 24 * 60 * 60_000
  await assert.rejects(confirmDraft(deps, created.id, 2, actor), { code: 'AGENT_DRAFT_EXPIRED' })
  assert.equal(deliveries.length, 1)
})

test('contribution drafts expire, can be cancelled, and competing confirms obey current capacity', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  await seedIfEmpty(db)
  let time = new Date('2026-12-05T00:00:00Z').getTime()
  const deps = { db, projects, contributions: contributionRepository, audit, now: () => new Date(time) }
  const tools = createActionTools(deps)
  const args = { projectId: DEMO_IDS.projects.hoaMai, needItemId: DEMO_IDS.needs.com, quantity: 20 }
  const prepare = async () => (await tools.prepareContribution!(args, input, actor)).draft!
  const expired = await prepare()
  time += 15 * 60_000
  await assert.rejects(confirmDraft(deps, expired.id, 1, actor), { code: 'AGENT_DRAFT_EXPIRED' })
  const cancelled = await prepare()
  await changeDraft(deps, cancelled.id, { version: 1, cancel: true }, actor)
  await assert.rejects(confirmDraft(deps, cancelled.id, 1, actor), { code: 'AGENT_DRAFT_CANCELLED' })
  const first = await prepare()
  const second = await prepare()
  const results = await Promise.allSettled([confirmDraft(deps, first.id, 1, actor), confirmDraft(deps, second.id, 1, actor)])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.equal(results.find(r => r.status === 'rejected')?.reason.code, 'EXCEEDS_REMAINING')
  const stored = await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.actorId, actor.id))
  assert.equal(stored.filter(r => r.status === 'confirmed').length, 1)
})

test('chat edit needs an explicit draft, keeps parallel drafts and a target change keeps the old draft', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  await seedIfEmpty(db)
  const deps = { db, projects, contributions: contributionRepository, audit }
  const tools = createActionTools(deps)
  const args = { projectId: DEMO_IDS.projects.hoaMai, needItemId: DEMO_IDS.needs.com, quantity: 2 }
  const first = (await tools.prepareContribution!(args, input, actor)).draft!
  const second = (await tools.prepareContribution!(args, input, actor)).draft!
  // Thiếu selectedDraft: không tự dò nháp, hướng dẫn mở đúng nháp.
  await assert.rejects(tools.prepareContribution!({ ...args, quantity: 4 },
    { ...input, message: 'Sửa số lượng thành 4' }, actor), (error: { code: string; message: string }) => error.code === 'AGENT_TARGET_CONFLICT' && /Sửa bằng chat/.test(error.message))
  assert.deepEqual((await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.id, first.id)))[0]?.version, 1)
  await assert.rejects(tools.prepareContribution!({ ...args, quantity: 4 }, {
    ...input, message: 'Sửa số lượng thành 4', selectedDraft: { id: first.id, version: 2 },
  }, actor), { code: 'AGENT_DRAFT_VERSION_CHANGED' })
  const changed = (await tools.prepareContribution!({ ...args, quantity: 4 }, {
    ...input, message: 'Sửa số lượng thành 4', selectedDraft: { id: first.id, version: 1 },
  }, actor)).draft!
  assert.equal(changed.id, first.id)
  assert.equal(changed.version, 2)
  assert.deepEqual(changed.input, { quantity: 4 })
  const selection = { ...input, selectedDraft: { id: first.id, version: 2 } }
  assert.equal(first.type, 'create_contribution')
  if (first.type !== 'create_contribution') throw new Error('fixture type mismatch')
  await assert.rejects(storeDraft(deps, { type: 'create_contribution', target: { ...first.target, needItemId: DEMO_IDS.needs.sua },
    input: { quantity: 0 } }, selection, actor))
  assert.equal((await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.id, first.id)))[0]?.status, 'pending')
  // Đổi đối tượng: tạo nháp mới, nháp cũ giữ version, trạng thái và hạn.
  const handover = (await tools.prepareHandover!({ contributionId: row.id }, selection, actor)).draft!
  assert.notEqual(handover.id, first.id)
  const [kept] = await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.id, first.id))
  assert.deepEqual([kept?.status, kept?.version, kept?.expiresAt.toISOString()], ['pending', 2, new Date(first.expiresAt).toISOString()])
  assert.equal((await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.id, second.id)))[0]?.status, 'pending')
  // Sửa và xác nhận cạnh tranh cùng version: đúng một bên thắng, không ghi nghiệp vụ hai lần.
  const raced = await Promise.allSettled([
    confirmDraft(deps, first.id, 2, actor),
    tools.prepareContribution!({ ...args, quantity: 6 }, { ...input, message: 'Đổi thành 6', selectedDraft: { id: first.id, version: 2 } }, actor),
  ])
  assert.equal(raced.filter(result => result.status === 'fulfilled').length, 1)
  const [afterRace] = await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.id, first.id))
  if (afterRace?.status === 'confirmed') {
    assert.deepEqual(await confirmDraft(deps, first.id, 2, actor), await confirmDraft(deps, first.id, 2, actor))
    assert.equal((await db.select().from(contributions).where(eq(contributions.contributorId, actor.id))).filter(item => item.needItemId === DEMO_IDS.needs.com && item.quantity === 4).length, 1)
  } else assert.equal(afterRace?.version, 3)
})

test('authenticated HTTP confirm works for a shown draft with the Agent model disabled', async t => {
  const { db, close } = await openDb(null)
  await seedIfEmpty(db)
  const password = 'agent-confirm-test-password'
  await db.update(users).set({ passwordHash: hashSync(password, 4) }).where(eq(users.id, actor.id))
  const tools = createActionTools({ db, projects, contributions: contributionRepository, audit })
  const draft = (await tools.prepareHandover!({ contributionId: row.id }, input, actor)).draft!
  const server = createApp({ db, secret: new Uint8Array(32), devLoginEnabled: false,
    today: () => '2026-12-05', chatModel: { name: 'disabled', client: null }, chatEmbedder: fixtureEmbedder, chatGuard: fixtureGuard,
  }).listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await close() })
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  assert.equal(await (await fetch(base + '/api/agent/model')).json(), null)
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: actor.email, password }) })
  assert.equal(login.status, 200)
  const { token } = await login.json() as { token: string }
  const response = await fetch(base + `/api/agent/drafts/${draft.id}/confirm`, { method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ version: 1 }) })
  assert.equal(response.status, 200)
  assert.deepEqual((await response.json() as { result: unknown }).result, { contributionId: row.id, status: 'delivered' })
})
