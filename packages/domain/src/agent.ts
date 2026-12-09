import type { ChatRequest, ChatSource } from './types.ts'

export const AGENT_TOOLS = [
  'searchKnowledge', 'findProjects', 'getProjectProgress', 'getMyContributions',
  'prepareContribution', 'prepareHandover', 'getVerificationDossier', 'prepareReview',
] as const
export type AgentTool = typeof AGENT_TOOLS[number]
export type AgentRole = 'guest' | 'user' | 'verifier' | 'admin'
export type AgentDecision = 'approve' | 'reject'
export type AgentContext =
  | { kind: 'project'; projectId: string }
  | { kind: 'handover'; contributionId: string }
  | { kind: 'verification'; projectId: string; expectedSubmissionNo: number | null; decision?: AgentDecision }
export type AgentProjectChoice = { requestId: string; projectId: string }
export type AgentChatMode = 'chat' | 'draft_edit'
export type AgentChatRequest = ChatRequest & {
  context?: AgentContext
  selectedDraft?: { id: string; version: number }
  /** Nút chọn dự án dưới câu hỏi còn hiệu lực. Loại trừ selectedDraft và context, cần conversationId. */
  projectChoice?: AgentProjectChoice
  /** Legacy: caller cũ gửi đích rõ ràng. FE mới không gửi. */
  expectedInteractionVersion?: number
  resolvesRequestId?: string
  clientMessageId?: string
  interactionId?: string
  conversationId?: string
}
export type AgentManualTarget =
  | { kind: 'catalog' | 'dashboard' | 'verification_queue' }
  | { kind: 'project'; projectId: string }
export type AgentStep = { tool: AgentTool; status: 'ok' | 'denied' | 'error'; durationMs: number; resultCount?: number }

type AgentDraftBase = { id: string; version: number; expiresAt: string }
export type AgentActionDraft = AgentDraftBase & (
  | {
    type: 'create_contribution'
    target: { projectId: string; projectName: string; needItemId: string; needLabel: string; unit: string; needKind: 'goods' | 'labor' }
    input: { quantity: number }
  }
  | {
    type: 'report_handover'
    target: { projectId: string; contributionId: string; label: string; quantity: number; unit: string }
    input: { note?: string }
  }
  | {
    type: 'review_project'
    target: { projectId: string; projectName: string; expectedSubmissionNo: number | null }
    input: { decision: AgentDecision; reason?: string }
  }
)

export type AgentActionReceipt = { draftId: string; version: number; confirmedAt: string } & (
  | { type: 'create_contribution'; result: { contributionId: string; status: 'committed' } }
  | { type: 'report_handover'; result: { contributionId: string; status: 'delivered' } }
  | { type: 'review_project'; result: { projectId: string; status: 'published' | 'draft'; accessLost: boolean } }
)
export type AgentDraftUpdate = { version: number } & (
  | { cancel: true }
  | { changes: { quantity: number } | { note: string } | { reason: string } }
)

export type AgentChatResult = {
  interactionId?: string
  interactionChoices?: { id: string; label: string }[]
  interactionStatus?: InteractionStatus
  runId: string
  conversationId?: string
  message: string
  steps: AgentStep[]
  sources: ChatSource[]
} & (
  | { kind: 'reply' }
  | { kind: 'clarification'; choices?: { id: string; label: string }[] }
  | { kind: 'refused' | 'partial'; reasonCode: string; manualTarget?: AgentManualTarget }
  | { kind: 'action_draft'; draft: AgentActionDraft }
)

export type AdminAgentRequestSummary = {
  requestId: string
  role: AgentRole
  startedAt: string
  outcome: 'running' | 'completed' | 'failed' | 'cancelled'
  toolCount: number
}
export type AdminAgentRequestDetail = Omit<AdminAgentRequestSummary, 'toolCount'> & {
  telemetry?: { durationMs: number | null; errorCode: string | null; guardRuns: import('./ai-usage.ts').AiGuardRun[] | null }
  expiresAt?: string | null
  steps: (Omit<AgentStep, 'resultCount'> & { startedAt: string; errorCode: string | null })[]
} & (
  | { contentState: 'available'; userMessage: string; assistantMessage: string | null }
  | { contentState: 'unavailable'; userMessage: null; assistantMessage: null }
)

export const INTERACTION_STATUSES = ['running', 'awaiting_input', 'awaiting_confirmation', 'completed', 'refused', 'partial', 'failed', 'cancelled', 'expired'] as const
export type InteractionStatus = typeof INTERACTION_STATUSES[number]
export type HistoryEvent = {
  sources?: Omit<ChatSource, 'excerpt'>[]
  id: string; occurredAt: string; expiresAt?: string; role: 'user' | 'assistant' | 'system'; kind: 'message' | 'draft' | 'action'
  text: string; interactionId: string | null; draftId?: string
  resolution?: { requestId: string; message: string; choices: { id: string; label: string }[] }
}
export type AgentPage<T> = { items: T[]; nextCursor: string | null }
export type AgentActiveClarification = { requestId: string; choices: { id: string; label: string }[] }
export type AgentHistoryPage = AgentPage<HistoryEvent> & {
  activeClarification?: AgentActiveClarification | null
  conversationExpiresAt?: string
}
export type PendingInteraction = {
  interactionId: string; status: InteractionStatus; version: number; prompt: string
  choices?: { id: string; label: string }[]; draft?: AgentActionDraft
}
export type ActivityRow = {
  kind: 'interaction' | 'request'; id: string; role: AgentRole; startedAt: string; updatedAt: string
  status: InteractionStatus; requestCount: number; toolCount: number
}
export type InteractionDetail = {
  interactionId: string; status: InteractionStatus; contentState: 'available' | 'unavailable'
  expiresAt?: string | null
  events: (HistoryEvent & { requestId?: string | null })[]; requests: AdminAgentRequestDetail[]
}
