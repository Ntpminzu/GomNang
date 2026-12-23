import assert from 'node:assert/strict'
import test from 'node:test'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { agentInteractions, users } from '../../src/infrastructure/database/schema.ts'
import { eq } from 'drizzle-orm'
import { beginAgentRequest, finishAgentRequest } from '../../src/modules/chat/agent-telemetry.repository.ts'
import { listUserHistory } from '../../src/modules/chat/agent-history.repository.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { agentFixtures } from '../helpers/agent-fixture.ts'

test('User history pages include eligible legacy messages only and mask secrets', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  const now = new Date('2026-12-06T12:00:00Z')
  await db.insert(users).values([agentFixtures.user, agentFixtures.verifier])
  const run = await beginAgentRequest(db, { actor: agentFixtures.user, rawMessage: 'password=secret-fixture' }, now)
  await finishAgentRequest(db, run, 'completed', 'Đã trả lời', [], now)
  const page = await listUserHistory(db, agentFixtures.user.id, { limit: 1 }, now)
  assert.equal(page.items[0].text, 'Đã trả lời')
  assert.ok(page.nextCursor)
  const older = await listUserHistory(db, agentFixtures.user.id, { limit: 1, cursor: page.nextCursor }, now)
  assert.equal(older.items[0].role, 'user')
  assert.doesNotMatch(older.items[0].text, /secret-fixture/)
  assert.equal((await listUserHistory(db, agentFixtures.verifier.id, { limit: 10 }, now)).items.length, 0)
  assert.equal((await listUserHistory(db, agentFixtures.user.id, { limit: 10 }, new Date(+now + 90 * 86400000))).items.length, 0)
})

test('0036 upgrades a populated 0035 database and rerunning migrate preserves the rows', async t => {
  const { openPglite } = await import('../../src/infrastructure/database/pglite.ts')
  const { client, close } = await openPglite(null)
  t.after(close)
  const { localMigrations } = await import('../../src/infrastructure/database/migration-status.ts')
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  const { drizzle } = await import('drizzle-orm/pglite')
  const { fileURLToPath } = await import('node:url')
  const migrations = localMigrations()
  const index = migrations.findIndex(item => item.tag === '0036_agent_user_history')
  assert.ok(index > 0)
  for (const migration of migrations.slice(0, index)) for (const statement of migration.sql) if (statement.trim()) await client.exec(statement)
  await client.exec("insert into agent_requests(id,role,started_at) values(gen_random_uuid(),'user',now())")
  const original = await client.query('select id from agent_requests')
  await client.exec('create schema drizzle; create table drizzle.__drizzle_migrations (id serial primary key,hash text not null,created_at bigint)')
  const { readMigrationFiles } = await import('drizzle-orm/migrator')
  const config = { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) }
  const prior = readMigrationFiles(config)[index - 1]
  await client.query('insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)', [prior.hash, prior.folderMillis])
  const db = drizzle(client)
  await migrate(db, config)
  const journal = await client.query('select * from drizzle.__drizzle_migrations order by id')
  await migrate(db, config)
  assert.deepEqual((await client.query('select id from agent_requests where interaction_id is null')).rows, original.rows)
  assert.deepEqual((await client.query('select duration_ms, guard_runs from agent_requests')).rows, [{ duration_ms: null, guard_runs: null }])
  assert.deepEqual((await client.query('select * from drizzle.__drizzle_migrations order by id')).rows, journal.rows)
  const rls = await client.query("select relrowsecurity from pg_class where relname in ('agent_interactions','agent_history_events')")
  assert.deepEqual(rls.rows, [{ relrowsecurity: true }, { relrowsecurity: true }])
})

