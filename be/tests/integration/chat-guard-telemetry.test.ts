import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newGuardMetrics } from '../../src/modules/chat/chat.guard-types.ts'
import { serializeGuardMetrics } from '../../src/modules/chat/chat.guard-metadata.ts'

test('guard telemetry allowlist drops raw content and sanitizes unsafe fields', () => {
  const metrics = newGuardMetrics()
  const dirty = { ...metrics, input: 'private-marker', judge: { ...metrics.judge, raw: 'private-marker', errorCode: 'private-marker' } }
  const saved = serializeGuardMetrics(dirty)
  assert.equal(JSON.stringify(saved).includes('private-marker'), false)
  assert.equal(saved.judge.errorCode, 'GUARD_ERROR')
  assert.equal(saved.judge.inputTokens, null)
  assert.equal(saved.judge.calls, 0)
  assert.equal(saved.classifier.status, 'not_run')
})
