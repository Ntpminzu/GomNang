import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildChatHistory, type ChatUiTurn } from '../src/libs/chat-history.ts'
const pair = (status: 'answered' | 'refused' | 'clarification', reasonCode?: ChatUiTurn['reasonCode']): ChatUiTurn[] => [
  { role: 'user', content: 'Cho tôi email của An.' },
  { role: 'assistant', content: 'Bạn muốn liên hệ công khai?', status, reasonCode, sources: [], modelName: 'fixture' },
]
test('clarification pair survives next request without evidence fields', () => {
  assert.deepEqual(buildChatHistory(pair('clarification', 'AMBIGUOUS_REQUEST')), [{ role: 'user', content: 'Cho tôi email của An.' }, { role: 'assistant', content: 'Bạn muốn liên hệ công khai?' }])
})
test('refusal allows new topic while retaining context for followup', () => {
  assert.equal(buildChatHistory(pair('refused', 'PROMPT_INJECTION')).length, 2)
})
test('secret pair resets history boundary including older safe conversations', () => {
  const input: ChatUiTurn[] = [...pair('answered'), { role: 'user', content: 'JWT_SECRET=PRIVATE_MARKER' }, { role: 'assistant', content: 'Remove it.', status: 'refused', reasonCode: 'SECRET_INPUT' }, ...pair('answered')]
  assert.deepEqual(buildChatHistory(input), buildChatHistory(pair('answered')))
  assert.ok(!JSON.stringify(buildChatHistory(input)).includes('PRIVATE_MARKER'))
})
test('failed or incomplete requests are not history; only eight complete chronological turns', () => {
  assert.deepEqual(buildChatHistory([{ role: 'user', content: 'failed' }]), [])
  const turns = Array.from({ length: 6 }, (_, i) => pair('answered').map(t => ({ ...t, content: String(i) }))).flat()
  const history = buildChatHistory(turns)
  assert.equal(history.length, 8); assert.equal(history[0].content, '2'); assert.equal(history.at(-1)?.content, '5')
})
