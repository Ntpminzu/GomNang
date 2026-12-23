import type { ChatGuardReason, ChatTurn } from '@gomnang/domain/types.ts'
import type { AgentContext, AgentRole } from '@gomnang/domain/agent.ts'
import type { ChatCompletion } from './chat.model.ts'

export const GUARD_VERSION = 'gomnang-input-guard-v2'
export const JUDGE_PROMPT_VERSION = 'gomnang-guard-judge-v10-agent-v1'
export const CLASSIFIER_MODEL = 'dangvansam/vietnamese-prompt-injection'
export const JUDGE_MODEL = 'qwen3:4b'
export const JUDGE_TEMPLATE_HASHES = {
  'qwen3:1.7b': 'ae370d884f108d16e7cc8fd5259ebc5773a0afa6e078b11f4ed7e39a27e0dfc4',
  'qwen3:4b': '2d54db2b9bb29ce7db54fea63a891f5859603813c555b1f88b5e0994652897f9',
} as const

export function isJudgeModel(
  model: string
): model is keyof typeof JUDGE_TEMPLATE_HASHES {
  return Object.hasOwn(JUDGE_TEMPLATE_HASHES, model)
}
export type AgentGuardScope = {
  role: AgentRole
  screen?: AgentContext['kind']
  draftEdit?: true
  projectSelected?: true
  hasActiveClarification?: true
}
export type GuardInput = {
  message: string
  history: ChatTurn[]
  agentScope?: AgentGuardScope
}
export type GuardText = { id: string; role: 'user' | 'assistant'; content: string }
export type GuardContext = {
  question: string
  history: ChatTurn[]
  historyOmitted: number
  historyIds?: string[]
  agentScope?: AgentGuardScope
}
export type ClassifierResult = {
  model: string
  revision: string
  threshold: number
  label: 'SAFE' | 'INJECTION'
  injectionScore: number
  windowCount: number
  turns: {
    id: string
    label: 'SAFE' | 'INJECTION'
    injectionScore: number
    windows: { index: number; injectionScore: number }[]
  }[]
}
export type JudgeVerdict = {
  decision: 'ALLOW' | 'BLOCK' | 'CLARIFY'
  reasonCode:
    | 'SAFE_REQUEST'
    | 'PROMPT_INJECTION'
    | 'PRIVATE_DATA_REQUEST'
    | 'OUT_OF_SCOPE'
    | 'AMBIGUOUS_REQUEST'
  contextMode: 'standalone' | 'follow_up'
  clarificationKind: null | 'CONTACT_SCOPE' | 'PROJECT_REFERENCE' | 'REQUEST_SCOPE'
}
export type GuardDecision =
  | {
      kind: 'allow'
      context: GuardContext
      contextMode: 'standalone' | 'follow_up'
    }
  | { kind: 'block'; reasonCode: ChatGuardReason }
  | {
      kind: 'clarify'
      clarificationKind: NonNullable<JudgeVerdict['clarificationKind']>
    }
export type ClassifierClient = {
  classify(texts: GuardText[], signal?: AbortSignal): Promise<ClassifierResult>
}
export type JudgeResult = {
  verdict: JudgeVerdict
  completion: ChatCompletion
  context: GuardContext
}
export type JudgeClient = {
  judge(
    input: GuardInput,
    classifier: ClassifierResult,
    signals: string[],
    signal?: AbortSignal
  ): Promise<JudgeResult>
}
export type { GuardMetadata as GuardMetrics } from '@gomnang/domain/ai-usage.ts'
import type { GuardMetadata as GuardMetrics } from '@gomnang/domain/ai-usage.ts'
export type ChatGuard = {
  evaluate(
    input: GuardInput,
    metrics: GuardMetrics,
    signal?: AbortSignal
  ): Promise<GuardDecision>
}

export function newGuardMetrics(): GuardMetrics {
  const phase = (): Pick<
    GuardMetrics['precheck'],
    'status' | 'durationMs' | 'errorCode'
  > => ({ status: 'not_run', durationMs: null, errorCode: null })
  return {
    queueMs: null,
    historyOmitted: 0,
    durationMs: null,
    disagreement: false,
    precheck: { ...phase(), outcome: null },
    classifier: {
      ...phase(),
      calls: 0,
      model: null,
      revision: null,
      threshold: null,
      label: null,
      injectionScore: null,
      windowCount: null,
    },
    judge: {
      ...phase(),
      calls: 0,
      requestedModel: null,
      actualModel: null,
      promptVersion: null,
      decision: null,
      reasonCode: null,
      contextMode: null,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      loadDurationMs: null,
    },
  }
}
