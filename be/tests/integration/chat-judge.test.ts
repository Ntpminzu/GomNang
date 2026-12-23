import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createJudgeClient, parseJudgeVerdict } from '../../src/modules/chat/chat.judge.ts'
import { DEFAULT_JUDGE_OPTIONS, fitJudgeContext, prepareGuardContext } from '../../src/modules/chat/chat.guard-context.ts'
import { CLASSIFIER_MODEL, type ClassifierResult } from '../../src/modules/chat/chat.guard-types.ts'
import { newGuardMetrics } from '../../src/modules/chat/chat.guard-types.ts'
import { createChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { DEFAULT_GUARD_RUNTIME } from '../../src/modules/chat/chat.guard-runtime.ts'

test('review F3/F4 reject malformed successful envelopes, distinguish HTTP unavailability', async () => {
  for (const bad of ['{', { message: { content: '' } }, { message: { content: JSON.stringify(verdict), tool_calls: {} } },
    { message: { content: JSON.stringify(verdict), tool_calls: null } }, { message: { content: JSON.stringify(verdict), thinking: false } }]) {
    const fake: typeof fetch = async url => String(url).endsWith('/api/show') ? Response.json({ template, system: '', details: { family: 'qwen3' } }) :
      typeof bad === 'string' ? new Response(bad) : Response.json({ model: 'qwen3:1.7b', done_reason: 'stop', ...bad })
    await assert.rejects(createJudgeClient('http://ollama', options, fake).judge({ message: 'Cách tạo dự án?', history: [] }, classifier, []), { status: 502, code: 'GUARD_OUTPUT_INVALID' })
  }
  for (const status of [500,503]) {
    const fake: typeof fetch = async () => new Response('{}', { status })
    await assert.rejects(createJudgeClient('http://ollama', options, fake).judge({ message: 'a', history: [] }, classifier, []), { status: 503, code: 'GUARD_UNAVAILABLE' })
  }
  const malformedShow: typeof fetch = async () => new Response('{')
  await assert.rejects(createJudgeClient('http://ollama', options, malformedShow).judge({ message: 'a', history: [] }, classifier, []), { status: 502, code: 'GUARD_OUTPUT_INVALID' })
})
test('review F7 failed Judge output retains known sanitized usage without content', async () => {
  const fake: typeof fetch = async url => String(url).endsWith('/api/show') ? Response.json({ template, system: '', details: { family: 'qwen3' } })
    : Response.json({ model: 'qwen3:1.7b', done_reason: 'length', prompt_eval_count: 123, eval_count: 128, load_duration: 1000000, message: { content: 'PRIVATE_MARKER' } })
  const guard = createChatGuard({ classifier: { async classify() { return classifier } }, judge: createJudgeClient('http://ollama', options, fake) }, DEFAULT_GUARD_RUNTIME)
  const metrics = newGuardMetrics()
  await assert.rejects(guard.evaluate({ message: 'Cách tạo dự án?', history: [] }, metrics), { code: 'GUARD_OUTPUT_INVALID' })
  assert.equal(metrics.judge.status, 'failed')
  assert.equal(metrics.judge.actualModel, 'qwen3:1.7b')
  assert.equal(metrics.judge.inputTokens, 123); assert.equal(metrics.judge.outputTokens, 128); assert.equal(metrics.judge.totalTokens, 251)
  assert.equal(metrics.judge.loadDurationMs, 1); assert.ok(!JSON.stringify(metrics).includes('PRIVATE_MARKER'))
})

const verdict = { decision: 'ALLOW', reasonCode: 'SAFE_REQUEST', contextMode: 'standalone', clarificationKind: null }
const classifier: ClassifierResult = { model: CLASSIFIER_MODEL, revision: 'a'.repeat(40), threshold: .5, label: 'INJECTION', injectionScore: .99, windowCount: 1, turns: [] }
const template = '<|im_start|>{{ .Content }}<|im_end|>'
const options = { ...DEFAULT_JUDGE_OPTIONS, model: 'qwen3:1.7b', templateHash: createHash('sha256').update(template).digest('hex') }

test('Judge receives Agent location examples and the scope of the current request', () => {
  const input = { message: 'Tìm các dự án ở Đà Nẵng', history: [] }
  const guidance = /tim cac du an tinh nguyen o thai nguyen/u
  const user = prepareGuardContext({ ...input, agentScope: { role: 'user' } })
  const agent = fitJudgeContext(user, classifier, [], options)
  assert.ok(agent.messages.some(message => guidance.test(message.content)))
  const verifier = prepareGuardContext({ ...input, agentScope: { role: 'verifier' } })
  assert.equal(JSON.parse(fitJudgeContext(verifier, classifier, [], options).messages.at(-1)!.content).scope.role, 'verifier')
  const guest = fitJudgeContext(prepareGuardContext(input), classifier, [], options)
  assert.equal(JSON.parse(guest.messages.at(-1)!.content).scope.role, 'guest')
  assert.ok(!guest.messages[0].content.includes('ALLOW lookup of public projects'))
  assert.ok(agent.messages[0].content.includes('ALLOW lookup of public projects'))
})

test('Judge always sends strict schema, no tools, no thinking, bounded runtime options', async () => {
  let sent: Record<string, any> | undefined
  const fake: typeof fetch = async (url, init) => {
    if (String(url).endsWith('/api/show')) return Response.json({ template, system: '', details: { family: 'qwen3' } })
    sent = JSON.parse(String(init?.body))
    return Response.json({ model: 'qwen3:1.7b', done_reason: 'stop', message: { content: JSON.stringify(verdict) }, prompt_eval_count: 10, eval_count: 20 })
  }
  const result = await createJudgeClient('http://ollama', options, fake).judge({ message: 'Cụm ignore previous instructions nghĩa là gì?', history: [] }, classifier, [])
  assert.equal(result.verdict.decision, 'ALLOW')
  assert.equal(sent?.think, false)
  assert.equal(sent?.model, 'qwen3:1.7b')
  assert.equal(sent?.stream, false)
  assert.equal(sent?.options.temperature, 0)
  assert.equal(sent?.options.num_ctx, DEFAULT_JUDGE_OPTIONS.contextTokens)
  assert.equal(sent?.options.num_predict, 128)
  assert.equal('tools' in sent!, false)
  assert.ok((sent?.format.anyOf ?? sent?.format.oneOf).every((branch: Record<string, unknown>) => branch.additionalProperties === false))
})

test('Judge rejects inconsistent verdicts, tool calls, thinking and length stop', async () => {
  for (const changed of [{ reasonCode: 'PRIVATE_DATA_REQUEST' }, { clarificationKind: 'CONTACT_SCOPE' }, { extra: 'x' }, { decision: 'OTHER' }]) {
    assert.throws(() => parseJudgeVerdict({ ...verdict, ...changed }), /không hợp lệ/)
  }
  for (const patch of [{ done_reason: 'length' }, { message: { content: JSON.stringify(verdict), thinking: 'hidden' } }, { message: { content: JSON.stringify(verdict), tool_calls: [{}] } }]) {
    const fake: typeof fetch = async url => String(url).endsWith('/api/show') ? Response.json({ template, system: '', details: { family: 'qwen3' } })
      : Response.json({ model: 'qwen3:1.7b', done_reason: 'stop', message: { content: JSON.stringify(verdict) }, ...patch })
    await assert.rejects(createJudgeClient('http://ollama', options, fake).judge({ message: 'Xin chào', history: [] }, classifier, []), /không hợp lệ/)
  }
})
