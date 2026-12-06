import assert from 'node:assert/strict'
import test from 'node:test'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import { hashSync } from 'bcryptjs'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { adminActions, agentRequestContents, agentRequests, users } from '../../src/infrastructure/database/schema.ts'
import { beginAgentRequest, finishAgentRequest } from '../../src/modules/chat/agent-telemetry.repository.ts'
import { purgeExpiredAgentContent } from '../../src/modules/chat/chat.retention.ts'
import { getAgentRequestDetail } from '../../src/modules/admin/admin.agent-requests.repository.ts'
import { fixtureEmbedder, createFixtureGuard } from '../helpers/chat-fixture.ts'
import { agentFixtures } from '../helpers/agent-fixture.ts'
import { adminAgentRequestDetail } from '../../src/modules/chat/agent.schema.ts'

test('Admin directly reads eligible Agent messages and ordered metadata while guest keeps metadata only', async t => {
  const { db, close } = await openDb(null)
  const password = 'agent-test-password'
  await db.insert(users).values([agentFixtures.user, agentFixtures.verifier, agentFixtures.admin].map(actor => ({
    ...actor, passwordHash: hashSync(password, 4),
  })))
  const secret = new TextEncoder().encode('test-agent-telemetry-secret-longer-than-32')
  const app = createApp({
    db, secret, today: () => '2026-12-05', devLoginEnabled: true,
    chatGuard: createFixtureGuard(new Error('guard offline')), chatModel: { name: 'fixture', client: null }, chatEmbedder: fixtureEmbedder,
    agent: { name: 'fixture', timeoutMs: 1000, model: { async next() { throw new Error('unused') } } },
  })
  const server: Server = await new Promise(resolve => { const opened = app.listen(0, '127.0.0.1', () => resolve(opened)) })
  t.after(async () => { await new Promise<void>(resolve => server.close(() => resolve())); await close() })
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const requestPath = '/api/admin/ai-usage/agent/requests'
  async function get(path: string, token?: string) {
    return fetch(base + path, { headers: token ? { authorization: 'Bearer ' + token } : undefined })
  }
  async function login(email: string) {
    const response = await fetch(base + '/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
    })
    assert.equal(response.status, 200)
    return (await response.json() as { token: string }).token
  }
  const admin = await login(agentFixtures.admin.email)
  const user = await login(agentFixtures.user.email)
  const verifier = await login(agentFixtures.verifier.email)
  assert.equal((await get(requestPath)).status, 401)
  for (const token of [user, verifier]) assert.equal((await get(requestPath, token)).status, 403)

  for (const path of ['/api/agent/history', '/api/agent/interactions/pending']) {
    assert.equal((await get(path)).status, 401)
    assert.equal((await get(path, verifier)).status, 403)
    assert.equal((await get(path, admin)).status, 403)
    assert.equal((await get(path, user)).status, 200)
    assert.equal((await get(path + '?cursor=invalid', user)).status, 400)
  }
  assert.equal((await get('/api/admin/ai-usage/agent/activity', user)).status, 403)
  const created = await beginAgentRequest(db, { rawMessage: '  Hỏi nguyên văn  ', actor: agentFixtures.user })
  await finishAgentRequest(db, created, 'completed', 'Bạn hỏi rõ hơn nhé.', [
    { tool: 'findProjects', status: 'ok', durationMs: 12, errorCode: null, startedAt: new Date().toISOString() },
    { tool: 'getProjectProgress', status: 'error', durationMs: 3, errorCode: 'AGENT_TARGET_UNAVAILABLE', startedAt: new Date().toISOString() },
  ])
  const guest = await beginAgentRequest(db, { rawMessage: 'tin nhắn khách', actor: null })
  await finishAgentRequest(db, guest, 'completed', 'lời đáp khách', [])
  await assert.rejects(beginAgentRequest(db, {
    rawMessage: 'tài khoản khác', actor: agentFixtures.verifier, conversationId: created.conversationId!,
  }), { code: 'AGENT_CONVERSATION_NOT_FOUND' })

  const tracked = await fetch(base + '/api/agent/chat', { method: 'POST', headers: {
    'content-type': 'application/json', authorization: 'Bearer ' + user,
  }, body: JSON.stringify({ message: '  Guard chưa sẵn sàng  ', conversationId: created.conversationId }) })
  assert.equal(tracked.status, 503)
  const listing = await get(requestPath + '?limit=1', admin)
  assert.equal(listing.headers.get('cache-control'), 'no-store')
  const page = await listing.json() as { items: { requestId: string; outcome: string }[]; nextCursor: string }
  assert.equal(page.items[0]?.outcome, 'failed')
  assert.ok(page.nextCursor)
  assert.equal((await get(requestPath + '?cursor=' + encodeURIComponent(page.nextCursor), admin)).status, 200)
  assert.equal((await get(requestPath + '?cursor=invalid', admin)).status, 400)
  assert.equal((await get(requestPath + '/not-a-uuid', admin)).status, 400)
  const failure = adminAgentRequestDetail.parse(await (await get(requestPath + '/' + page.items[0].requestId, admin)).json())
  assert.equal(failure.userMessage, '  Guard chưa sẵn sàng  ')
  assert.equal(failure.assistantMessage, null)

  const response = await get(requestPath + '/' + created.requestId, admin)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const detail = adminAgentRequestDetail.parse(await response.json())
  assert.equal(detail.userMessage, '  Hỏi nguyên văn  ')
  assert.equal(detail.assistantMessage, 'Bạn hỏi rõ hơn nhé.')
  assert.deepEqual(detail.steps.map(step => step.tool), ['findProjects', 'getProjectProgress'])
  const guestDetail = adminAgentRequestDetail.parse(await (await get(requestPath + '/' + guest.requestId, admin)).json())
  assert.equal(guestDetail.contentState, 'unavailable')
  assert.equal(guestDetail.userMessage, null)
  assert.equal((await db.select().from(adminActions)).length, 0)

  const future = new Date(Date.now() + 90 * 86_400_000 + 10_000)
  assert.equal((await getAgentRequestDetail(db, created.requestId, future)).contentState, 'unavailable')
  assert.equal(await purgeExpiredAgentContent(db, future), 2)
  assert.equal((await db.select().from(agentRequests)).length, 3)
  assert.equal((await db.select().from(agentRequestContents).where(eq(agentRequestContents.requestId, created.requestId))).length, 0)

  const now = new Date()
  const firstMessageAt = new Date(now.getTime() - 89 * 86_400_000)
  const first = await beginAgentRequest(db, { rawMessage: 'Mở hội thoại', actor: agentFixtures.user }, firstMessageAt)
  await finishAgentRequest(db, first, 'completed', 'Đã mở.', [], firstMessageAt)
  await beginAgentRequest(db, { rawMessage: 'Tiếp tục', actor: agentFixtures.user, conversationId: first.conversationId }, now)
  const afterOriginalCutoff = new Date(now.getTime() + 2 * 86_400_000)
  assert.equal(await purgeExpiredAgentContent(db, afterOriginalCutoff), 0)
  assert.equal((await getAgentRequestDetail(db, first.requestId, afterOriginalCutoff)).userMessage, 'Mở hội thoại')
})
