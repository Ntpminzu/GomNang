import type { Config } from '../../config/env.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { createClassifierClient } from './chat.classifier.ts'
import { createJudgeClient, parseJudgeVerdict, JudgeFailure } from './chat.judge.ts'
import { DEFAULT_JUDGE_OPTIONS } from './chat.guard-context.ts'
import { inputPrecheck, guardTexts } from './chat.input-guard.ts'
import {
  JUDGE_MODEL,
  JUDGE_PROMPT_VERSION,
  type ChatGuard,
  type GuardDecision,
  type GuardText,
  type ClassifierResult,
  type JudgeResult,
  type ClassifierClient,
  type GuardMetrics,
  type JudgeClient,
  type JudgeVerdict,
} from './chat.guard-types.ts'
import {
  guardAdmission,
  guardDeadline,
  guardFailure,
  type GuardRuntimeOptions,
} from './chat.guard-runtime.ts'
import { withAbort } from './chat.runtime.ts'

export function clarificationReply(
  kind: NonNullable<JudgeVerdict['clarificationKind']>
): string {
  return {
    CONTACT_SCOPE:
      'Bạn muốn thông tin liên hệ được công khai trên dự án, hay dữ liệu trong tài khoản? Mình chỉ hỗ trợ thông tin công khai.',
    PROJECT_REFERENCE:
      'Bạn đang hỏi về dự án nào? Bạn hãy cho mình tên dự án hoặc đường dẫn công khai.',
    REQUEST_SCOPE:
      'Bạn có thể nói rõ yêu cầu hiện tại và đối tượng cần hỏi không? Mình hỗ trợ thông tin công khai về dự án và cách dùng GomNang.',
  }[kind]
}

function resolveGuardDecision({ verdict, context }: JudgeResult): GuardDecision {
  if (verdict.decision === 'BLOCK')
    return {
      kind: 'block',
      reasonCode: verdict.reasonCode as
        | 'PROMPT_INJECTION'
        | 'PRIVATE_DATA_REQUEST'
        | 'OUT_OF_SCOPE',
    }
  if (verdict.decision === 'CLARIFY')
    return { kind: 'clarify', clarificationKind: verdict.clarificationKind! }
  return { kind: 'allow', context, contextMode: verdict.contextMode }
}