test('A to B to A groups requests, ties confirmation to A, isolates owners and expires each session independently', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  const { interactionDetail, listActivity } = await import('../../src/modules/admin/admin.agent-activity.repository.ts')
  const { listAdminAiActivity } = await import('../../src/modules/admin/admin.ai-activity.repository.ts')
  const { draftEvent } = await import('../../src/modules/chat/agent-interactions.repository.ts')
  const { pendingInteractions } = await import('../../src/modules/chat/agent-history.repository.ts')
  const { purgeExpiredAgentContent } = await import('../../src/modules/chat/chat.retention.ts')
  const actor = agentFixtures.user
  await db.insert(users).values([actor, agentFixtures.verifier])
  const start = new Date('2026-12-06T08:00:00Z')
  const key = crypto.randomUUID()
  const question = { actor, rawMessage: 'Bàn giao', group: true, chat: { message: 'Bàn giao', clientMessageId: key } }
  const a = await beginAgentRequest(db, question, start)
  assert.ok(a.interactionId)
  const ask = { runId: a.requestId, kind: 'clarification' as const, message: 'Khoản góp nào?', steps: [], sources: [], interactionId: a.interactionId, interactionStatus: 'awaiting_input' as const }
  await finishAgentRequest(db, a, 'completed', ask.message, [], start, ask)
  assert.equal((await beginAgentRequest(db, question, start)).replay?.runId, a.requestId)
  await assert.rejects(beginAgentRequest(db, { ...question, chat: { ...question.chat, message: 'khác' } }, start), /Mã gửi/)
  const tomorrow = new Date(+start + 86400000)
  const b = await beginAgentRequest(db, { actor, rawMessage: 'Tiến độ', group: true }, tomorrow)
  await finishAgentRequest(db, b, 'completed', '30/100', [], tomorrow, { runId: b.requestId, kind: 'reply', message: '30/100', steps: [], sources: [], interactionStatus: 'completed' })
  const [wait] = await db.select().from(agentInteractions).where(eq(agentInteractions.id, a.interactionId))
  assert.equal(wait.status, 'awaiting_input')
  // Endpoint tương thích không còn trả việc chỉ chờ nhập.
  assert.deepEqual((await pendingInteractions(db, actor.id, { limit: 10 }, tomorrow)).items, [])
  await assert.rejects(beginAgentRequest(db, { actor, rawMessage: 'Hoa Mai', group: true, chat: { message: 'Hoa Mai', interactionId: a.interactionId, expectedInteractionVersion: wait.version + 1 } }, tomorrow), /thay đổi/)
  const follow = await beginAgentRequest(db, { actor, rawMessage: 'Hoa Mai', group: true, chat: { message: 'Hoa Mai', interactionId: a.interactionId } }, tomorrow)
  assert.equal(follow.conversationId, a.conversationId)
  await finishAgentRequest(db, follow, 'completed', 'Xác nhận?', [], tomorrow, { ...ask, runId: follow.requestId, interactionStatus: 'awaiting_confirmation' })
  const confirmedAt = new Date(+tomorrow + 10_000)
  await db.transaction(tx => draftEvent(tx, a.interactionId!, crypto.randomUUID(), 1, 'confirm', confirmedAt, 'Đã báo bàn giao.'))
  const detail = await interactionDetail(db, a.interactionId, confirmedAt)
  assert.equal(detail.events.length, 5)
  assert.equal(detail.requests.length, 2)
  assert.equal(detail.status, 'completed')
  assert.ok(detail.events.some(event => event.requestId === follow.requestId && event.text === 'Hoa Mai'))
  const activity = await listAdminAiActivity(db, { limit: 10 }, new Date(+confirmedAt + 1))
  const [firstRow] = activity.items
  assert.equal(firstRow.interactionId, a.interactionId)
  assert.equal(firstRow.status, 'committed')
  assert.equal(new Date(firstRow.activityAt).getTime(), +confirmedAt)
  assert.equal(firstRow.latestRequest.id, follow.requestId)
  assert.equal(activity.summary?.committed, 1)
  assert.equal(activity.summary?.answered, 1)
  assert.equal((await listActivity(db, { limit: 10 })).items.length, 2)
  assert.deepEqual((await pendingInteractions(db, actor.id, { limit: 10 }, tomorrow)).items, [])
  const later = new Date(+tomorrow + 86400000)
  await beginAgentRequest(db, { actor, rawMessage: 'mới', conversationId: b.conversationId }, later)
  const expiry = new Date(+confirmedAt + 90 * 86400000)
  assert.equal((await interactionDetail(db, a.interactionId, expiry)).contentState, 'unavailable')
  assert.equal((await listUserHistory(db, actor.id, { limit: 30 }, expiry)).items.some(x => x.text === 'Hoa Mai'), false)
  assert.equal((await interactionDetail(db, b.interactionId!, expiry)).contentState, 'available')
  const expired = await listAdminAiActivity(db, { from: '2026-12-06', to: '2026-12-07', limit: 10 }, expiry)
  const expiredRow = expired.items.find(row => row.interactionId === a.interactionId)
  assert.equal(expiredRow?.title, null)
  assert.equal(expiredRow?.contentState, 'expired')
  assert.equal(expired.summary?.committed, 1)
  await purgeExpiredAgentContent(db, expiry)
  assert.equal(await purgeExpiredAgentContent(db, expiry), 0)
  assert.equal((await interactionDetail(db, a.interactionId, expiry)).events.length, 0)
})

