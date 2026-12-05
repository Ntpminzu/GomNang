import { isMockMode } from '../config/env.ts'
import { request } from './client.ts'
import { ApiError } from './errors.ts'
import type { ChatModelInfo, ChatReply, ChatRequest } from '@gomnang/domain/types.ts'
import type { AgentPage, HistoryEvent, PendingInteraction, AgentActionDraft, AgentActionReceipt, AgentChatRequest, AgentChatResult, AgentDraftUpdate } from '@gomnang/domain/agent.ts'

export type { ChatTurn } from '@gomnang/domain/types.ts'

export function getAgentModel(signal?: AbortSignal): Promise<ChatModelInfo | null> {
  if (isMockMode) return Promise.resolve(null)
  return request<ChatModelInfo | null>('/api/agent/model', { anonymous: true, signal }).catch(error => {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  })
}

export function askAgent(body: AgentChatRequest, signal?: AbortSignal): Promise<AgentChatResult> {
  return request<AgentChatResult>('/api/agent/chat', { method: 'POST', body, signal, timeoutMs: 310_000 })
}

export function updateAgentDraft(id: string, body: AgentDraftUpdate): Promise<AgentActionDraft | null> {
  return request<AgentActionDraft | null>(`/api/agent/drafts/${encodeURIComponent(id)}`, { method: 'PATCH', body })
}

export function confirmAgentDraft(id: string, version: number): Promise<AgentActionReceipt> {
  return request<AgentActionReceipt>(`/api/agent/drafts/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: { version } })
}

export function getChatModel(): Promise<ChatModelInfo | null> {
  if (isMockMode) return Promise.resolve(null)
  return request<ChatModelInfo>('/api/chat/model', { anonymous: true })
}

export function askChat(message: string, history: NonNullable<ChatRequest['history']>, signal?: AbortSignal): Promise<ChatReply> {
  if (isMockMode) {
    throw new ApiError(503, 'CHAT_REQUIRES_BACKEND', 'Trợ lý cần backend và Ollama đang chạy. Hãy chuyển sang chế độ HTTP.')
  }
  return request<ChatReply>('/api/chat', {
    method: 'POST',
    body: { message, history: history.slice(-8).map(({ role, content }) => ({ role, content })) } satisfies ChatRequest,
    timeoutMs: 310_000,
    signal,
  })
}

export function getAgentHistory(cursor?: string, signal?: AbortSignal) {
  return request<AgentPage<HistoryEvent>>('/api/agent/history' + (cursor ? '?before=' + encodeURIComponent(cursor) : ''), { signal })
}
export async function getPendingInteractions(signal?: AbortSignal) {
  const items: PendingInteraction[] = []
  let cursor: string | null = null
  do {
    const page: AgentPage<PendingInteraction> = await request('/api/agent/interactions/pending' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { signal })
    items.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return items
}
