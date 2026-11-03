import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../../src/config/env.ts'
import { configuredChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { newGuardMetrics } from '../../src/modules/chat/chat.guard-types.ts'
const env = { JWT_SECRET: 'test-only-secret-01234567890123456789' }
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
  assert.throws(() => loadConfig({ ...env, CHAT_JUDGE_MODEL: 'qwen3:4b' }), /CHAT_JUDGE_MODEL/)
})
