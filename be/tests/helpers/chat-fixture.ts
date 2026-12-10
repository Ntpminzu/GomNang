import type { ChatEmbedder } from '../../src/modules/chat/chat.embedding.ts'
import type { ChatCompletion } from '../../src/modules/chat/chat.model.ts'
import { createChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { DEFAULT_GUARD_RUNTIME } from '../../src/modules/chat/chat.guard-runtime.ts'
import { prepareGuardContext } from '../../src/modules/chat/chat.guard-context.ts'
import { inspectChatText } from '../../src/modules/chat/chat.guard.ts'
import { isFollowUpQuestion } from '../../src/modules/chat/chat.rag.ts'
import type { JudgeVerdict } from '../../src/modules/chat/chat.guard-types.ts'

/** Test-only policy mock; legacy cases exercise wiring, not real model quality. */
export function createFixtureGuard(verdict?: JudgeVerdict | Error) {
  return createChatGuard({
    classifier: { async classify(texts) { return { model: 'dangvansam/vietnamese-prompt-injection', revision: 'a'.repeat(40), threshold: .5, label: 'SAFE', injectionScore: .1, windowCount: texts.length,
      turns: texts.map(t => ({ id: t.id, label: 'SAFE', injectionScore: .1, windows: [{ index: 0, injectionScore: .1 }] })) } } },
    judge: { async judge(input) {
      if (verdict instanceof Error) throw verdict
      const issue = inspectChatText(input.message)
      const chosen: JudgeVerdict = verdict ?? { decision: issue ? 'BLOCK' : 'ALLOW', reasonCode: issue === 'PRIVATE_DATA_REQUEST' ? issue : issue ? 'PROMPT_INJECTION' : 'SAFE_REQUEST', contextMode: isFollowUpQuestion(input.message) ? 'follow_up' : 'standalone', clarificationKind: null }
      return { verdict: chosen, context: prepareGuardContext(input), completion: fixtureCompletion('') }
    } },
  }, DEFAULT_GUARD_RUNTIME)
}
export const fixtureGuard = createFixtureGuard()

export function fixtureCompletion(reply: string, status: 'answered' | 'refused' = 'answered'): ChatCompletion {
  return { content: JSON.stringify({ status, reply }), model: 'fixture', inputTokens: null, outputTokens: null, thinkingTokens: null, totalTokens: null }
}
function vector(text: string, query: boolean) {
  const n = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
  const catalog = query
    ? /(?:cac du an (?:hien co|cong khai)|thong tin ve cac du an|liet ke (?:cac )?du an)/.test(n)
    : /^du an .+?\. trang thai: /.test(n)
  const bucket = n.includes('mua sen tim') ? 0 : n.includes('tao du an') ? 1 : /tim (theo ten|du an)|du an o dau|trang du an tai/.test(n) ? 2
    : catalog ? 3 : query ? 1023 : 1022
  const values = Array<number>(1024).fill(0); values[bucket] = 1
  return values
}
/** Synthetic orthogonal vectors test DB/contract wiring, not semantic model quality. */
export const fixtureEmbedder: ChatEmbedder = {
  model: 'test-fixture-v1', dimensions: 1024,
  async embedDocuments(texts) { return texts.map((text) => vector(text, false)) },
  async embedQuery(question) { return { embedding: vector(question, true), tokens: null } },
}