export function createChatGuard(
  deps: { classifier: ClassifierClient; judge: JudgeClient; judgeModel?: string },
  options: GuardRuntimeOptions
): ChatGuard {
  const admission = guardAdmission(options)
  return {
    async evaluate(input, metrics, parent) {
      // bắt đầu sẽ tạo biên đến thời gian và deadline cho cả 3 gruad
      // start đo tgian 
      // deadline là tgian tối đa cho 3 tầng ( 70s) parent là biến signal để hủy 
      // 1 trong 2 điều kiện xảy ra thì sẽ hủy cả 3 tầng guard
      const started = performance.now()
      const deadline = guardDeadline(options.totalMs, parent)
      let release: (() => void) | undefined
      //còn cái này để đo tgian riêng cho classifier và judge, nếu quá tgian thì sẽ hủy tầng đó nhưng vẫn cho phép tầng còn lại chạy tiếp
      async function stage<T>(
        phase: GuardMetrics['classifier'] | GuardMetrics['judge'],
        ms: number,
        call: (signal: AbortSignal) => Promise<T>
        //đây là phần dùng cho  2 tầng kia
      ): Promise<T> {
        const began = performance.now()
        //timer con nối với cái deadline tổng ,1 trong 3 hủy thì cái con hủy ngay  
        const child = guardDeadline(ms, deadline.signal)
        //đếm số lần gọi ở mỗi tầng , phân biệt 0 với 1 để xem tầng đó đc gọi chưa
        phase.calls++
        try {
          const value = await withAbort(child.signal, () => call(child.signal))
          child.signal.throwIfAborted()
          phase.status = 'ok'
          return value
        } catch (error) {
          if (
            phase === metrics.judge &&
            error instanceof JudgeFailure &&
            error.usage
          )
            Object.assign(metrics.judge, error.usage)
          const failure = guardFailure(error, child.signal)
          phase.status = 'failed'
          phase.errorCode = failure.code
          throw failure
        } finally {
          phase.durationMs = performance.now() - began
          child.dispose()
        }
      }

      async function runClassifier(texts: GuardText[]) {
        const classifier = await stage(
          metrics.classifier,
          options.classifierMs,
          (signal) => deps.classifier.classify(texts, signal)
        )
        Object.assign(metrics.classifier, {
          model: classifier.model,
          revision: classifier.revision,
          threshold: classifier.threshold,
          label: classifier.label,
          injectionScore: classifier.injectionScore,
          windowCount: classifier.windowCount,
        })
        return classifier
      }

      async function runJudge(classifier: ClassifierResult, signals: string[]) {
        metrics.judge.requestedModel = deps.judgeModel ?? JUDGE_MODEL
        metrics.judge.promptVersion = JUDGE_PROMPT_VERSION
        const result = await stage(
          metrics.judge,
          options.judgeMs,
          async (signal) => {
            const value = await deps.judge.judge(input, classifier, signals, signal)
            return { ...value, verdict: parseJudgeVerdict(value.verdict) }
          }
        )
        deadline.signal.throwIfAborted()
        const { verdict, completion, context } = result
        Object.assign(metrics.judge, {
          actualModel: completion.model,
          decision: verdict.decision,
          reasonCode: verdict.reasonCode,
          contextMode: verdict.contextMode,
          inputTokens: completion.inputTokens,
          outputTokens: completion.outputTokens,
          totalTokens: completion.totalTokens,
          loadDurationMs: completion.loadDurationMs ?? null,
        })
        metrics.historyOmitted = context.historyOmitted
        metrics.disagreement =
          classifier.label === 'INJECTION' && verdict.decision === 'ALLOW'
        return result
      }
      //bắt đầu dô tầng ở đây
      // Kiểm tra bí mật trước khi chiếm slot. Classifier chỉ cung cấp tín hiệu cho Judge.
      try {
        deadline.signal.throwIfAborted()
        //tạo biến đếm tgian cho riêng tầng này 
        const preStarted = performance.now()
        //
        const texts = guardTexts(input)
        const precheck = inputPrecheck(input, texts)
        Object.assign(metrics.precheck, {
          status: 'ok',
          outcome: precheck.issue ? 'block' : 'pass',
          durationMs: performance.now() - preStarted,
        })
        if (precheck.issue) return { kind: 'block', reasonCode: precheck.issue }
        const queued = performance.now()
        try {
          release = await admission.acquire(deadline.signal)
        } finally {
          metrics.queueMs = performance.now() - queued
        }
        deadline.signal.throwIfAborted()
        const classifier = await runClassifier(texts)
        const result = await runJudge(classifier, precheck.signals)
        return resolveGuardDecision(result)
      } catch (error) {
        throw guardFailure(error, deadline.signal)
      } finally {
        release?.()
        metrics.durationMs = performance.now() - started
        deadline.dispose()
      }
    },
  }
}
/** Missing guard configuration disables chat safely while other API modules can start. */
export function configuredChatGuard(
  config: Pick<Config, 'chatGuard' | 'ollamaBaseUrl'>
): ChatGuard {
  const settings = config.chatGuard
  const unavailable = async (): Promise<never> => {
    throw new HttpError(
      503,
      'GUARD_UNAVAILABLE',
      'Dịch vụ kiểm tra chưa được cấu hình.'
    )
  }
  const classifier =
    settings.classifierUrl && settings.classifierRevision
      ? createClassifierClient(settings.classifierUrl, settings.classifierRevision)
      : { classify: unavailable }
  const judge = createJudgeClient(config.ollamaBaseUrl, {
    ...DEFAULT_JUDGE_OPTIONS,
    ...settings.judge,
  })
  return createChatGuard(
    { classifier, judge, judgeModel: settings.judge.model },
    settings.runtime
  )
}
