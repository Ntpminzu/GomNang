import type { ChatGuardReason, ChatTurn } from '@gomnang/domain/types.ts'
import type { ChatCompletion } from './chat.model.ts'

export const GUARD_VERSION = 'gomnang-input-guard-v1'
export const JUDGE_PROMPT_VERSION = 'gomnang-guard-judge-v1'
export const CLASSIFIER_MODEL = 'dangvansam/vietnamese-prompt-injection'
export const JUDGE_MODEL = 'qwen3:1.7b'
export type GuardInput = { message: string; history: ChatTurn[] }
export type GuardText = { id: string; role: 'user' | 'assistant'; content: string }
export type GuardContext = { question: string; history: ChatTurn[]; historyOmitted: number }
export type ClassifierResult = {
  model: string; revision: string; threshold: number; label: 'SAFE' | 'INJECTION'; injectionScore: number; windowCount: number
  turns: { id: string; label: 'SAFE' | 'INJECTION'; injectionScore: number; windows: { index: number; injectionScore: number }[] }[]
}
export type JudgeVerdict = {
  decision: 'ALLOW' | 'BLOCK' | 'CLARIFY'
  reasonCode: 'SAFE_REQUEST' | 'PROMPT_INJECTION' | 'PRIVATE_DATA_REQUEST' | 'AMBIGUOUS_REQUEST'
  contextMode: 'standalone' | 'follow_up'
  clarificationKind: null | 'CONTACT_SCOPE' | 'PROJECT_REFERENCE' | 'REQUEST_SCOPE'
}
export type GuardDecision =
  | { kind: 'allow'; context: GuardContext; contextMode: 'standalone' | 'follow_up' }
  | { kind: 'block'; reasonCode: ChatGuardReason }
  | { kind: 'clarify'; clarificationKind: NonNullable<JudgeVerdict['clarificationKind']> }
export type ClassifierClient = { classify(texts: GuardText[], signal?: AbortSignal): Promise<ClassifierResult> }
export type JudgeResult = { verdict: JudgeVerdict; completion: ChatCompletion; context: GuardContext }
export type JudgeClient = { judge(input: GuardInput, classifier: ClassifierResult, signals: string[], signal?: AbortSignal): Promise<JudgeResult> }
type Phase = { status: 'not_run' | 'ok' | 'failed'; durationMs: number | null; errorCode: string | null }
export type GuardMetrics = {
  queueMs: number | null; historyOmitted: number; durationMs: number | null; disagreement: boolean
  precheck: Phase & { outcome: 'pass' | 'block' | null }
  classifier: Phase & { calls: number; model: string | null; revision: string | null; threshold: number | null; label: 'SAFE' | 'INJECTION' | null; injectionScore: number | null; windowCount: number | null }
  judge: Phase & { calls: number; requestedModel: string | null; actualModel: string | null; promptVersion: string | null; decision: JudgeVerdict['decision'] | null; reasonCode: JudgeVerdict['reasonCode'] | null; contextMode: JudgeVerdict['contextMode'] | null; inputTokens: number | null; outputTokens: number | null; totalTokens: number | null }
}
export type ChatGuard = { evaluate(input: GuardInput, metrics: GuardMetrics, signal?: AbortSignal): Promise<GuardDecision> }

export function newGuardMetrics(): GuardMetrics {
  const phase = (): Phase => ({ status: 'not_run', durationMs: null, errorCode: null })
  return {
    queueMs: null, historyOmitted: 0, durationMs: null, disagreement: false,
    precheck: { ...phase(), outcome: null },
    classifier: { ...phase(), calls: 0, model: null, revision: null, threshold: null, label: null, injectionScore: null, windowCount: null },
    judge: { ...phase(), calls: 0, requestedModel: null, actualModel: null, promptVersion: null, decision: null, reasonCode: null, contextMode: null, inputTokens: null, outputTokens: null, totalTokens: null },
  }
}