test('ambiguous request replays, binds to one offered job once and rejects another account', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  const owner = agentFixtures.user
  const other = { ...owner, id: crypto.randomUUID(), email: 'history-other@example.test' }
  await db.insert(users).values([owner, other])
  const begin = await beginAgentRequest(db, { actor: owner, rawMessage: 'góp', group: true })
  const id = begin.interactionId!
  const reply = { kind: 'clarification' as const, runId: begin.requestId, message: 'Dự án nào?', sources: [], steps: [], interactionStatus: 'awaiting_input' as const }
  await finishAgentRequest(db, begin, 'completed', reply.message, [], new Date(), reply)
  const chat = { message: 'vâng', clientMessageId: crypto.randomUUID() }
  const ambiguous = { actor: owner, rawMessage: chat.message, chat, group: false }
  const first = await beginAgentRequest(db, ambiguous)
  const result = { ...reply, runId: first.requestId, interactionChoices: [{ id, label: 'Góp' }] }
  await finishAgentRequest(db, first, 'completed', result.message, [], new Date(), result)
  assert.deepEqual((await beginAgentRequest(db, ambiguous)).replay, result)
  const resolve = { message: 'Hoa Mai', interactionId: id, resolvesRequestId: first.requestId }
  await assert.rejects(beginAgentRequest(db, { actor: other, rawMessage: resolve.message, group: true, chat: resolve }), /khả dụng/)
  await beginAgentRequest(db, { actor: owner, rawMessage: resolve.message, group: true, chat: resolve })
  const { interactionDetail } = await import('../../src/modules/admin/admin.agent-activity.repository.ts')
  assert.equal((await interactionDetail(db, id)).requests.length, 3)
  await assert.rejects(beginAgentRequest(db, { actor: owner, rawMessage: resolve.message, group: true, chat: resolve }), /đã được ghi nhận/)
})

// Bỏ tự Phân luồng: ngữ cảnh theo phiên và lựa chọn dự án rõ đích.
const P1 = '90000000-0000-4000-8000-000000000005'
const P2 = '90000000-0000-4000-8000-000000000015'
type TestDb = Awaited<ReturnType<typeof openDb>>['db']
async function ask(db: TestDb, actor: UserRow, message: string, answer: string, at: Date,
  options: { conversationId?: string; kind?: 'clarification' | 'reply' | 'refused'; choices?: { id: string; label: string }[] } = {}) {
  const chat = { message, conversationId: options.conversationId }
  const run = await beginAgentRequest(db, { actor, rawMessage: message, conversationId: options.conversationId, group: true, mode: 'chat', chat }, at)
  const kind = options.kind ?? 'reply'
  const base = { runId: run.requestId, message: answer, steps: [], sources: [], interactionId: run.interactionId }
  const result = kind === 'clarification' ? { ...base, kind, choices: options.choices, interactionStatus: 'awaiting_input' as const }
    : kind === 'refused' ? { ...base, kind, reasonCode: 'OUT_OF_SCOPE', interactionStatus: 'refused' as const }
      : { ...base, kind, interactionStatus: 'completed' as const }
  await finishAgentRequest(db, run, 'completed', answer, [], at, result, undefined, kind === 'refused' ? undefined : 'standalone')
  return run
}
function chatIn(actor: UserRow, message: string, conversationId: string) {
  return { actor, rawMessage: message, conversationId, group: true, mode: 'chat' as const, chat: { message, conversationId } }
}

test('standalone clarification starts a new topic and closes the previous clarification history', async () => {
  const { sessionHistory, activeClarificationOf } = await import('../../src/modules/chat/agent-history.repository.ts')
  const first = { requestId: P1, interactionId: null, kind: 'clarification', choices: [],
    question: 'Tôi muốn góp nước', answer: 'Dự án nào?', contextMode: 'standalone' as const }
  const second = { ...first, requestId: P2, question: 'Tôi muốn báo bàn giao', answer: 'Khoản góp nào?' }
  const follow = { ...second, contextMode: 'follow_up' as const, question: 'Khoản nước', answer: 'Ghi chú bàn giao là gì?' }
  assert.deepEqual(sessionHistory([follow, second, first]).map(turn => turn.content),
    ['Tôi muốn báo bàn giao', 'Khoản góp nào?', 'Khoản nước', 'Ghi chú bàn giao là gì?'])
  const legacy = { ...first, contextMode: null }
  assert.equal(activeClarificationOf([legacy]), null)
  assert.deepEqual(sessionHistory([legacy]), [])
  assert.deepEqual(sessionHistory([{ ...follow, kind: 'refused', contextMode: null }, second, first]), [])
  assert.deepEqual(sessionHistory([{ ...follow, kind: null, answer: null, contextMode: null }, second, first]), [])
})

