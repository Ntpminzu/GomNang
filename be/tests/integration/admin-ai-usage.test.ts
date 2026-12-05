import { fixtureGuard } from '../helpers/chat-fixture.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, test } from 'node:test'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { aiRequests, chatRequests, users } from '../../src/infrastructure/database/schema.ts'
import { hashSync } from 'bcryptjs'
import { resolveAiUsageRange } from '../../src/modules/admin/admin.service.ts'
import { getAiUsage } from '../../src/modules/admin/admin.repository.ts'
import type { AiUsage } from '@gomnang/domain/ai-usage.ts'
import { fixtureEmbedder } from '../helpers/chat-fixture.ts'
import { newGuardMetrics, GUARD_VERSION } from '../../src/modules/chat/chat.guard-types.ts'

process.env.LOG_SILENT = '1'
const now = new Date('2026-10-26T05:00:00Z')
let opened: Awaited<ReturnType<typeof openDb>>
let server: ReturnType<ReturnType<typeof createApp>['listen']>
let base: string
const tokens: Record<string, string> = {}
before(async () => {
  opened = await openDb(null)
  await opened.db.insert(users).values(['admin', 'user', 'verifier'].map((role) => ({
    email: role + '@us9.test', displayName: role, role: role as 'admin' | 'user' | 'verifier',
    passwordHash: hashSync('US9-test-password1', 4),
  })))
  server = createApp({ db: opened.db, secret: new TextEncoder().encode('us9-only-secret-0123456789abcdef'),
    devLoginEnabled: false, today: () => '2026-10-26',
    chatModel: { name: 'fixture', client: null }, chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  for (const role of ['admin', 'user', 'verifier']) {
    const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: role + '@us9.test', password: 'US9-test-password1' }) })
    assert.equal(response.status, 200)
    tokens[role] = ((await response.json()) as { token: string }).token
  }
})
beforeEach(async () => { await opened.db.delete(chatRequests); await opened.db.delete(aiRequests) })
after(async () => { server?.close(); server?.closeAllConnections(); await opened?.close() })
function row(values: Partial<typeof chatRequests.$inferInsert> = {}): typeof chatRequests.$inferInsert {
  return { embeddingModel: 'fixture', promptVersion: 'p1', queryPromptVersion: 'q1', status: 'answered',
    reasonCode: 'RAG_ANSWERED', httpStatus: 200, origin: 'model', modelCalls: 1, embeddingCalls: 1,
    startedAt: new Date('2026-10-26T01:00:00Z'), finishedAt: new Date('2026-10-26T01:00:01Z'), latencyMs: 100,
    ...values }
}
const range = () => resolveAiUsageRange({ period: '7d' }, now)
test('chat stage latency counts measured stages across all rows, including old Guard timing and zero', async () => {
  const timings = { queue: 0, precheck: null, classifier: null, judge: null, embedding: null,
    sourceLookup: null, generation: null, outputValidation: null }
  const guard = newGuardMetrics()
  guard.precheck = { status: 'ok', durationMs: 4, outcome: 'pass', errorCode: null }
  await opened.db.insert(chatRequests).values([
    row({ startedAt: new Date('2026-10-20T01:00:00Z'), stageTimingsMs: { ...timings, generation: 10 } }),
    row({ stageTimingsMs: { ...timings, generation: 30 }, status: 'failed' }),
    row({ stageTimingsMs: { ...timings, generation: 50 } }),
    row({ guardVersion: GUARD_VERSION, guardMetadata: guard }),
    ...Array.from({ length: 50 }, () => row()),
    row({ startedAt: new Date('2026-10-18T12:00:00Z'), stageTimingsMs: { ...timings, generation: 900 } }),
  ])
  const usage = await getAiUsage(opened.db, range())
  assert.equal(usage.recent.length, 50)
  assert.deepEqual(usage.chatStageLatency.generation, { sampleCount: 3, p50Ms: 30, p95Ms: 48 })
  assert.deepEqual(usage.chatStageLatency.queue, { sampleCount: 3, p50Ms: 0, p95Ms: 0 })
  assert.deepEqual(usage.chatStageLatency.precheck, { sampleCount: 1, p50Ms: 4, p95Ms: 4 })
  assert.deepEqual(usage.chatStageLatency.judge, { sampleCount: 0, p50Ms: null, p95Ms: null })
})
function api(query = '', role = 'admin') {
  return fetch(base + '/api/admin/ai-usage' + query, { headers: role ? { authorization: 'Bearer ' + tokens[role] } : {} })
}
test('range presets, Vietnamese inclusive dates, leap dates and exactly 92 days', () => {
  assert.equal(range().from, '2026-10-19T05:00:00.000Z')
  assert.deepEqual(resolveAiUsageRange({}, now), range())
  assert.equal(resolveAiUsageRange({ period: '24h' }, now).from, '2026-10-25T05:00:00.000Z')
  assert.equal(resolveAiUsageRange({ period: '30d' }, now).from, '2026-09-26T05:00:00.000Z')
  const dates = resolveAiUsageRange({ from: '2026-10-25', to: '2026-10-26' }, now)
  assert.equal(dates.from, '2026-10-24T17:00:00.000Z'); assert.equal(dates.to, now.toISOString())
  assert.equal(resolveAiUsageRange({ from: '2026-10-26', to: '2026-10-26' }, new Date('2026-10-25T18:00:00Z')).from, '2026-10-25T17:00:00.000Z')
  assert.doesNotThrow(() => resolveAiUsageRange({ from: '2024-02-29', to: '2024-02-29' }, now))
  assert.doesNotThrow(() => resolveAiUsageRange({ from: '2026-01-01', to: '2026-04-02' }, now))
})
test('strict query validation includes 93 days before clipping to now', async () => {
  const bad = [{ period: '' }, { period: ['7d', '24h'] }, { period: '1d' }, { unknown: 'x' },
    { from: '2026-10-01' }, { to: '2026-10-01' }, { period: '7d', from: '2026-10-01', to: '2026-10-02' },
    { from: '2026-02-30', to: '2026-03-01' }, { from: '2025-02-29', to: '2025-03-01' },
    { from: '2026-1-01', to: '2026-01-02' }, { from: '2026-10-02', to: '2026-10-01' },
    { from: '2026-10-27', to: '2026-10-27' }, { from: '2026-01-01', to: '2026-04-03' },
    { from: '2026-10-26', to: '2027-02-01' }]
  for (const query of bad) assert.throws(() => resolveAiUsageRange(query, now), { code: 'BAD_REQUEST', status: 400 })
  for (const query of ['?period=7d&period=24h', '?from=2026-02-30&to=2026-03-01', '?extra=1', '?period=']) {
    const response = await api(query); assert.equal(response.status, 400)
    const body = await response.json() as { error: { code: string; details?: unknown } }; assert.equal(body.error.code, 'BAD_REQUEST'); assert.ok(body.error.details)
  }
})
test('known totals, null/zero tokens, status/origin counts and call counts use their own denominators', async () => {
  await opened.db.insert(chatRequests).values([
    row({ totalTokens: 30, embeddingTokens: 5, latencyMs: 100 }),
    row({ status: 'refused', reasonCode: 'NO_EVIDENCE', origin: 'rule', modelCalls: 0, latencyMs: 200 }),
    row({ status: 'failed', reasonCode: 'OLLAMA_UNAVAILABLE', httpStatus: 503, origin: null,
      modelCalls: 2, embeddingCalls: 0, totalTokens: 0, embeddingTokens: 0, latencyMs: 300 }),
  ])
  const data = await getAiUsage(opened.db, range())
  assert.deepEqual(data.totals, { requests: 3, answered: 1, refused: 1, clarification: 0, failed: 1,
    modelOrigin: 1, ruleOrigin: 1, unknownOrigin: 1, llmCalls: 3, embeddingCalls: 2 })
  assert.deepEqual(data.latency, { avgMs: 200, denominator: 3 })
  assert.deepEqual(data.tokens, { total: 30, totalDenominator: 2, avgTotalPerMeasuredRequest: 15,
    embedding: 5, embeddingDenominator: 2, avgEmbeddingPerMeasuredRequest: 2.5 })
  assert.equal(data.byReason.reduce((sum, item) => sum + item.count, 0), 3)
  assert.deepEqual(data.recent.map((item) => item.status), ['failed', 'refused', 'answered'])
})
test('empty is zero totals, unknown usage is null, and measured zero counts', async () => {
  const empty = await getAiUsage(opened.db, range())
  assert.equal(empty.totals.requests, 0); assert.equal(empty.tokens.total, 0); assert.equal(empty.tokens.embedding, 0)
  assert.equal(empty.latency.avgMs, null); assert.equal(empty.tokens.avgTotalPerMeasuredRequest, null)
  assert.deepEqual(empty.recent, []); assert.deepEqual(empty.byReason, [])
  await opened.db.insert(chatRequests).values(row())
  const unknown = await getAiUsage(opened.db, range())
  assert.equal(unknown.tokens.total, null); assert.equal(unknown.tokens.embedding, null)
  assert.equal(unknown.tokens.totalDenominator, 0); assert.equal(unknown.tokens.embeddingDenominator, 0)
  await opened.db.insert(chatRequests).values(row({ totalTokens: 0, embeddingTokens: 0 }))
  const zero = await getAiUsage(opened.db, range())
  assert.equal(zero.tokens.totalDenominator, 1); assert.equal(zero.tokens.avgTotalPerMeasuredRequest, 0)
})
test('half-open boundaries, recent 50 rows and deterministic sorting without private fields', async () => {
  const period = range()
  await opened.db.insert(chatRequests).values([
    row({ startedAt: new Date(period.from), reasonCode: 'AT_FROM' }),
    row({ startedAt: new Date(period.to), reasonCode: 'AT_TO' }),
    row({ startedAt: new Date(Date.parse(period.from) - 1), reasonCode: 'BEFORE' }),
    ...Array.from({ length: 51 }, () => row()),
  ])
  const data = await getAiUsage(opened.db, period)
  assert.equal(data.totals.requests, 52); assert.equal(data.recent.length, 50)
  assert.ok(data.byReason.some((item) => item.reasonCode === 'AT_FROM'))
  assert.ok(!data.byReason.some((item) => ['AT_TO', 'BEFORE'].includes(item.reasonCode)))
  assert.ok(data.recent.every((item, i) => !i || item.requestId < data.recent[i - 1].requestId))
  assert.deepEqual(Object.keys(data.recent[0]).sort(), ['requestId','startedAt','status','reasonCode','httpStatus','origin',
    'requestedModel','actualModel','embeddingModel','promptVersion','queryPromptVersion','modelCalls','embeddingCalls',
    'inputTokens','outputTokens','thinkingTokens','totalTokens','embeddingTokens','latencyMs','correlationId','guardVersion','guardMetadata'].sort())
})

