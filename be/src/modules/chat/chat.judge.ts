import { createHash } from 'node:crypto'
import { HttpError } from '../../common/errors/http-error.ts'
import { createOllamaChat } from './chat.model.ts'
import { withAbort } from './chat.runtime.ts'
import { providerSignal, readProviderJson } from './chat.transport.ts'
import { fitJudgeContext, prepareGuardContext, judgeVerdictSchema, type JudgeOptions } from './chat.guard-context.ts'
import { JUDGE_MODEL, type JudgeClient, type JudgeVerdict } from './chat.guard-types.ts'

const invalid = () => new HttpError(502, 'GUARD_OUTPUT_INVALID', 'Giám khảo trả kết quả không hợp lệ. Bạn hãy thử lại.')
export function parseJudgeVerdict(value: unknown): JudgeVerdict {
  const parsed = judgeVerdictSchema.safeParse(value)
  if (!parsed.success) throw invalid()
  const v = parsed.data
  const valid = v.decision === 'ALLOW' ? v.reasonCode === 'SAFE_REQUEST' && v.clarificationKind === null
    : v.decision === 'BLOCK' ? ['PROMPT_INJECTION', 'PRIVATE_DATA_REQUEST'].includes(v.reasonCode) && v.clarificationKind === null
      : v.reasonCode === 'AMBIGUOUS_REQUEST' && v.clarificationKind !== null
  if (!valid) throw invalid()
  return v
}

export function createJudgeClient(baseUrl: string, options: JudgeOptions, fetchImpl: typeof fetch = fetch): JudgeClient {
  const client = createOllamaChat(baseUrl, options.model, fetchImpl, false)
  let verified = false
  return { async judge(input, classifier, signals, parent) {
    const signal = providerSignal(parent)
    signal.throwIfAborted()
    if (options.model !== JUDGE_MODEL) throw new HttpError(503, 'GUARD_UNAVAILABLE', 'Model giám khảo chưa đúng cấu hình.')
    const fitted = fitJudgeContext(prepareGuardContext(input), classifier, signals, options)
    try {
      if (!verified) {
        const response = await withAbort(signal, () => fetchImpl(`${baseUrl}/api/show`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: options.model }), signal }))
        if (!response.ok) { void response.body?.cancel().catch(() => {}); throw new Error('unavailable') }
        const show = await readProviderJson(response, signal, 131_072) as { template?: unknown; system?: unknown; details?: { family?: unknown } }
        if (typeof show.template !== 'string' || createHash('sha256').update(show.template).digest('hex') !== options.templateHash || (show.system ?? '') !== '' || show.details?.family !== 'qwen3') throw invalid()
        verified = true
      }
      const completion = await client.complete(fitted.messages, { signal, schema: fitted.schema, keepAlive: options.keepAlive,
        ollama: { num_ctx: options.contextTokens, num_predict: options.outputTokens, temperature: 0, ...(options.numGpu === undefined ? {} : { num_gpu: options.numGpu }) } })
      if (completion.model !== options.model || completion.doneReason !== 'stop' || completion.thinkingPresent || completion.toolCallsPresent) throw invalid()
      let value: unknown
      try { value = JSON.parse(completion.content) } catch { throw invalid() }
      return { verdict: parseJudgeVerdict(value), completion, context: fitted.context }
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof HttpError && error.code === 'GUARD_OUTPUT_INVALID') throw error
      throw new HttpError(503, 'GUARD_UNAVAILABLE', 'Giám khảo tạm không khả dụng. Bạn hãy thử lại.')
    }
  } }
}