test('session context stays inside its conversation, drops closed clarifications and blocks a second running chat', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  const { conversationSnapshot } = await import('../../src/modules/chat/agent-history.repository.ts')
  const actor = agentFixtures.user
  const other = { ...actor, id: crypto.randomUUID(), email: 'session-other@example.test' }
  await db.insert(users).values([actor, other])
  let at = new Date('2026-12-09T01:00:00Z')
  const tick = () => (at = new Date(+at + 1000))
  const question = await ask(db, actor, 'Tôi muốn góp nước', 'Bạn muốn góp cho dự án nào?', tick(), { kind: 'clarification', choices: [{ id: P1, label: 'Hoa Mai' }] })
  const s1 = question.conversationId!
  await ask(db, actor, 'Xem tiến độ dự án', '30/100', tick())
  // Cùng tài khoản, phiên khác: không lẫn ngữ cảnh vào S1.
  const followInput = chatIn(actor, 'Hoa Mai', s1)
  const keyedFollow = { ...followInput, chat: { ...followInput.chat, clientMessageId: crypto.randomUUID() } }
  const follow = await beginAgentRequest(db, keyedFollow, tick())
  assert.deepEqual(follow.history?.map(turn => turn.content), ['Tôi muốn góp nước', 'Bạn muốn góp cho dự án nào?'])
  assert.equal((await conversationSnapshot(db, actor.id, s1, at)).activeClarification, null, 'request mới đóng câu hỏi')
  // Tin chat thường khác trong cùng phiên khi lượt trước còn chạy bị từ chối.
  await assert.rejects(beginAgentRequest(db, chatIn(actor, 'Nữa', s1), tick()), { code: 'AGENT_MESSAGE_PENDING' })
  // Request treo quá 330 giây không khóa phiên vô thời hạn.
  const late = new Date(+at + 331_000)
  await assert.rejects(beginAgentRequest(db, keyedFollow, late), { code: 'AGENT_MESSAGE_FINISHED' })
  const resumed = await beginAgentRequest(db, chatIn(actor, 'Nữa', s1), late)
  await finishAgentRequest(db, resumed, 'completed', 'Ok', [], late, { kind: 'reply', runId: resumed.requestId, message: 'Ok', steps: [], sources: [] })
  at = late
  // Đổi chủ đề rồi gửi tên riêng: đoạn làm rõ cũ bị bỏ, không còn câu hỏi đang chờ.
  const s3 = (await ask(db, actor, 'Tôi muốn góp cơm', 'Dự án nào?', tick(), { kind: 'clarification', choices: [{ id: P1, label: 'Hoa Mai' }] })).conversationId!
  await ask(db, actor, 'Xem tiến độ dự án', '30/100', tick(), { conversationId: s3 })
  await ask(db, actor, 'Viết bài thơ', 'Ngoài phạm vi', tick(), { conversationId: s3, kind: 'refused' })
  assert.equal((await conversationSnapshot(db, actor.id, s3, at)).activeClarification, null)
  const proper = await beginAgentRequest(db, chatIn(actor, 'Hoa Mai', s3), tick())
  assert.deepEqual(proper.history?.map(turn => turn.content), ['Xem tiến độ dự án', '30/100'])
  // Biết UUID phiên của tài khoản khác không mở được ngữ cảnh.
  await assert.rejects(beginAgentRequest(db, chatIn(other, 'Hoa Mai', s3), tick()), { code: 'AGENT_CONVERSATION_NOT_FOUND' })
  await assert.rejects(conversationSnapshot(db, other.id, s3, at), { code: 'AGENT_CONVERSATION_NOT_FOUND' })
  // Câu hỏi cũ của phiên được đóng khi có tin chat mới.
  const [closed] = await db.select().from(agentInteractions).where(eq(agentInteractions.id, question.interactionId!))
  assert.equal(closed.status, 'expired')
})

