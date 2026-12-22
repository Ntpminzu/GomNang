import { z } from 'zod'
import {
  CLASSIFIER_MODEL,
  isJudgeModel,
  newGuardMetrics,
  type GuardMetrics,
} from './chat.guard-types.ts'

const duration = z.number().nonnegative().nullable().catch(null)
const tokens = z.number().int().nonnegative().nullable().catch(null)
const calls = z.number().int().min(0).max(1).catch(0)
const judgeModel = z.string().refine(isJudgeModel).nullable().catch(null)
const errorCode = z
  .enum([
    'GUARD_ERROR',
    'GUARD_UNAVAILABLE',
    'GUARD_OUTPUT_INVALID',
    'GUARD_TIMEOUT',
    'GUARD_BUSY',
    'GUARD_INPUT_TOO_LARGE',
    'CHAT_CANCELLED',
    'CHAT_TIMEOUT',
  ])
  .nullable()
  .catch('GUARD_ERROR')
const phase = {
  status: z.enum(['not_run', 'ok', 'failed']).catch('failed'),
  durationMs: duration,
  errorCode,
}
const schema = z.object({
  queueMs: duration,
  historyOmitted: z.number().int().min(0).max(8).catch(0),
  durationMs: duration,
  disagreement: z.boolean().catch(false),
  precheck: z.object({
    ...phase,
    outcome: z.enum(['pass', 'block']).nullable().catch(null),
  }),
  classifier: z.object({
    ...phase,
    calls,
    model: z.literal(CLASSIFIER_MODEL).nullable().catch(null),
    revision: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .nullable()
      .catch(null),
    threshold: z.number().gt(0).lt(1).nullable().catch(null),
    label: z.enum(['SAFE', 'INJECTION']).nullable().catch(null),
    injectionScore: z.number().min(0).max(1).nullable().catch(null),
    windowCount: z.number().int().min(1).max(64).nullable().catch(null),
  }),
  judge: z.object({
    ...phase,
    calls,
    requestedModel: judgeModel,
    actualModel: judgeModel,
    promptVersion: z
      .string()
      .regex(/^gomnang-guard-judge-v\d+(?:-agent-v\d+)?$/)
      .nullable()
      .catch(null),
    decision: z.enum(['ALLOW', 'BLOCK', 'CLARIFY']).nullable().catch(null),
    reasonCode: z
      .enum([
        'SAFE_REQUEST',
        'PROMPT_INJECTION',
        'PRIVATE_DATA_REQUEST',
        'OUT_OF_SCOPE',
        'AMBIGUOUS_REQUEST',
      ])
      .nullable()
      .catch(null),
    contextMode: z.enum(['standalone', 'follow_up']).nullable().catch(null),
    inputTokens: tokens,
    outputTokens: tokens,
    totalTokens: tokens,
    loadDurationMs: duration,
  }),
})

/** Copy an explicit allowlist; never spread raw provider objects into DB/logs. */
export function serializeGuardMetrics(value: unknown): GuardMetrics {
  const parsed = schema.safeParse(value)
  return parsed.success ? parsed.data : newGuardMetrics()
}

export function summarizeGuardRun(
  purpose: 'routing' | 'execution',
  value: GuardMetrics
): import('@gomnang/domain/ai-usage.ts').AiGuardRun {
  const { classifier, judge } = serializeGuardMetrics(value)
  return {
    purpose,
    classifier: {
      state: classifier.status,
      label: classifier.label,
      durationMs: classifier.durationMs,
      errorCode: classifier.errorCode,
    },
    judge: {
      state: judge.status,
      label: judge.decision,
      durationMs: judge.durationMs,
      errorCode: judge.errorCode,
    },
  }
}
