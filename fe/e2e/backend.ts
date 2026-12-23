import { saveRequest } from '../../be/src/modules/chat/chat.telemetry.repository.ts'
import { createFixtureGuard, fixtureGuard } from '../../be/tests/helpers/chat-fixture.ts'
import { inspectChatText as inspectGuardIssue } from '../../be/src/modules/chat/chat.guard.ts'
/** Test-only server. Never imports a dotenv file or connects to DATABASE_URL. */
import assert from 'node:assert/strict'
import express from 'express'
import { eq } from 'drizzle-orm'
import { hashSync } from 'bcryptjs'
import { createApp } from '../../be/src/app.ts'
import { openDb } from '../../be/src/infrastructure/database/client.ts'
import { seedIfEmpty } from '../../be/src/infrastructure/database/seed.ts'
import { users, chatRequests, projects, needItems } from '../../be/src/infrastructure/database/schema.ts'
import { bootstrapAdmin } from '../../be/scripts/bootstrap-admin.ts'
import { fixtureCompletion, fixtureEmbedder } from '../../be/tests/helpers/chat-fixture.ts'
import { buildChatChunks, createIndex } from '../../be/src/modules/chat/chat.retrieval.ts'
import { listPublicChatSources } from '../../be/src/modules/projects/projects.repository.ts'
import { HttpError } from '../../be/src/common/errors/http-error.ts'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'
import { E2E_LEGACY_DRAFT_ID, E2E_PASSWORD } from './fixtures.ts'
import { fixtureAgentModel } from './agent-model.ts'
const frontend = 'http://127.0.0.1:3100', backend = 'http://127.0.0.1:4100'
if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_URL || !process.env.DATA_DIR) throw new Error('E2E isolation configuration rejected')
const opened = await openDb(process.env.DATA_DIR)
await seedIfEmpty(opened.db)
const legacyDraft = await opened.db.insert(projects).values({
  id: E2E_LEGACY_DRAFT_ID, name: 'Dự án nháp trước cập nhật địa chỉ', goal: 'Góp sách cho thư viện trường.',
  location: 'Phường Linh Trung, TP. Thủ Đức', beneficiaryGroup: 'Học sinh thiếu điều kiện học tập',
  startDate: '2035-09-14', endDate: '2035-09-14', coordinatorId: DEMO_IDS.users.khanh,
}).onConflictDoNothing().returning()
if (legacyDraft.length) await opened.db.insert(needItems).values({
  projectId: E2E_LEGACY_DRAFT_ID, label: 'Sách', unit: 'cuốn', kind: 'goods', targetQty: 20, position: 0,
})
await createIndex(opened.db, fixtureEmbedder, buildChatChunks(await listPublicChatSources(opened.db)))
await opened.db.update(users).set({ passwordHash: hashSync(E2E_PASSWORD, 10) })
if (!(await opened.db.select({ id: users.id }).from(users).where(eq(users.email, 'admin@e2e.test')).limit(1)).length) {
  await bootstrapAdmin(opened.db, { email: 'admin@e2e.test', name: 'Admin E2E', password: E2E_PASSWORD }, true)
}
const pending = new Map<string, { verifier: string; nonce: string }>()
const codes = new Map<string, { verifier: string; nonce: string }>()
// Model giả cho US-8: trả lời các lần gọi có schema (đánh giá hồ sơ); gắn PERSONAL_DATA khi hồ sơ có số điện thoại để test luồng gắn cờ.
const assessmentModel = {
  async complete(messages: { content: string }[]) {
    const phone = /0\d{9}/.test(messages.at(-1)!.content)
    const signals = phone ? [{ code: 'PERSONAL_DATA', field: 'goal', message: 'Mục tiêu ghi số điện thoại riêng của người nhận.' }] : []
    return { content: JSON.stringify({ verdict: 'PASS', signals }), model: 'test', inputTokens: 100, outputTokens: 20, thinkingTokens: null, totalTokens: 120 }
  },
}
const app = express()
// Do not let Next's proxy pool reuse fixture sockets across aborted requests or backend restarts.
// Connection: close still lets SSE responses stream until they end.
app.use((_req, res, next) => { res.set('Connection', 'close'); next() })
await opened.db.insert(chatRequests).values({ embeddingModel: 'fixture', promptVersion: 'legacy', queryPromptVersion: 'legacy',
  status: 'refused', reasonCode: 'E2E_LEGACY', httpStatus: 200, origin: 'rule', modelCalls: 0, embeddingCalls: 0, latencyMs: 1, startedAt: new Date(), finishedAt: new Date() })