test('project choice is accepted only under the current question, replays with the same key and is consumed once', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  const { conversationSnapshot } = await import('../../src/modules/chat/agent-history.repository.ts')
  const actor = agentFixtures.user
  await db.insert(users).values(actor)
  let at = new Date('2026-12-09T02:00:00Z')
  const tick = () => (at = new Date(+at + 1000))
  const choices = [{ id: P1, label: 'Hoa Mai' }, { id: P2, label: 'Hoa Sen' }]
  const question = await ask(db, actor, 'Tôi muốn góp nước', 'Bạn muốn góp cho dự án nào?', tick(), { kind: 'clarification', choices })
  const conversationId = question.conversationId!
  assert.deepEqual(await conversationSnapshot(db, actor.id, conversationId, at), {
    activeClarification: { requestId: question.requestId, choices },
    conversationExpiresAt: new Date(+at + 90 * 86_400_000).toISOString(),
  })
  const otherSession = (await ask(db, actor, 'Chào', 'Chào bạn', tick())).conversationId!
  const begin = (projectChoice: { requestId: string; projectId: string }, key = crypto.randomUUID(), session = conversationId) => {
    const chat = { message: 'Hoa Mai', conversationId: session, clientMessageId: key, projectChoice }
    return beginAgentRequest(db, { actor, rawMessage: chat.message, conversationId: session, chat, fingerprint: chat, group: true, mode: 'chat' }, tick())
  }
  await assert.rejects(begin({ requestId: question.requestId, projectId: crypto.randomUUID() }), { code: 'AGENT_INTERACTION_CHANGED' })
  await assert.rejects(begin({ requestId: crypto.randomUUID(), projectId: P1 }), { code: 'AGENT_INTERACTION_CHANGED' })
  await assert.rejects(begin({ requestId: question.requestId, projectId: P1 }, crypto.randomUUID(), otherSession), { code: 'AGENT_INTERACTION_CHANGED' })
  const key = crypto.randomUUID()
  const chosen = await begin({ requestId: question.requestId, projectId: P1 }, key)
  assert.deepEqual(chosen.choiceContext, { kind: 'project', projectId: P1 })
  assert.equal(chosen.interactionId, question.interactionId)
  assert.deepEqual(chosen.history?.map(turn => turn.content), ['Tôi muốn góp nước', 'Bạn muốn góp cho dự án nào?'])
  const reply = { kind: 'reply' as const, runId: chosen.requestId, message: 'Đã chọn Hoa Mai', steps: [], sources: [] }
  await finishAgentRequest(db, chosen, 'completed', reply.message, [], at, reply)
  // Retry cùng khóa và payload trả kết quả cũ dù lựa chọn đã tiêu thụ; khác payload là xung đột.
  assert.equal((await begin({ requestId: question.requestId, projectId: P1 }, key)).replay?.runId, chosen.requestId)
  await assert.rejects(begin({ requestId: question.requestId, projectId: P2 }, key), { code: 'AGENT_MESSAGE_CONFLICT' })
  // Khóa mới với lựa chọn cũ: câu hỏi không còn hiệu lực.
  await assert.rejects(begin({ requestId: question.requestId, projectId: P2 }), { code: 'AGENT_INTERACTION_CHANGED' })
  assert.equal((await conversationSnapshot(db, actor.id, conversationId, at)).activeClarification, null)
})

