import { z } from 'zod'
import {
  INTERACTION_STATUSES, AGENT_TOOLS, type AdminAgentRequestDetail, type AgentActionDraft, type AgentActionReceipt,
  type AgentChatRequest, type AgentChatResult, type AgentDraftUpdate,
} from '@gomnang/domain/agent.ts'
import { chatMessage } from './chat.schema.ts'

const id = z.uuid()
const version = z.int().positive()
const datetime = z.iso.datetime({ offset: true })
const expectedSubmissionNo = version.nullable()
const decision = z.enum(['approve', 'reject'])
const quantity = z.int().min(1).max(10_000_000)
const note = z.string().trim().max(500)
const reason = z.string().trim().max(1000)
const label = z.string().min(1)
const project = { projectId: id, projectName: label }
const tool = z.enum(AGENT_TOOLS)
const status = z.enum(['ok', 'denied', 'error'])
const durationMs = z.number().nonnegative()

export const agentChatRequest = z
  .strictObject({
    message: chatMessage, // là phần người dùng promt 
    history: z // đây là phần lịch sử trước đó
      .array(
        z.strictObject({
          role: z.enum(['user', 'assistant']),
          content: z.string().trim().min(1).max(3000),
        })
      )
      .max(8)
      .default([]),
    context: z
      .discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('project'), projectId: id }),
        z.strictObject({ kind: z.literal('handover'), contributionId: id }),
        z.strictObject({
          kind: z.literal('verification'),
          projectId: id,
          expectedSubmissionNo,
          decision: decision.optional(),
        }),
      ])
      .optional(),
    selectedDraft: z.strictObject({ id, version }).optional(),
    projectChoice: z.strictObject({ requestId: id, projectId: id }).optional(),
    conversationId: id.optional(),
    clientMessageId: id.optional(),
    interactionId: id.optional(),
    resolvesRequestId: id.optional(),
    expectedInteractionVersion: version.optional(),
  })
  .superRefine((input, ctx) => {
    if (!input.projectChoice) return
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message })
    if (input.selectedDraft)
      issue('projectChoice', 'Không gửi lựa chọn dự án cùng bản nháp.')
    if (input.context) issue('context', 'Lựa chọn dự án đã xác định ngữ cảnh.')
    if (!input.conversationId) issue('conversationId', 'Cần phiên của câu hỏi.')
    if (input.interactionId || input.resolvesRequestId)
      issue('projectChoice', 'Không gửi kèm trường chọn việc cũ.')
  }) satisfies z.ZodType<AgentChatRequest>
/** Input đã qua route. runId là request hiện tại, dùng để gắn nháp tạo trong lượt sửa vào việc mới. */
export type AgentChatInput = z.output<typeof agentChatRequest> & { runId?: string }

const draft = { id, version, expiresAt: datetime }
export const agentActionDraft = z.discriminatedUnion('type', [
  z.strictObject({
    ...draft, type: z.literal('create_contribution'),
    target: z.strictObject({ ...project, needItemId: id, needLabel: label, unit: label, needKind: z.enum(['goods', 'labor']) }),
    input: z.strictObject({ quantity }),
  }),
  z.strictObject({
    ...draft, type: z.literal('report_handover'),
    target: z.strictObject({ projectId: id, contributionId: id, label, quantity, unit: label }),
    input: z.strictObject({ note: note.optional() }),
  }),
  z.strictObject({
    ...draft, type: z.literal('review_project'),
    target: z.strictObject({ ...project, expectedSubmissionNo }),
    input: z.strictObject({ decision, reason: reason.optional() })
      .refine(input => input.decision !== 'reject' || !!input.reason, { path: ['reason'], message: 'Cần lý do trả hồ sơ.' }),
  }),
]) satisfies z.ZodType<AgentActionDraft>

