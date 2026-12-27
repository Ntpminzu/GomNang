import { HttpError } from '../../common/errors/http-error.ts'
import { providerFailure, providerSignal, readProviderJson, type ChatCallOptions } from './chat.transport.ts'
import { withAbort } from './chat.runtime.ts'
import { z } from 'zod'
import type { AgentToolDefinition } from './chat.tools.ts'

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }
export type ChatCompletion = {
  content: string
  model: string | null
  inputTokens: number | null
  outputTokens: number | null
  thinkingTokens: number | null
  totalTokens: number | null
  doneReason?: string
  thinkingPresent?: boolean
  toolCallsPresent?: boolean
  loadDurationMs?: number | null
}
export type ChatModel = { complete(messages: ChatMessage[], options?: ChatCallOptions): Promise<ChatCompletion> }
export type ConfiguredChatModel = { name: string; client: ChatModel | null }

const toolMessage = z.object({
  role: z.literal('assistant'),
  content: z.string().max(12000),
  tool_calls: z.array(z.object({ function: z.object({
    name: z.string().min(1).max(100), arguments: z.record(z.string(), z.unknown()),
  }) })).max(8).optional(),
})
type AgentAssistantMessage = z.output<typeof toolMessage>
export type AgentMessage = ChatMessage | AgentAssistantMessage | { role: 'tool'; tool_name: string; content: string }
export type OllamaAgent = {
  next(messages: AgentMessage[], tools: AgentToolDefinition[], signal?: AbortSignal, allowedReplies?:string[]): Promise<AgentAssistantMessage>
}

export function createOllamaAgent(baseUrl: string, model: string, fetchImpl: typeof fetch = fetch): OllamaAgent {
  return {
    async next(messages, tools, deadline, allowedReplies) {
      const signal = providerSignal(deadline)
      const timeout = new HttpError(504, 'AGENT_TIMEOUT', 'Trợ lý phản hồi quá lâu. Vui lòng thử lại.')
      const unavailable = new HttpError(503, 'CHAT_MODEL_UNAVAILABLE', 'Không kết nối được model Agent.')
      try {
        const response = await withAbort(signal, () => fetchImpl(`${baseUrl}/api/chat`, {
          method: 'POST', headers: { 'content-type': 'application/json' }, signal,
          body: JSON.stringify({ model, messages, ...(tools.length?{tools}:{}), ...(allowedReplies?{format:{type:'string',enum:allowedReplies}}:{}), stream: false, think: true, options: { temperature: 0, num_ctx: 12288 } }),
        }))
        if (!response.ok) throw unavailable
        const payload = await readProviderJson(response, signal) as { message?: unknown } | null
        const parsed = toolMessage.safeParse(payload?.message)
        if (!parsed.success) throw new HttpError(502, 'CHAT_OUTPUT_INVALID', 'Model Agent trả về dữ liệu không hợp lệ.')
        const { content, ...message } = parsed.data
        const visible = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
        return { ...message, content: /<\/?think>/i.test(visible) ? '' : visible }
      } catch (error) {
        throw providerFailure(error, signal, timeout, unavailable)
      }
    },
  }
}

export function tokenCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

export function reportedModel(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null
}

/** think=false cho máy yếu: model chạy CPU bỏ phần suy nghĩ dài để trả lời kịp thời gian chờ. */
export function createOllamaChat(baseUrl: string, model: string, fetchImpl: typeof fetch = fetch, think = true): ChatModel {
  return {
    async complete(messages, options) {
      const signal = providerSignal(options?.signal)
      const timeout = new HttpError(504, 'OLLAMA_TIMEOUT', 'Trợ lý phản hồi quá lâu. Vui lòng thử lại.')
      const unavailable = new HttpError(503, 'OLLAMA_UNAVAILABLE', 'Không kết nối được Ollama. Hãy kiểm tra Ollama đang chạy.')
      let response: Response
      try {
        response = await withAbort(signal, () => fetchImpl(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          // Có schema (đánh giá hồ sơ) thì ràng buộc output theo schema, tắt suy nghĩ dài và lấy mẫu temperature 0 để cùng hồ sơ cho cùng kết quả.
          body: JSON.stringify({
            model, messages, stream: false, think: think && !options?.schema, format: options?.schema ?? 'json',
            ...(options?.schema || options?.ollama ? { options: { ...(options?.schema ? { temperature: 0 } : {}), ...options?.ollama } } : {}),
            ...(options?.keepAlive === undefined ? {} : { keep_alive: options.keepAlive }),
          }),
          signal,
        }))
      } catch (error) {
        throw providerFailure(error, signal, timeout, unavailable)
      }
      if (!response.ok) throw new HttpError(502, 'OLLAMA_ERROR', 'Ollama không tạo được câu trả lời. Hãy kiểm tra model đã tải.')
      let data: unknown
      try { data = await readProviderJson(response, signal) } catch (error) {
        if (error instanceof HttpError && error.code === 'CHAT_PROVIDER_JSON_INVALID') throw new HttpError(502, 'OLLAMA_ERROR', 'Ollama trả về dữ liệu không hợp lệ.')
        throw providerFailure(error, signal, timeout, unavailable)
      }
      const content = (data as { message?: { content?: unknown } } | null)?.message?.content
      if (typeof content !== 'string' || !content.trim()) {
        throw new HttpError(502, 'OLLAMA_ERROR', 'Ollama trả về câu trả lời trống.')
      }
      const payload = data as Record<string, unknown>
      const inputTokens = tokenCount(payload.prompt_eval_count)
      const outputTokens = tokenCount(payload.eval_count)
      return {
        content: content.trim(), model: reportedModel(payload.model), inputTokens, outputTokens,
        thinkingTokens: null,
        totalTokens: inputTokens === null || outputTokens === null ? null : inputTokens + outputTokens,
        doneReason: typeof payload.done_reason === 'string' ? payload.done_reason : undefined,
        thinkingPresent: !!(payload.message as { thinking?: unknown })?.thinking,
        toolCallsPresent: Array.isArray((payload.message as { tool_calls?: unknown })?.tool_calls) && ((payload.message as { tool_calls: unknown[] }).tool_calls.length > 0),
        loadDurationMs: typeof payload.load_duration === 'number' && Number.isFinite(payload.load_duration) ? payload.load_duration / 1_000_000 : null,
      }
    },
  }
}