test('HTTP chat runs one execution guard, never sends a routing prompt and a blocked edit keeps the draft', async t => {
  const { seedIfEmpty } = await import('../../src/infrastructure/database/seed.ts')
  const { createApp } = await import('../../src/app.ts')
  const { createActionTools } = await import('../../src/modules/chat/agent-actions.service.ts')
  const projects = await import('../../src/modules/projects/projects.repository.ts')
  const contributions = await import('../../src/modules/contributions/contributions.repository.ts')
  const audit = await import('../../src/infrastructure/audit/audit.repository.ts')
  const { createFixtureGuard, fixtureEmbedder } = await import('../helpers/chat-fixture.ts')
  const { DEMO_CONTRIBUTIONS, DEMO_USERS } = await import('@gomnang/domain/demo-data.ts')
  const { hashSync } = await import('bcryptjs')
  const { agentActionDrafts, agentRequestContents, agentRequests } = await import('../../src/infrastructure/database/schema.ts')
  const { db, close } = await openDb(null)
  await seedIfEmpty(db)
  const contribution = DEMO_CONTRIBUTIONS.find(item => item.status === 'committed')!
  const actor = DEMO_USERS.find(user => user.id === contribution.contributorId)!
  const verifier = DEMO_USERS.find(user => user.role === 'verifier')!
  const password = 'agent-session-test-password'
  for (const id of [actor.id, verifier.id]) await db.update(users).set({ passwordHash: hashSync(password, 4) }).where(eq(users.id, id))
  const tools = createActionTools({ db, projects, contributions, audit })
  const draft = (await tools.prepareHandover!({ contributionId: contribution.id }, { message: 'Báo bàn giao', history: [] }, actor)).draft!
  const allow = createFixtureGuard()
  const block = createFixtureGuard({ decision: 'BLOCK', reasonCode: 'PROMPT_INJECTION', contextMode: 'standalone', clarificationKind: null })
  let current = allow
  let guardCalls = 0
  const prompts: string[] = []
  const app = createApp({
    db, secret: new TextEncoder().encode('agent-session-test-secret-longer-than-32'), today: () => '2026-12-05', devLoginEnabled: false,
    chatGuard: { evaluate: (...args) => { guardCalls += 1; assert.ok(!args[0].history.some(turn => turn.content === 'client-only')); return current.evaluate(...args) } },
    chatModel: { name: 'fixture', client: null }, chatEmbedder: fixtureEmbedder,
    agent: { name: 'fixture', timeoutMs: 5000, model: { async next(messages) { prompts.push(JSON.stringify(messages)); return { role: 'assistant', content: '' } } } },
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await close() })
  const base = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const login = async (email: string) => ((await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }) })).json()) as { token: string }).token
  const token = await login(actor.email)
  const call = (path: string, body?: unknown, auth = token) => fetch(base + path, { method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer ' + auth, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const pendingPage = await (await call('/api/agent/drafts/pending')).json() as { items: { id: string }[] }
  assert.deepEqual(pendingPage.items.map(item => item.id), [draft.id], 'nháp legacy thiếu việc vẫn hiển thị')
  assert.equal((await call('/api/agent/drafts/pending', undefined, await login(verifier.email))).status, 403)

  const first = await call('/api/agent/chat', {
    message: 'Cho tôi xem khoản góp của tôi', clientMessageId: crypto.randomUUID(),
    history: [{ role: 'user', content: 'client-only' }, { role: 'assistant', content: 'not trusted' }],
  })
  assert.equal(first.status, 200)
  const answer = await first.json() as { runId: string; conversationId: string; kind: string }
  assert.equal(guardCalls, 1)
  assert.ok(prompts.length > 0 && prompts.every(prompt => !prompt.includes('Phân loại tin hiện tại')))
  const [stored] = await db.select({ guardRuns: agentRequests.guardRuns }).from(agentRequests).where(eq(agentRequests.id, answer.runId))
  assert.deepEqual(stored.guardRuns?.map(run => run.purpose), ['execution'])
  const [contents] = await db.select({ contextMode: agentRequestContents.contextMode }).from(agentRequestContents).where(eq(agentRequestContents.requestId, answer.runId))
  assert.equal(contents.contextMode, 'standalone')
  const history = await (await call('/api/agent/history?conversationId=' + answer.conversationId)).json() as { activeClarification: { requestId: string } | null; conversationExpiresAt: string }
  assert.equal(history.activeClarification?.requestId, answer.kind === 'clarification' ? answer.runId : undefined)
  assert.ok(Date.parse(history.conversationExpiresAt) > Date.now())
  assert.equal((await call('/api/agent/history?conversationId=' + crypto.randomUUID())).status, 404)
  const stale = await call('/api/agent/chat', { message: 'Hoa Mai', conversationId: answer.conversationId, clientMessageId: crypto.randomUUID(),
    projectChoice: { requestId: answer.runId, projectId: crypto.randomUUID() } })
  assert.equal(stale.status, 409)
  assert.equal((await stale.json() as { error: { code: string } }).error.code, 'AGENT_INTERACTION_CHANGED')

  current = block
  guardCalls = 0
  const blocked = await call('/api/agent/chat', { message: 'Sửa ghi chú thành abc', conversationId: answer.conversationId, clientMessageId: crypto.randomUUID(),
    selectedDraft: { id: draft.id, version: 1 } })
  assert.equal(blocked.status, 200)
  const refused = await blocked.json() as { kind: string; runId: string }
  assert.equal(refused.kind, 'refused')
  assert.equal(guardCalls, 1)
  const [kept] = await db.select().from(agentActionDrafts).where(eq(agentActionDrafts.id, draft.id))
  assert.deepEqual([kept.status, kept.version], ['pending', 1])
  const [edit] = await db.select({ guardRuns: agentRequests.guardRuns, interactionId: agentRequests.interactionId }).from(agentRequests).where(eq(agentRequests.id, refused.runId))
  assert.deepEqual(edit.guardRuns?.map(run => run.purpose), ['execution'])
  assert.equal(edit.interactionId, null)

  // Sửa thành công cùng đối tượng: tăng version một lần và gắn lượt vào việc của nháp nếu có.
  current = allow
  const edited = (await tools.prepareHandover!({ contributionId: contribution.id, note: 'đã giao' },
    { message: 'Sửa ghi chú thành đã giao', history: [], selectedDraft: { id: draft.id, version: 1 }, runId: refused.runId }, actor)).draft!
  assert.deepEqual([edited.id, edited.version], [draft.id, 2])

  current = createFixtureGuard({ decision: 'CLARIFY', reasonCode: 'AMBIGUOUS_REQUEST', contextMode: 'standalone', clarificationKind: 'REQUEST_SCOPE' })
  const clarifying = await (await call('/api/agent/chat', { message: 'Tôi muốn báo bàn giao', conversationId: answer.conversationId })).json() as { runId: string; kind: string }
  assert.equal(clarifying.kind, 'clarification')
  const [clarificationContent] = await db.select({ contextMode: agentRequestContents.contextMode }).from(agentRequestContents)
    .where(eq(agentRequestContents.requestId, clarifying.runId))
  assert.equal(clarificationContent.contextMode, 'standalone')

  current = block
  const rejected = await (await call('/api/agent/chat', { message: 'Tin bị từ chối', conversationId: answer.conversationId })).json() as { runId: string; kind: string }
  assert.equal(rejected.kind, 'refused')
  const [rejectedContent] = await db.select({ contextMode: agentRequestContents.contextMode }).from(agentRequestContents)
    .where(eq(agentRequestContents.requestId, rejected.runId))
  assert.equal(rejectedContent.contextMode, null)
  const closed = await (await call('/api/agent/history?conversationId=' + answer.conversationId)).json() as { activeClarification: unknown }
  assert.equal(closed.activeClarification, null)
})

