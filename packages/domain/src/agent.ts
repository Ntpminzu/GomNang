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
export type AgentChatRequest = ChatRequest & {
  context?: AgentContext
  selectedDraft?: { id: string; version: number }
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
  steps: (Omit<AgentStep, 'resultCount'> & { startedAt: string; errorCode: string | null })[]
} & (
  | { contentState: 'available'; userMessage: string; assistantMessage: string | null }
  | { contentState: 'unavailable'; userMessage: null; assistantMessage: null }
)
