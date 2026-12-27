import { createHash } from 'node:crypto'
import { HttpError } from '../../common/errors/http-error.ts'
import { reportedModel, tokenCount, type ChatCompletion } from './chat.model.ts'
import { withAbort } from './chat.runtime.ts'
import { providerSignal, readProviderJson } from './chat.transport.ts'
import {
  fitJudgeContext,
  prepareGuardContext,
  judgeVerdictSchema,
  type JudgeOptions,
} from './chat.guard-context.ts'
import {
  isJudgeModel,
  type JudgeClient,
  type JudgeVerdict,
} from './chat.guard-types.ts'

type JudgeUsage = {
  actualModel: string | null
  inputTokens: number | null
  outputTokens: number | null
  totalTokens: number | null
  loadDurationMs: number | null
}
/** Internal-only safe usage; no provider content, thinking, tools or raw errors. */
export class JudgeFailure extends HttpError {
  usage: JudgeUsage | null
  constructor(status: number, code: string, usage: JudgeUsage | null = null) {
    super(
      status,
      code,
      code === 'GUARD_OUTPUT_INVALID'
        ? 'Giám khảo trả kết quả không hợp lệ. Bạn hãy thử lại.'
        : 'Giám khảo tạm không khả dụng. Bạn hãy thử lại.'
    )
    this.usage = usage
  }
}
const invalid = () => new JudgeFailure(502, 'GUARD_OUTPUT_INVALID')
export function parseJudgeVerdict(value: unknown): JudgeVerdict {
  const parsed = judgeVerdictSchema.safeParse(value)
  if (!parsed.success) throw invalid()
  return parsed.data
}

export function createJudgeClient(
  baseUrl: string,
  options: JudgeOptions,
  fetchImpl: typeof fetch = fetch
): JudgeClient {
  let verified = false
  return {
    async judge(input, classifier, signals, parent) {
      const signal = providerSignal(parent)
      signal.throwIfAborted()
      if (!isJudgeModel(options.model))
        throw new JudgeFailure(503, 'GUARD_UNAVAILABLE')
      // ở đâu sẽ thực thi prepare trước
      //sau đó lấy kết quả đó +classifier +signals và options ròi   chạy hàm fit g
      const fitted = fitJudgeContext(
        prepareGuardContext(input),
        classifier,
        signals,
        options
      )
      let usage: JudgeUsage | null = null
      async function request(path: string, body: unknown, limit: number) {
        let response: Response
        try {
          response = await withAbort(signal, () =>
            fetchImpl(baseUrl + path, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
              signal,
            })
          )
        } catch {
          signal.throwIfAborted()
          throw new JudgeFailure(503, 'GUARD_UNAVAILABLE')
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => {})
          throw new JudgeFailure(503, 'GUARD_UNAVAILABLE')
        }
        try {
          return await readProviderJson(response, signal, limit)
        } catch {
          signal.throwIfAborted()
          throw invalid()
        }
      }
      try {
        if (!verified) {
          const show = (await request(
            '/api/show',
            { model: options.model },
            131_072
          )) as {
            template?: unknown
            system?: unknown
            details?: { family?: unknown }
          } | null
          if (
            !show ||
            typeof show.template !== 'string' ||
            createHash('sha256').update(show.template).digest('hex') !==
              options.templateHash ||
            (show.system ?? '') !== '' ||
            show.details?.family !== 'qwen3'
          )
            throw invalid()
          verified = true
        }
        // Strict Judge envelope validation leaves generation/assessment behavior unchanged.
        const raw = await request(
          '/api/chat',
          {
            model: options.model,
            messages: fitted.messages,
            stream: false,
            think: false,
            format: fitted.schema,
            options: {
              temperature: 0,
              num_ctx: options.contextTokens,
              num_predict: options.outputTokens,
              ...(options.numGpu === undefined ? {} : { num_gpu: options.numGpu }),
            },
            keep_alive: options.keepAlive,
          },
          65_536
        )
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid()
        const data = raw as Record<string, unknown>
        const inputTokens = tokenCount(data.prompt_eval_count),
          outputTokens = tokenCount(data.eval_count)
        usage = {
          actualModel: data.model === options.model ? options.model : null,
          inputTokens,
          outputTokens,
          totalTokens:
            inputTokens === null || outputTokens === null
              ? null
              : inputTokens + outputTokens,
          loadDurationMs:
            typeof data.load_duration === 'number' &&
            Number.isFinite(data.load_duration) &&
            data.load_duration >= 0
              ? data.load_duration / 1_000_000
              : null,
        }
        const message = data.message as Record<string, unknown> | null
        if (
          !message ||
          typeof message !== 'object' ||
          Array.isArray(message) ||
          typeof message.content !== 'string' ||
          !message.content.trim() ||
          (message.role !== undefined && message.role !== 'assistant') ||
          (message.thinking !== undefined && message.thinking !== '') ||
          (message.tool_calls !== undefined &&
            (!Array.isArray(message.tool_calls) ||
              message.tool_calls.length !== 0)) ||
          data.model !== options.model ||
          data.done_reason !== 'stop' ||
          data.done === false
        )
          throw invalid()
        let value: unknown
        try {
          value = JSON.parse(message.content)
        } catch {
          throw invalid()
        }
        const completion: ChatCompletion = {
          content: message.content.trim(),
          model: reportedModel(data.model),
          inputTokens,
          outputTokens,
          totalTokens: usage.totalTokens,
          thinkingTokens: null,
          doneReason: 'stop',
          thinkingPresent: false,
          toolCallsPresent: false,
          loadDurationMs: usage.loadDurationMs,
        }
        return {
          verdict: parseJudgeVerdict(value),
          completion,
          context: fitted.context,
        }
      } catch (error) {
        if (signal.aborted) throw signal.reason
        if (error instanceof JudgeFailure)
          throw new JudgeFailure(error.status, error.code, usage)
        throw new JudgeFailure(503, 'GUARD_UNAVAILABLE', usage)
      }
    },
  }
}