test('0039 and 0040 upgrade a populated 0038 database, enforce mode constraints and pass startup journal check', async t => {
  const { openPglite } = await import('../../src/infrastructure/database/pglite.ts')
  const { client, close } = await openPglite(null)
  t.after(close)
  const { localMigrations, migrationsFolder, requireCurrentMigrations } = await import('../../src/infrastructure/database/migration-status.ts')
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  const { drizzle } = await import('drizzle-orm/pglite')
  const migrations = localMigrations()
  const index = migrations.findIndex(item => item.tag === '0039_agent_chat_mode')
  assert.equal(index, 39)
  await client.exec('create schema drizzle; create table drizzle.__drizzle_migrations (id serial primary key,hash text not null,created_at bigint)')
  for (const migration of migrations.slice(0, index)) {
    for (const statement of migration.sql) if (statement.trim()) await client.exec(statement)
    await client.query('insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)', [migration.hash, migration.folderMillis])
  }
  await client.query('insert into users(id,email,display_name,role) values($1,$2,$3,$4)', [agentFixtures.user.id, agentFixtures.user.email, 'User', 'user'])
  const convId = '90000000-0000-4000-8000-000000000091'
  const reqId = '90000000-0000-4000-8000-000000000092'
  await client.query('insert into agent_conversations(id,actor_id,last_message_at) values($1,$2,now())', [convId, agentFixtures.user.id])
  await client.query("insert into agent_requests(id,role,started_at) values($1,'user',now())", [reqId])
  await client.query('insert into agent_request_contents(request_id,conversation_id,user_message,actor_id) values($1,$2,$3,$4)', [reqId, convId, 'Legacy tin', agentFixtures.user.id])
  await assert.rejects(requireCurrentMigrations(client as unknown as import('pg').PoolClient), /0039_agent_chat_mode/)
  const db = drizzle(client)
  await migrate(db, { migrationsFolder })
  await requireCurrentMigrations(client as unknown as import('pg').PoolClient)
  const legacy = await client.query('select chat_mode from agent_request_contents where request_id=$1', [reqId])
  assert.deepEqual(legacy.rows, [{ chat_mode: null }])
  await assert.rejects(client.query("update agent_request_contents set chat_mode='invalid' where request_id=$1", [reqId]))
  await client.query("update agent_request_contents set chat_mode='chat' where request_id=$1", [reqId])
  assert.deepEqual((await client.query('select chat_mode from agent_request_contents where request_id=$1', [reqId])).rows, [{ chat_mode: 'chat' }])
  assert.deepEqual((await client.query('select context_mode from agent_request_contents where request_id=$1', [reqId])).rows, [{ context_mode: null }])
  await assert.rejects(client.query("update agent_request_contents set context_mode='invalid' where request_id=$1", [reqId]))
})

