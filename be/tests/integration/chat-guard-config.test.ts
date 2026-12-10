import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../../src/config/env.ts'
import { configuredChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { newGuardMetrics } from '../../src/modules/chat/chat.guard-types.ts'
import { serializeGuardMetrics } from '../../src/modules/chat/chat.guard-metadata.ts'
const env = { JWT_SECRET: 'test-only-secret-01234567890123456789' }
test('measured default budget contains queue and both stages inside chat request', () => {
  const runtime = loadConfig(env).chatGuard.runtime
  assert.deepEqual(runtime, { classifierMs: 35_000, judgeMs: 20_000, totalMs: 70_000, queueWaitMs: 15_000, capacity: 1, queueCapacity: 2 })
  assert.equal(runtime.totalMs, runtime.classifierMs + runtime.judgeMs + runtime.queueWaitMs)
  assert.ok(runtime.totalMs < 300_000)
})
test('guard config bounded numeric values; non-AI config survives missing guard service', async () => {
  const config = loadConfig(env)
  assert.equal(config.chatGuard.classifierRevision, null)
  const guard = configuredChatGuard(config)
  assert.equal((await guard.evaluate({ message: 'JWT_SECRET=fixture-only', history: [] }, newGuardMetrics())).kind, 'block')
  await assert.rejects(guard.evaluate({ message: 'Cách tạo dự án?', history: [] }, newGuardMetrics()), { code: 'GUARD_UNAVAILABLE' })
  for (const value of ['0', '-1', 'NaN', '1.2', '300001']) {
    assert.throws(() => loadConfig({ ...env, CHAT_GUARD_TIMEOUT_MS: value }), /CHAT_GUARD_TIMEOUT_MS/)
  }
  assert.throws(() => loadConfig({ ...env, CHAT_CLASSIFIER_REVISION: 'main' }), /CHAT_CLASSIFIER_REVISION/)
  assert.throws(() => loadConfig({ ...env, CHAT_JUDGE_MODEL: 'qwen3:0.6b' }), /CHAT_JUDGE_MODEL/)
})

test('Judge defaults to 4B and keeps a pinned 1.7B override', () => {
  const defaultJudge = loadConfig(env).chatGuard.judge
  assert.equal(defaultJudge.model, 'qwen3:4b')
  assert.equal(defaultJudge.templateHash, '2d54db2b9bb29ce7db54fea63a891f5859603813c555b1f88b5e0994652897f9')
  assert.equal(defaultJudge.outputTokens, 128)
  const override = loadConfig({ ...env, CHAT_JUDGE_MODEL: 'qwen3:1.7b' }).chatGuard.judge
  assert.equal(override.model, 'qwen3:1.7b')
  assert.equal(override.templateHash, 'ae370d884f108d16e7cc8fd5259ebc5773a0afa6e078b11f4ed7e39a27e0dfc4')
})

test('Guard telemetry preserves both selected Judge model names', () => {
  for (const model of ['qwen3:4b', 'qwen3:1.7b']) {
    const metrics = newGuardMetrics()
    metrics.judge.requestedModel = model
    metrics.judge.actualModel = model
    const { judge } = serializeGuardMetrics(metrics)
    assert.equal(judge.requestedModel, model)
    assert.equal(judge.actualModel, model)
  }
})
