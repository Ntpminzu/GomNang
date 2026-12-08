export const CHAT_STAGES = ['queue', 'precheck', 'classifier', 'judge', 'embedding', 'sourceLookup', 'generation', 'outputValidation'] as const
export type ChatStage = typeof CHAT_STAGES[number]
export type ChatStageTimingsMs = Record<ChatStage, number | null>
export type ChatStageLatency = Record<ChatStage, { sampleCount: number; p50Ms: number | null; p95Ms: number | null }>

export type AdminChatRequestDetail = {
  requestId: number
  startedAt: string
  status: string
  reasonCode: string
  httpStatus: number
  latencyMs: number
  stageTimingsMs: ChatStageTimingsMs
  guardMetadata?: GuardMetadata | null
  content: { message: string; reply: string | null; expiresAt: string } | null
}

type Phase = { status: 'not_run' | 'ok' | 'failed'; durationMs: number | null; errorCode: string | null }
export type GuardMetadata = {
  queueMs: number | null; historyOmitted: number; durationMs: number | null; disagreement: boolean
  precheck: Phase & { outcome: 'pass' | 'block' | null }
  classifier: Phase & { calls: number; model: string | null; revision: string | null; threshold: number | null; label: 'SAFE' | 'INJECTION' | null; injectionScore: number | null; windowCount: number | null }
  judge: Phase & { calls: number; requestedModel: string | null; actualModel: string | null; promptVersion: string | null; decision: 'ALLOW' | 'BLOCK' | 'CLARIFY' | null; reasonCode: 'SAFE_REQUEST' | 'PROMPT_INJECTION' | 'PRIVATE_DATA_REQUEST' | 'OUT_OF_SCOPE' | 'AMBIGUOUS_REQUEST' | null; contextMode: 'standalone' | 'follow_up' | null; inputTokens: number | null; outputTokens: number | null; totalTokens: number | null; loadDurationMs: number | null }
}

export type AiUsagePeriod = { from: string; to: string; timezone: 'Asia/Ho_Chi_Minh' }
export type AiUsage = {
  guard: GuardUsage
  chatStageLatency: ChatStageLatency
  period: AiUsagePeriod
  totals: { requests: number; answered: number; refused: number; clarification: number; failed: number;
    modelOrigin: number; ruleOrigin: number; unknownOrigin: number; llmCalls: number; embeddingCalls: number }
  latency: { avgMs: number | null; denominator: number }
  tokens: { total: number | null; totalDenominator: number; avgTotalPerMeasuredRequest: number | null;
    embedding: number | null; embeddingDenominator: number; avgEmbeddingPerMeasuredRequest: number | null }
  cost: { kind: 'local-no-api-bill' }
  tools: { tracked: false }
  byReason: { status: string; reasonCode: string; httpStatus: number; count: number }[]
  recent: { correlationId: string | null; guardVersion: string | null; guardMetadata: GuardMetadata | null; requestId: number; startedAt: string; status: string; reasonCode: string; httpStatus: number; message?: string | null;
    origin: string | null; requestedModel: string | null; actualModel: string | null; embeddingModel: string;
    promptVersion: string; queryPromptVersion: string; modelCalls: number; embeddingCalls: number;
    inputTokens: number | null; outputTokens: number | null; thinkingTokens: number | null;
    totalTokens: number | null; embeddingTokens: number | null; latencyMs: number }[]
  /** SCRUM-74: lượt Agent và lần gọi tool trong cùng khoảng đo. Tỷ lệ tính ở FE với mẫu số toolCalls. */
  agent: AgentUsage
  /** Năng lực AI thứ hai (US-8): người gác cổng đánh giá hồ sơ, đọc từ bảng ai_requests. */
  assessment: AssessmentUsage
}

export type AssessmentOutcome = 'ok' | 'invalid_output' | 'error'
export type AssessmentUsage = {
  totals: { requests: number; ok: number; invalidOutput: number; failed: number; modelCalls: number; evalRuns: number }
  latency: { avgMs: number | null; p95Ms: number | null }
  tokens: { input: number; output: number; avgPerRequest: number | null }
  byVersion: { model: string; promptVersion: string; requests: number; avgMs: number | null }[]
  byOutcome: { outcome: AssessmentOutcome; errorCode: string | null; count: number }[]
  recent: { id: string; createdAt: string; outcome: AssessmentOutcome; errorCode: string | null; model: string; promptVersion: string;
    attempts: number; inputTokens: number; outputTokens: number; latencyMs: number; projectId: string | null; projectName: string | null }[]
}

export type GuardLatency = { meanMs: number | null; p50Ms: number | null; p95Ms: number | null; denominator: number }
export type GuardUsage = {
  trackedRequests: number; legacyRequests: number; classifierCalls: number; judgeCalls: number; disagreements: number
  decisions: { allow: number; block: number; clarify: number }
  stageFailures: { precheck: number; classifier: number; judge: number }
  latency: Record<'queue' | 'precheck' | 'classifier' | 'judge' | 'total', GuardLatency>
  judgeTokens: { input: number | null; output: number | null; total: number | null; denominator: number }
}

export type AgentUsage = {
  requests: number; completed: number; failed: number; cancelled: number; running: number
  toolCalls: number; toolOk: number; toolDenied: number; toolError: number
}
/** SCRUM-76/77: một lần gọi tool, chỉ metadata (không đối số, không kết quả). */
export type AdminAgentToolCall = {
  requestId: string; step: number; role: 'guest' | 'user' | 'verifier' | 'admin'; tool: string
  startedAt: string; durationMs: number; status: 'ok' | 'denied' | 'error'; errorCode: string | null; interactionId: string | null
}

export type AiGuardPhase = {
  state: 'ok' | 'failed' | 'not_run' | 'unknown' | 'not_applicable'
  label: string | null
  durationMs: number | null
  errorCode?: string | null
}
export type AiGuardRun = { purpose: 'routing' | 'execution'; classifier: AiGuardPhase; judge: AiGuardPhase }
export type AiActivityRequest = {
  id: string; startedAt: string; durationMs: number | null
  classifier: AiGuardPhase; judge: AiGuardPhase; errorCode: string | null
}
export type AiActivityRow = {
  kind: 'agent_interaction' | 'agent_request' | 'rag' | 'assessment'
  rowKey: string; interactionId: string | null; role: AdminAgentToolCall['role'] | null
  activityAt: string; title: string | null; expiresAt: string | null
  contentState: 'available' | 'expired' | 'not_stored' | 'unavailable'
  status: string; requestCount: number; toolCount: number | null; toolNames: string[]
  latestRequest: AiActivityRequest
}
export type AdminAiActivityPage = {
  period: AiUsagePeriod; asOf: string; items: AiActivityRow[]; nextCursor: string | null
  summary: { newCount: number; waitingInput: number; waitingConfirmation: number; answered: number; committed: number; failed: number } | null
  technical: { sampleCount: number; p50Ms: number | null; p95Ms: number | null; measuredTokenRequests: number; averageTokens: number | null } | null
}
