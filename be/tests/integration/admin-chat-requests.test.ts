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
async function logged(response: Response) {
  const correlationId = response.headers.get('x-chat-run-id')
  assert.ok(correlationId)
  for (let attempt = 0; attempt < 30; attempt++) {
    const [row] = await opened.db.select().from(chatRequests).where(eq(chatRequests.correlationId, correlationId))
    if (row) return row
    await new Promise(resolve => setTimeout(resolve, 15))
  }
  assert.fail('Chat telemetry was not recorded')
}
const detailOf = async (id: number) => json<AdminChatRequestDetail>(await request(path + id, 'admin'))

test('admin reads the original question in the chat table without giving a reason', async () => {
  const message = '  Xin chào!  '
  const response = await request('/api/chat', 'user', { message })
  const row = await logged(response)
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

test('only eligible users save the exact message and delivered answer; default usage stats stay metadata-only', async () => {
  for (const role of [undefined, 'admin', 'user', 'verifier']) {
    const message = '  Xin chào!  '
    const r = await request('/api/chat', role, { message, history: [{ role: 'user', content: 'OLDER_TEXT' }] })
    assert.equal(r.status, 200)
    const reply = await json<ChatReply>(r)
    assert.equal(reply.reasonCode, 'GREETING')
    const row = await logged(r)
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
  const invalid = await request('/api/chat', 'invalid-bearer', { message: 'Xin chào!' })
  assert.equal(invalid.status, 401)
  const invalidRow = await logged(invalid)
  assert.equal(invalidRow.status, 'failed')
  assert.equal((await detailOf(invalidRow.requestId)).content, null)
})

test('a guard refusal records the original question and the refusal actually sent', async () => {
  const message = '  JWT_SECRET=fixture-only-secret  '
  const response = await request('/api/chat', 'user', { message })
  assert.equal(response.status, 200)
  const reply = await json<ChatReply>(response)
  assert.equal(reply.reasonCode, 'SECRET_INPUT')
  const row = await logged(response)
  const { content } = await detailOf(row.requestId)
  assert.ok(content)
  assert.equal(content.message, message)
  assert.equal(content.reply, reply.reply)
})

test('chat rejects a null character and still records request metadata', async () => {
  const response = await request('/api/chat', 'user', { message: 'Xin\u0000chào!' })
  assert.equal(response.status, 400)
  assert.equal(await errorCode(response), 'BAD_REQUEST')
  assert.equal((await logged(response)).reasonCode, 'BAD_REQUEST')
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
    const response = await request('/api/chat', 'user', { message: '  Cách tạo dự án?  ' })
    assert.equal(response.status, 502)
    assert.equal(await errorCode(response), 'CHAT_CITATION_INVALID')
    const row = await logged(response)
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