const receipt = { draftId: id, version, confirmedAt: datetime }
export const agentActionReceipt = z.discriminatedUnion('type', [
  z.strictObject({ ...receipt, type: z.literal('create_contribution'), result: z.strictObject({ contributionId: id, status: z.literal('committed') }) }),
  z.strictObject({ ...receipt, type: z.literal('report_handover'), result: z.strictObject({ contributionId: id, status: z.literal('delivered') }) }),
  z.strictObject({ ...receipt, type: z.literal('review_project'), result: z.strictObject({ projectId: id, status: z.enum(['published', 'draft']), accessLost: z.boolean() }) }),
]) satisfies z.ZodType<AgentActionReceipt>

export const agentDraftVersion = z.strictObject({ version })
export const agentDraftUpdate = z.union([
  z.strictObject({ version, cancel: z.literal(true) }),
  z.strictObject({ version, changes: z.union([z.strictObject({ quantity }), z.strictObject({ note }), z.strictObject({ reason })]) }),
]) satisfies z.ZodType<AgentDraftUpdate>

const chatResult = {
  interactionChoices: z.array(z.strictObject({ id, label })).optional(),
  interactionId: id.optional(), interactionStatus: z.enum(INTERACTION_STATUSES).optional(),
  runId: id, conversationId: id.optional(), message: label,
  steps: z.array(z.strictObject({ tool, status, durationMs, resultCount: z.int().nonnegative().optional() })),
  sources: z.array(z.strictObject({ citation: label, id: label, title: label, url: label, excerpt: z.string() })),
}
const reasonFields = {
  reasonCode: label,
  manualTarget: z.union([
    z.strictObject({ kind: z.enum(['catalog', 'dashboard', 'verification_queue']) }),
    z.strictObject({ kind: z.literal('project'), projectId: id }),
  ]).optional(),
}
export const agentChatResult = z.discriminatedUnion('kind', [
  z.strictObject({ ...chatResult, kind: z.literal('reply') }),
  z.strictObject({ ...chatResult, kind: z.literal('clarification'), choices: z.array(z.strictObject({ id, label })).optional() }),
  z.strictObject({ ...chatResult, kind: z.literal('refused'), ...reasonFields }),
  z.strictObject({ ...chatResult, kind: z.literal('partial'), ...reasonFields }),
  z.strictObject({ ...chatResult, kind: z.literal('action_draft'), draft: agentActionDraft }),
]) satisfies z.ZodType<AgentChatResult>

const guardPhase = <T extends readonly [string, ...string[]]>(labels: T) => z.strictObject({
  state: z.enum(['ok', 'failed', 'not_run', 'unknown', 'not_applicable']),
  label: z.enum(labels).nullable(),
  durationMs: z.number().nonnegative().nullable(),
  errorCode: z.string().nullable().optional(),
})
const adminDetail = {
  expiresAt: datetime.nullable().optional(),
  telemetry: z.strictObject({
    durationMs: z.number().nonnegative().nullable(),
    errorCode: z.string().nullable(),
    guardRuns: z.array(z.strictObject({
      purpose: z.enum(['routing', 'execution']),
      classifier: guardPhase(['SAFE', 'INJECTION']),
      judge: guardPhase(['ALLOW', 'BLOCK', 'CLARIFY']),
    })).max(2).nullable(),
  }).optional(),
  requestId: id, role: z.enum(['guest', 'user', 'verifier', 'admin']), startedAt: datetime,
  outcome: z.enum(['running', 'completed', 'failed', 'cancelled']),
  steps: z.array(z.strictObject({ tool, startedAt: datetime, durationMs, status, errorCode: z.string().nullable() })),
}
export const adminAgentRequestDetail = z.discriminatedUnion('contentState', [
  z.strictObject({ ...adminDetail, role: z.enum(['user', 'verifier']), contentState: z.literal('available'), userMessage: label, assistantMessage: label.nullable() }),
  z.strictObject({ ...adminDetail, contentState: z.literal('unavailable'), userMessage: z.null(), assistantMessage: z.null() }),
]) satisfies z.ZodType<AdminAgentRequestDetail>
