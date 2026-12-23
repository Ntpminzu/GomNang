import assert from 'node:assert/strict'
import type { AdminChatRequestDetail, AiUsage, ChatStage } from '@gomnang/domain/ai-usage.ts'
import type { ChatReply } from '@gomnang/domain/types.ts'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { eq, sql } from 'drizzle-orm'
import { hashSync } from 'bcryptjs'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { chatRequests, chatRequestContents, users } from '../../src/infrastructure/database/schema.ts'
import { buildChatChunks, createIndex } from '../../src/modules/chat/chat.retrieval.ts'
import { purgeExpiredChatContent } from '../../src/modules/chat/chat.retention.ts'
import { saveRequest } from '../../src/modules/chat/chat.telemetry.repository.ts'
import { fixtureEmbedder, fixtureCompletion, fixtureGuard } from '../helpers/chat-fixture.ts'

let opened: Awaited<ReturnType<typeof openDb>>
let server: ReturnType<ReturnType<typeof createApp>['listen']>
let base: string
const token: Record<string, string> = {}
const json = async <T>(response: Response) => await response.json() as T
const errorCode = async (response: Response) => (await json<{ error: { code: string } }>(response)).error.code
let invokeModel = true
const path = '/api/admin/ai-usage/chat/requests/'

before(async () => {
  opened = await openDb(null)
  const { db } = opened
  await db.insert(users).values((['user', 'verifier', 'admin'] as const).map(role => ({
    role, email: role + '@chat-tracking.test', displayName: role, passwordHash: hashSync('tracking-password-1', 4),
  })))
  await createIndex(db, fixtureEmbedder, buildChatChunks([]))
  server = createApp({ db, secret: new TextEncoder().encode('tracked-chat-fixture-secret-000000000'),
    devLoginEnabled: false, today: () => '2026-12-05', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    agent: { name: 'fixture', timeoutMs: 5000, model: { async next() { throw Error('must not run') } } },
    chatModel: { name: 'fixture', client: { async complete() {
      return fixtureCompletion(invokeModel ? 'Cần đăng nhập [1]' : 'Thiếu trích dẫn')
    } } },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  for (const role of ['user', 'verifier', 'admin']) {
    const response = await request('/api/auth/login', undefined, { email: role + '@chat-tracking.test', password: 'tracking-password-1' })
    assert.equal(response.status, 200)
    token[role] = (await json<{ token: string }>(response)).token
  }
})
after(async () => {
  server?.close()
  server?.closeAllConnections()
  await opened?.close()
})
function request(url: string, role?: string, body?: unknown) {
  const headers: Record<string, string> = {}
  if (role) headers.authorization = 'Bearer ' + (token[role] ?? role)
  if (body !== undefined) headers['content-type'] = 'application/json'
  return fetch(base + url, { headers, method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })
}
// The historical RAG dashboard must still read rows after its writer is retired.
async function legacyRow(message: string, reply: string | null, hasContent = true) {
  const now = new Date()
  const correlationId = crypto.randomUUID()
  const failed = reply === null
  await saveRequest(opened.db, {
    correlationId, status: failed ? 'failed' : 'answered', httpStatus: failed ? 502 : 200,
    reasonCode: failed ? 'CHAT_CITATION_INVALID' : 'GREETING',
    startedAt: now, finishedAt: now, latencyMs: 0, embeddingModel: 'fixture',
    promptVersion: 'fixture', queryPromptVersion: 'fixture',
    stageTimingsMs: { queue: null, precheck: 1, classifier: null, judge: null, embedding: failed ? 1 : null,
      sourceLookup: 1, generation: 1, outputValidation: 1 },
  }, hasContent ? { message, reply, expiresAt: new Date(+now + 90 * 86400000) } : undefined)
  const [row] = await opened.db.select().from(chatRequests).where(eq(chatRequests.correlationId, correlationId))
  return row
}
const detailOf = async (id: number) => json<AdminChatRequestDetail>(await request(path + id, 'admin'))

test('admin reads the original question in the chat table without giving a reason', async () => {
  const message = '  Xin chào!  '
  const row = await legacyRow(message, 'Chào bạn!')
  const listResponse = await request('/api/admin/ai-usage?chatMessages=1', 'admin')
  assert.equal(listResponse.status, 200)
  assert.equal(listResponse.headers.get('cache-control'), 'no-store')
  const data = await json<{ recent: { requestId: number; message: string | null }[] }>(listResponse)
  const recent = data.recent.find(item => item.requestId === row.requestId)
  assert.equal(recent?.message, message)
  assert.ok(!('reply' in recent!))
  assert.equal((await request('/api/admin/ai-usage?chatMessages=1', 'user')).status, 403)
  assert.equal((await request('/api/admin/ai-usage?chatMessages=1')).status, 401)
  assert.equal((await request('/api/admin/ai-usage?chatMessages=0', 'admin')).status, 400)
})

test('legacy rows with and without saved content; default usage stats stay metadata-only', async () => {
  for (const role of [undefined, 'admin', 'user', 'verifier']) {
    const message = '  Xin chào!  '
    const reply = { reply: 'Chào bạn!' }
    const row = await legacyRow(message, reply.reply, role === 'user' || role === 'verifier')
    const detail = await request(path + row.requestId, 'admin')
    assert.equal(detail.status, 200)
    assert.equal(detail.headers.get('cache-control'), 'no-store')
    const summary = await json<AdminChatRequestDetail>(detail)
    assert.equal(summary.stageTimingsMs.classifier, null)
    assert.equal(summary.stageTimingsMs.embedding, null)
    assert.ok((summary.stageTimingsMs.precheck ?? -1) >= 0)
    if (role === 'user' || role === 'verifier') {
      assert.deepEqual(summary.content, {
        message, reply: reply.reply,
        expiresAt: new Date(row.startedAt.getTime() + 90 * 86400000).toISOString(),
      })
    } else {
      assert.equal(summary.content, null)
    }
  }
  const list = await json<AiUsage>(await request('/api/admin/ai-usage', 'admin'))
  assert.ok(list.recent.length >= 4)
  assert.ok(list.recent.every((r: object) => !('message' in r) && !('reply' in r)))
  assert.ok(list.recent.every((r: { embeddingModel: string }) => r.embeddingModel))
  const invalid = await request('/api/agent/chat', 'invalid-bearer', { message: 'Xin chào!' })
  assert.equal(invalid.status, 401)
})

test('Agent rejects a null character before processing', async () => {
  const response = await request('/api/agent/chat', 'user', { message: 'Xin\u0000chào!' })
  assert.equal(response.status, 400)
  assert.equal(await errorCode(response), 'BAD_REQUEST')
})

test('failure to save content rolls back metadata from the same transaction', async () => {
  const { db } = opened
  const now = new Date()
  const correlationId = crypto.randomUUID()
  await db.execute(sql.raw("ALTER TABLE chat_request_contents ADD CONSTRAINT fixture_fail_save CHECK (message <> 'Hi!')"))
  try {
    await assert.rejects(saveRequest(db, {
      correlationId, status: 'answered', reasonCode: 'GREETING', httpStatus: 200,
      startedAt: now, finishedAt: now, latencyMs: 0, embeddingModel: 'fixture', promptVersion: 'fixture', queryPromptVersion: 'fixture',
    }, { message: 'Hi!', reply: 'Chào bạn!', expiresAt: now }))
    const rows = await db.select().from(chatRequests).where(eq(chatRequests.correlationId, correlationId))
    assert.equal(rows.length, 0)
  } finally {
    await db.execute(sql.raw('ALTER TABLE chat_request_contents DROP CONSTRAINT fixture_fail_save'))
  }
})

test('retains questions on output failures, enforces admin access and hides expired content across both APIs', async () => {
  invokeModel = false
  try {
    const row = await legacyRow('  Cách tạo dự án?  ', null)
    const id = row.requestId
    assert.equal((await request(path + id)).status, 401)
    assert.equal((await request(path + id, 'verifier')).status, 403)
    assert.equal((await request(path + id, 'user')).status, 403)
    assert.equal((await request(path + '0', 'admin')).status, 400)
    assert.equal((await request(path + '2147483647', 'admin')).status, 404)
    const { stageTimingsMs: timing, content } = await detailOf(id)
    for (const step of ['embedding', 'sourceLookup', 'generation', 'outputValidation'] satisfies ChatStage[]) assert.ok((timing[step] ?? -1) >= 0, step)
    assert.equal(content?.message, '  Cách tạo dự án?  ')
    assert.equal(content?.reply, null)
    const expiry = new Date(Date.now() - 1000)
    await opened.db.update(chatRequestContents).set({ expiresAt: expiry }).where(eq(chatRequestContents.requestId, id))
    assert.equal((await detailOf(id)).content, null)
    const usage = await json<AiUsage>(await request('/api/admin/ai-usage?chatMessages=1', 'admin'))
    assert.equal(usage.recent.find(item => item.requestId === id)?.message, null)
    assert.equal(await purgeExpiredChatContent(opened.db, new Date(expiry.getTime() - 1)), 0)
    assert.equal(await purgeExpiredChatContent(opened.db, expiry), 1)
    assert.equal(await purgeExpiredChatContent(opened.db, expiry), 0)
    assert.equal((await detailOf(id)).reasonCode, 'CHAT_CITATION_INVALID')
  } finally { invokeModel = true }
})