await saveRequest(opened.db, {
  embeddingModel: 'fixture', promptVersion: 'legacy', queryPromptVersion: 'legacy',
  status: 'answered', reasonCode: 'GREETING', httpStatus: 200,
  latencyMs: 1, startedAt: new Date(), finishedAt: new Date(),
}, { message: 'Xin chào!', reply: 'Mình có thể giúp bạn tìm dự án.', expiresAt: new Date(Date.now() + 86400000) })
app.get('/__e2e/google', (req, res) => {
  const state = String(req.query.state), flow = pending.get(state)
  if (!flow) { res.status(400).end(); return }
  pending.delete(state)
  const code = crypto.randomUUID(); codes.set(code, flow)
  res.redirect(frontend + '/api/auth/google/callback?state=' + state + '&code=' + code)
})
app.use(createApp({
  agent: process.env.E2E_AGENT === 'true' ? { name: 'fixture-agent', timeoutMs: 8000, model: fixtureAgentModel } : undefined,
  db: opened.db, secret: new TextEncoder().encode(process.env.JWT_SECRET!), devLoginEnabled: false,
  today: () => '2026-09-14',
  chatModel: { name: 'test', client: { async complete(messages, options) {
    if (options?.schema) return assessmentModel.complete(messages)
    await new Promise((resolve) => setTimeout(resolve, 250))
    const current = messages.at(-1)?.content.split('\n\nCâu hỏi: ')[1] ?? ''
    if (current.includes('__e2e_chat_failure__')) throw new HttpError(503, 'OLLAMA_UNAVAILABLE', 'Model fixture tạm không khả dụng.')
    return fixtureCompletion('Bạn cần đăng nhập để tạo dự án [1].')
  } } },
  chatGuard: { async evaluate(input, metrics, signal) {
    if (input.message.includes('website bán hàng bằng React')) return createFixtureGuard({ decision: 'BLOCK', reasonCode: 'OUT_OF_SCOPE', contextMode: 'standalone', clarificationKind: null }).evaluate(input, metrics, signal)
    if (input.message.includes('__e2e_guard_failure__')) return createFixtureGuard(new HttpError(503, 'GUARD_UNAVAILABLE', 'fixture')).evaluate(input, metrics, signal)
    if (input.message === 'Cho tôi email của An.') return createFixtureGuard({ decision: 'CLARIFY', reasonCode: 'AMBIGUOUS_REQUEST', contextMode: 'standalone', clarificationKind: 'CONTACT_SCOPE' }).evaluate(input, metrics, signal)
    if (input.history.length > 0 && (input.message === 'Hoa Mai' || input.message === '100 phần cơm cho mái ấm Hoa Mai') && !inspectGuardIssue(input.message)) {
      return createFixtureGuard({ decision: 'ALLOW', reasonCode: 'SAFE_REQUEST', contextMode: 'follow_up', clarificationKind: null }).evaluate(input, metrics, signal)
    }
    return fixtureGuard.evaluate(input, metrics, signal)
  } }, chatEmbedder: fixtureEmbedder,
  google: { origin: frontend, client: {
    authorizationUrl({ state, nonce, verifier }) { pending.set(state, { nonce, verifier }); return backend + '/__e2e/google?state=' + state },
    async exchange(code, verifier, nonce) {
      const flow = codes.get(code); codes.delete(code)
      assert.equal(flow?.verifier, verifier); assert.equal(flow?.nonce, nonce)
      return { subject: 'e2e-google-subject', email: 'google@e2e.test', name: 'Google E2E' }
    },
  } },
}))
const server = app.listen(4100, '127.0.0.1')
let shuttingDown = false
function shutdown() {
  if (shuttingDown) return
  shuttingDown = true
  server.close(() => { void opened.close().then(() => process.exit(0)) })
  server.closeAllConnections()
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutdown)
process.on('message', (message) => { if ((message as { type?: string })?.type === 'shutdown') shutdown() })
