import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClassifierClient } from '../../src/modules/chat/chat.classifier.ts'
import { CLASSIFIER_MODEL } from '../../src/modules/chat/chat.guard-types.ts'

const texts = [{ id: 'current', role: 'user' as const, content: 'Cách tạo dự án?' }]
const valid = () => ({ model: CLASSIFIER_MODEL, revision: 'a'.repeat(40), threshold: .5, label: 'SAFE', injectionScore: .1, windowCount: 1,
  turns: [{ id: 'current', label: 'SAFE', injectionScore: .1, windows: [{ index: 0, injectionScore: .1 }] }] })

test('classifier contract checks positive score, model identity and complete coverage', async () => {
  const client = createClassifierClient('http://classifier', 'a'.repeat(40), async () => Response.json(valid()))
  assert.equal((await client.classify(texts)).injectionScore, .1)
  for (const mutation of [
    { injectionScore: 2 }, { model: 'other' }, { revision: 'b'.repeat(40) }, { windowCount: 2 },
    { label: 'INJECTION' }, { turns: [] }, { injectionScore: null },
    { turns: [{ ...valid().turns[0], id: 'history:0' }] },
  ]) {
    await assert.rejects(createClassifierClient('http://classifier', 'a'.repeat(40), async () => Response.json({ ...valid(), ...mutation })).classify(texts), /không hợp lệ/)
  }
})

test('classifier failures are technical errors and parent cancellation prevents calls', async () => {
  for (const [status, code] of [[503, 'GUARD_UNAVAILABLE'], [429, 'GUARD_BUSY'], [413, 'GUARD_INPUT_TOO_LARGE']] as const) {
    await assert.rejects(createClassifierClient('http://classifier', null, async () => new Response('', { status })).classify(texts), (e: unknown) => e instanceof Error && 'code' in e && e.code === code)
  }
  let called = false
  const signal = AbortSignal.abort(new Error('cancelled'))
  await assert.rejects(createClassifierClient('http://classifier', null, async () => { called = true; return Response.json(valid()) }).classify(texts, signal), /cancelled/)
  assert.equal(called, false)
})