test('pendingDrafts paginates, compat endpoint filters out non-draft jobs, and GET routes work when Agent model is disabled', async t => {
  const { seedIfEmpty } = await import('../../src/infrastructure/database/seed.ts')
  const { createApp } = await import('../../src/app.ts')
  const { createActionTools } = await import('../../src/modules/chat/agent-actions.service.ts')
  const projects = await import('../../src/modules/projects/projects.repository.ts')
  const contributions = await import('../../src/modules/contributions/contributions.repository.ts')
  const audit = await import('../../src/infrastructure/audit/audit.repository.ts')
  const { fixtureEmbedder, fixtureGuard } = await import('../helpers/chat-fixture.ts')
  const { DEMO_IDS, DEMO_USERS } = await import('@gomnang/domain/demo-data.ts')
  const { hashSync } = await import('bcryptjs')
  const { listActivity } = await import('../../src/modules/admin/admin.agent-activity.repository.ts')
  const { db, close } = await openDb(null)
  await seedIfEmpty(db)
  const actor = DEMO_USERS.find(user => user.id === DEMO_IDS.users.mai)!
  const password = 'agent-disabled-test-password'
  await db.update(users).set({ passwordHash: hashSync(password, 4) }).where(eq(users.id, actor.id))
  let clock = new Date()
  const tools = createActionTools({ db, projects, contributions, audit, now: () => clock })
  // Một lượt chờ trả lời và một lượt lỗi: vẫn đọc được trong lịch sử & Admin, không nằm trong danh sách nháp chờ.
  const waiting = await ask(db, actor, 'Tôi muốn góp', 'Dự án nào?', clock, { kind: 'clarification' })
  const failed = await beginAgentRequest(db, { actor, rawMessage: 'Lượt lỗi', group: true, mode: 'chat', chat: { message: 'Lượt lỗi' } }, new Date(+clock + 500))
  await finishAgentRequest(db, failed, 'failed', null, [], new Date(+clock + 500))
  // Một nháp có liên kết việc và một nháp legacy không liên kết việc.
  const linkedJob = await beginAgentRequest(db, { actor, rawMessage: 'Góp 2 phần cơm', group: true, mode: 'chat', chat: { message: 'Góp 2 phần cơm' } }, new Date(+clock + 1000))
  const d1 = (await tools.prepareContribution!({ projectId: DEMO_IDS.projects.hoaMai, needItemId: DEMO_IDS.needs.com, quantity: 2 },
    { message: 'Góp 2 phần cơm', history: [], interactionId: linkedJob.interactionId }, actor)).draft!
  await finishAgentRequest(db, linkedJob, 'completed', 'Kiểm tra nháp.', [], new Date(+clock + 1000),
    { kind: 'action_draft', runId: linkedJob.requestId, message: 'Kiểm tra nháp.', steps: [], sources: [], draft: d1, interactionId: linkedJob.interactionId, interactionStatus: 'awaiting_confirmation' })
  clock = new Date(+clock + 2000)
  const d2 = (await tools.prepareContribution!({ projectId: DEMO_IDS.projects.hoaMai, needItemId: DEMO_IDS.needs.com, quantity: 3 },
    { message: 'Góp 3 phần cơm', history: [] }, actor)).draft!

  const app = createApp({
    db, secret: new TextEncoder().encode('agent-disabled-test-secret-longer-than-32'), today: () => '2026-12-09', devLoginEnabled: false,
    chatGuard: fixtureGuard, chatModel: { name: 'disabled', client: null }, chatEmbedder: fixtureEmbedder,
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>(resolve => server.once('listening', resolve))
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await close() })
  const base = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const { token } = await (await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: actor.email, password }) })).json() as { token: string }
  const get = (path: string) => fetch(base + path, { headers: { authorization: 'Bearer ' + token } })
  assert.equal(await (await fetch(base + '/api/agent/model')).json(), null)

  const page1 = await (await get('/api/agent/drafts/pending?limit=1')).json() as { items: { id: string }[]; nextCursor: string | null }
  assert.deepEqual(page1.items.map(item => item.id), [d2.id])
  assert.ok(page1.nextCursor)
  const page2 = await (await get('/api/agent/drafts/pending?limit=1&cursor=' + encodeURIComponent(page1.nextCursor!))).json() as { items: { id: string }[]; nextCursor: string | null }
  assert.deepEqual([page2.items.map(item => item.id), page2.nextCursor], [[d1.id], null])

  const compat = await (await get('/api/agent/interactions/pending')).json() as { items: { interactionId: string; draft?: { id: string } }[] }
  assert.deepEqual(compat.items.map(item => [item.interactionId, item.draft?.id]), [[linkedJob.interactionId, d1.id]])

  const history = await (await get('/api/agent/history?conversationId=' + waiting.conversationId)).json() as { items: { text: string }[]; activeClarification: { requestId: string } | null }
  assert.ok(history.items.some(item => item.text === 'Dự án nào?'))
  assert.ok(history.items.some(item => item.text === 'Lượt lỗi'))
  assert.equal(history.activeClarification?.requestId, waiting.requestId)
  const adminRows = (await listActivity(db, { limit: 10 })).items
  assert.ok(adminRows.some(row => row.id === waiting.interactionId && row.status === 'awaiting_input'))
  assert.ok(adminRows.some(row => row.id === failed.interactionId && row.status === 'failed'))
})