test('guard aggregates exclude legacy nulls; failed measured stages included; Judge tokens separate', async () => {
  const secret = newGuardMetrics()
  Object.assign(secret.precheck, { status: 'ok', outcome: 'block', durationMs: 1 })
  secret.durationMs = 1
  const complete = (decision: 'ALLOW' | 'BLOCK' | 'CLARIFY') => {
    const m = newGuardMetrics()
    Object.assign(m.precheck, { status: 'ok', outcome: 'pass', durationMs: 1 })
    Object.assign(m.classifier, { status: 'ok', calls: 1, durationMs: 10 })
    Object.assign(m.judge, { status: 'ok', calls: 1, durationMs: 100, decision, inputTokens: 20, outputTokens: 5, totalTokens: 25 })
    m.durationMs = 111; m.queueMs = 0
    return m
  }
  const answered = complete('ALLOW'); answered.disagreement = true
  const failure = newGuardMetrics()
  Object.assign(failure.precheck, { status: 'ok', outcome: 'pass', durationMs: 1 })
  Object.assign(failure.classifier, { status: 'failed', calls: 1, durationMs: 30, errorCode: 'GUARD_UNAVAILABLE' })
  failure.durationMs = 31; failure.queueMs = 0
  const guarded = (m: typeof secret, values = {}) => row({ guardVersion: GUARD_VERSION, guardMetadata: m, modelCalls: 0, embeddingCalls: 0, ...values })
  await opened.db.insert(chatRequests).values([
    row({ totalTokens: 50 }),
    guarded(secret, { status: 'refused', reasonCode: 'SECRET_INPUT' }),
    guarded(complete('BLOCK'), { status: 'refused', reasonCode: 'PRIVATE_DATA_REQUEST' }),
    guarded(complete('CLARIFY'), { status: 'clarification', reasonCode: 'AMBIGUOUS_REQUEST' }),
    guarded(answered, { totalTokens: 30, modelCalls: 1, embeddingCalls: 1 }),
    guarded(failure, { status: 'failed', reasonCode: 'GUARD_UNAVAILABLE', httpStatus: 503 }),
  ])
  const data = await getAiUsage(opened.db, range())
  assert.equal(data.totals.requests, 6); assert.equal(data.totals.clarification, 1)
  assert.deepEqual(data.guard.decisions, { allow: 1, block: 1, clarify: 1 })
  assert.deepEqual(data.guard.stageFailures, { precheck: 0, classifier: 1, judge: 0 })
  assert.equal(data.guard.trackedRequests, 5); assert.equal(data.guard.legacyRequests, 1)
  assert.equal(data.guard.classifierCalls, 4); assert.equal(data.guard.judgeCalls, 3)
  assert.equal(data.guard.disagreements, 1) // disagreement is not a correctness score
  assert.deepEqual(data.guard.judgeTokens, { input: 60, output: 15, total: 75, denominator: 3 })
  assert.equal(data.tokens.total, 80); assert.equal(data.totals.llmCalls, 2)
  assert.equal(data.guard.latency.classifier.denominator, 4)
  assert.equal(data.guard.latency.classifier.meanMs, 15)
  assert.equal(data.guard.latency.classifier.p50Ms, 10)
  assert.ok(data.guard.latency.classifier.p95Ms! > 20)
  assert.equal(data.guard.latency.judge.denominator, 3)
  assert.equal(data.guard.latency.precheck.denominator, 5)
  assert.equal(data.guard.latency.queue.denominator, 4)
  assert.equal(data.guard.latency.total.denominator, 5)
})
test('gatekeeper usage counts only real assessments in range, splits outcomes, versions and eval runs', async () => {
  const at = (iso: string) => new Date(iso)
  const base = { provider: 'ollama', model: 'qwen3:4b', promptVersion: 'assessment.v2', attempts: 1, inputTokens: 700, outputTokens: 70, costUsd: 0 }
  await opened.db.insert(aiRequests).values([
    { ...base, feature: 'assessment', outcome: 'ok', latencyMs: 1000, createdAt: at('2026-10-26T01:00:00Z') },
    { ...base, feature: 'assessment', outcome: 'invalid_output', errorCode: 'AI_INVALID_OUTPUT', attempts: 2, inputTokens: 1400, outputTokens: 140, latencyMs: 3000, createdAt: at('2026-10-26T02:00:00Z') },
    { ...base, feature: 'assessment', outcome: 'error', errorCode: 'CHAT_MODEL_UNAVAILABLE', promptVersion: 'assessment.v1', inputTokens: 0, outputTokens: 0, latencyMs: 20, createdAt: at('2026-10-26T03:00:00Z') },
    { ...base, feature: 'assessment_eval', outcome: 'ok', latencyMs: 9000, createdAt: at('2026-10-26T03:30:00Z') },
    { ...base, feature: 'assessment', outcome: 'ok', latencyMs: 99999, createdAt: at('2026-10-01T00:00:00Z') },
  ])
  const { assessment: a } = await getAiUsage(opened.db, range())
  assert.deepEqual(a.totals, { requests: 3, ok: 1, invalidOutput: 1, failed: 1, modelCalls: 4, evalRuns: 1 })
  assert.equal(Math.round(a.latency.avgMs!), 1340)
  assert.ok(a.latency.p95Ms! > 2000 && a.latency.p95Ms! <= 3000)
  assert.deepEqual([a.tokens.input, a.tokens.output, Math.round(a.tokens.avgPerRequest!)], [2100, 210, 770])
  assert.deepEqual(a.byVersion.map((v) => [v.promptVersion, v.requests]), [['assessment.v1', 1], ['assessment.v2', 2]])
  assert.deepEqual(a.byOutcome.map((o) => [o.outcome, o.errorCode, o.count]),
    [['error', 'CHAT_MODEL_UNAVAILABLE', 1], ['invalid_output', 'AI_INVALID_OUTPUT', 1], ['ok', null, 1]])
  assert.deepEqual(a.recent.map((r) => r.outcome), ['error', 'invalid_output', 'ok'])
  assert.equal(a.recent[0].projectName, null)
  const empty = await getAiUsage(opened.db, resolveAiUsageRange({ from: '2026-09-01', to: '2026-09-02' }, now))
  assert.deepEqual([empty.assessment.totals.requests, empty.assessment.latency.avgMs, empty.assessment.tokens.input], [0, null, 0])
})

test('API requires admin, returns no-store and JSON numbers/null', async () => {
  assert.equal((await api('', '')).status, 401)
  for (const role of ['user', 'verifier']) assert.equal((await api('', role)).status, 403)
  await opened.db.insert(chatRequests).values(row({ startedAt: new Date(Date.now() - 1000), totalTokens: 12 }))
  const response = await api(); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store')
  const data = await response.json() as AiUsage
  assert.equal(data.totals.requests, 1); assert.equal(typeof data.tokens.total, 'number')
  assert.equal(typeof data.totals.llmCalls, 'number'); assert.equal(data.tokens.embedding, null)
})
test('database failure becomes a 500 without exposing database details', async (t) => {
  t.mock.method(opened.db, 'transaction', async () => { throw new Error('private database detail') })
  const response = await api()
  assert.equal(response.status, 500)
  assert.ok(!(await response.text()).includes('private database detail'))
})
