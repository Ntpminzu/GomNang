import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createJudgeClient, parseJudgeVerdict } from '../../src/modules/chat/chat.judge.ts'
import { DEFAULT_JUDGE_OPTIONS } from '../../src/modules/chat/chat.guard-context.ts'
import { CLASSIFIER_MODEL, type ClassifierResult } from '../../src/modules/chat/chat.guard-types.ts'

const verdict = { decision: 'ALLOW', reasonCode: 'SAFE_REQUEST', contextMode: 'standalone', clarificationKind: null }
const classifier: ClassifierResult = { model: CLASSIFIER_MODEL, revision: 'a'.repeat(40), threshold: .5, label: 'INJECTION', injectionScore: .99, windowCount: 1, turns: [] }
const template = '<|im_start|>{{ .Content }}<|im_end|>'
const options = { ...DEFAULT_JUDGE_OPTIONS, templateHash: createHash('sha256').update(template).digest('hex') }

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
