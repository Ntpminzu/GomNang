import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { newGuardMetrics, type ClassifierResult } from '../../src/modules/chat/chat.guard-types.ts'
import { fixtureCompletion } from '../helpers/chat-fixture.ts'
import { prepareGuardContext } from '../../src/modules/chat/chat.guard-context.ts'
const options = { classifierMs: 1000, judgeMs: 1000, totalMs: 2000, queueWaitMs: 500, capacity: 1, queueCapacity: 2 }
const safe = { label: 'SAFE', model: 'dangvansam/vietnamese-prompt-injection', revision: 'a'.repeat(40), threshold: .5, injectionScore: .1, windowCount: 1, turns: [] } satisfies ClassifierResult
const tick = () => new Promise(resolve => setImmediate(resolve))
test('queue one active two waiting fourth rejected; FIFO and cancelled waiters removed', async () => {
  const starts: string[] = []; let release!: () => void
  const guard = createChatGuard({
    classifier: { async classify(texts) { starts.push(texts[0].content); if (starts.length === 1) await new Promise<void>(r => { release = r }); return safe } },
    judge: { async judge(input) { return { verdict: { decision: 'ALLOW', reasonCode: 'SAFE_REQUEST', contextMode: 'standalone', clarificationKind: null }, completion: fixtureCompletion(''), context: prepareGuardContext(input) } } },
  }, options)
  const call = (message: string, signal?: AbortSignal) => guard.evaluate({ message, history: [] }, newGuardMetrics(), signal)
  const a = call('a'); await tick()
  const abort = new AbortController(); const b = call('b', abort.signal); const bRejected = assert.rejects(b)
  const c = call('c')
  await assert.rejects(call('d'), { code: 'GUARD_BUSY', status: 429 })
  abort.abort(); await bRejected
  const d = call('d'); release()
  await Promise.all([a, c, d]); assert.deepEqual(starts, ['a', 'c', 'd'])
})
test('late provider response after abort cannot start judge; stage finalized failed', async () => {
  let release!: () => void; let judges = 0
  const guard = createChatGuard({
    classifier: { async classify() { await new Promise<void>(r => { release = r }); return safe } },
    judge: { async judge() { judges++; throw new Error('must not run') } },
  }, options)
  const abort = new AbortController(); const metrics = newGuardMetrics()
  const promise = guard.evaluate({ message: 'a', history: [] }, metrics, abort.signal)
  await tick(); abort.abort()
  await assert.rejects(promise); release(); await tick()
  assert.equal(judges, 0); assert.equal(metrics.classifier.status, 'failed'); assert.equal(metrics.judge.calls, 0)
})
test('stage timeout, queue timeout and total deadline fail closed', async () => {
  const guard = createChatGuard({ classifier: { async classify() { return new Promise(() => {}) } },
    judge: { async judge() { throw new Error('must not run') } } }, { ...options, classifierMs: 30, totalMs: 70, queueWaitMs: 10 })
  const active = guard.evaluate({ message: 'a', history: [] }, newGuardMetrics())
  const activeRejected = assert.rejects(active, { code: 'GUARD_TIMEOUT', status: 504 })
  await tick()
  await assert.rejects(guard.evaluate({ message: 'b', history: [] }, newGuardMetrics()), { code: 'GUARD_TIMEOUT', status: 504 })
  await activeRejected
})
