import assert from 'node:assert/strict'
import test from 'node:test'
import { loadConfig } from '../../src/config/env.ts'
import {
  adminAgentRequestDetail, agentActionDraft, agentActionReceipt, agentChatRequest, agentChatResult,
} from '../../src/modules/chat/agent.schema.ts'

const id = 'f9b34390-4d94-42ab-b8e5-82dcf8320db9'
const at = '2026-12-05T09:02:00Z'

test('Agent chat request validates the context, history, and session-owned fields', () => {
  const verification = { kind: 'verification', projectId: id, expectedSubmissionNo: null }
  assert.deepEqual(agentChatRequest.parse({ message: '  Rà hồ sơ  ', context: verification }), {
    message: 'Rà hồ sơ', history: [], context: verification,
  })
  for (const extra of [
    { actorId: id }, { role: 'verifier' }, { context: { ...verification, projectId: 'not-uuid' } },
    { context: { ...verification, expectedSubmissionNo: undefined } },
    { context: { ...verification, expectedSubmissionNo: 0 } },
    { context: { ...verification, expectedSubmissionNo: 1.5 } },
    { history: Array(9).fill({ role: 'user', content: 'Tin nhắn' }) },
    { history: [{ role: 'assistant', content: 'a'.repeat(3001) }] },
    { selectedDraft: { id, version: 0 } },
  ]) assert.equal(agentChatRequest.safeParse({ message: 'Rà hồ sơ', ...extra }).success, false)
  for (const message of [' ', 'a'.repeat(1001), 'a\0']) {
    assert.equal(agentChatRequest.safeParse({ message }).success, false)
  }
})

test('Agent draft discriminates action type and bounds quantities, notes and review reasons', () => {
  const base = { id, version: 1, expiresAt: at }
  const contribution = {
    ...base, type: 'create_contribution',
    target: { projectId: id, projectName: 'Gom Nắng', needItemId: id, needLabel: 'Áo', unit: 'cái', needKind: 'goods' },
    input: { quantity: 1 },
  }
  assert.equal(agentActionDraft.safeParse(contribution).success, true)
  for (const quantity of [0, 1.1, 10_000_001]) {
    assert.equal(agentActionDraft.safeParse({ ...contribution, input: { quantity } }).success, false)
  }
  const review = { ...base, type: 'review_project', target: { projectId: id, projectName: 'Gom Nắng', expectedSubmissionNo: null } }
  assert.equal(agentActionDraft.safeParse({ ...review, input: { decision: 'approve' } }).success, true)
  for (const reason of [' ', 'a'.repeat(1001)]) {
    assert.equal(agentActionDraft.safeParse({ ...review, input: { decision: 'reject', reason } }).success, false)
  }
  assert.equal(agentActionDraft.safeParse({
    ...base, type: 'report_handover',
    target: { projectId: id, contributionId: id, label: 'Áo', quantity: 1, unit: 'cái' },
    input: { note: 'a'.repeat(501) },
  }).success, false)
})

test('Agent response and receipt reject mismatched variants', () => {
  const base = { runId: id, message: 'Tìm được dự án', steps: [], sources: [] }
  assert.equal(agentChatResult.safeParse({ ...base, kind: 'reply' }).success, true)
  assert.equal(agentChatResult.safeParse({ ...base, kind: 'action_draft' }).success, false)
  assert.equal(agentChatResult.safeParse({ ...base, kind: 'partial' }).success, false)
  const receipt = { draftId: id, version: 1, confirmedAt: at, type: 'report_handover', result: { contributionId: id, status: 'delivered' } }
  assert.equal(agentActionReceipt.safeParse(receipt).success, true)
  assert.equal(agentActionReceipt.safeParse({ ...receipt, type: 'create_contribution' }).success, false)
})

test('Agent admin detail only shows available content for eligible roles', () => {
  const detail = {
    requestId: id, startedAt: at, outcome: 'failed', steps: [],
    role: 'user', contentState: 'available', userMessage: '  Hồ sơ  ', assistantMessage: null,
  }
  assert.deepEqual(adminAgentRequestDetail.parse(detail), detail)
  assert.equal(adminAgentRequestDetail.safeParse({ ...detail, role: 'guest' }).success, false)
  assert.equal(adminAgentRequestDetail.safeParse({ ...detail, contentState: 'unavailable' }).success, false)
})

test('Agent is opt-in and inherits the configured Ollama model', () => {
  const env = { JWT_SECRET: 'x'.repeat(32), OLLAMA_MODEL: 'fixture' }
  assert.deepEqual(loadConfig(env).agent, { enabled: false, model: 'fixture', timeoutMs: 120_000 })
  assert.deepEqual(loadConfig({ ...env, AGENT_ENABLED: 'true', AGENT_MODEL: 'custom', AGENT_TIMEOUT_MS: '40000' }).agent,
    { enabled: true, model: 'custom', timeoutMs: 40000 })
  assert.throws(() => loadConfig({ ...env, AGENT_TIMEOUT_MS: '0' }), /AGENT_TIMEOUT_MS/)
})

test('rejects invalid continuation keys and accepts legacy User requests',()=>{
  const key='90000000-0000-4000-8000-000000000001'
  assert.equal(agentChatRequest.safeParse({message:'Xin chào'}).success,true)
  assert.equal(agentChatRequest.safeParse({message:'Hoa Mai',interactionId:key,expectedInteractionVersion:2,clientMessageId:key}).success,true)
  assert.equal(agentChatRequest.safeParse({message:'Hoa Mai',expectedInteractionVersion:0}).success,false)
  assert.equal(agentChatRequest.safeParse({message:'Hoa Mai',interactionId:'abc'}).success,false)
})

test('project choice is explicit, session-bound and exclusive with draft edits and context', () => {
  const conversationId = '90000000-0000-4000-8000-000000000001'
  const projectChoice = { requestId: '90000000-0000-4000-8000-000000000004', projectId: '90000000-0000-4000-8000-000000000005' }
  const selectedDraft = { id, version: 1 }
  assert.equal(agentChatRequest.safeParse({ message: 'Hoa Mai', conversationId, clientMessageId: id, projectChoice }).success, true)
  assert.equal(agentChatRequest.safeParse({ message: 'Đổi thành 5 thùng', conversationId, selectedDraft }).success, true)
  for (const extra of [
    { projectChoice },
    { conversationId, projectChoice, selectedDraft },
    { conversationId, projectChoice, context: { kind: 'project', projectId: id } },
    { conversationId, projectChoice, interactionId: id },
    { conversationId, projectChoice: { requestId: 'abc', projectId: id } },
    { conversationId, projectChoice: { ...projectChoice, label: 'Hoa Mai' } },
  ]) assert.equal(agentChatRequest.safeParse({ message: 'Hoa Mai', ...extra }).success, false, JSON.stringify(extra))
})
