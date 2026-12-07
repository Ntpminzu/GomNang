import assert from 'node:assert/strict'
import test from 'node:test'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { users } from '../../src/infrastructure/database/schema.ts'
import { beginAgentRequest, finishAgentRequest } from '../../src/modules/chat/agent-telemetry.repository.ts'
import { listUserHistory } from '../../src/modules/chat/agent-history.repository.ts'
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
  const [wait] = (await pendingInteractions(db, actor.id, { limit: 10 }, tomorrow)).items
  assert.equal(wait.interactionId, a.interactionId)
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
