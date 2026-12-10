import { sql } from 'drizzle-orm'
import { boolean, check, customType, date, doublePrecision, foreignKey, index, uniqueIndex, integer, bigint, jsonb, pgEnum, pgTable, text, timestamp, uuid, vector } from 'drizzle-orm/pg-core'
import type { PayoutInput } from '@gomnang/domain/types.ts'
import type { VerificationDecision, VerificationSubmissionSnapshot } from '@gomnang/domain/verification.ts'
import type { AssessmentResult } from '@gomnang/domain/assess.ts'
import type { AdminAction } from '@gomnang/domain/admin.ts'
import type { ChangeRequestSnapshot, ProjectChangeStatus, StoredProjectChange } from '@gomnang/domain/project-changes.ts'
import type { MoneyContributionStatus } from '@gomnang/domain/money-contributions.ts'
import type { AiGuardRun } from '@gomnang/domain/ai-usage.ts'
import type { GuardMetrics } from '../../modules/chat/chat.guard-types.ts'
import type { ChatStageTimingsMs } from '@gomnang/domain/ai-usage.ts'
import type { AgentChatMode, AgentChatResult, AgentContext, InteractionStatus, AdminAgentRequestDetail, AdminAgentRequestSummary, AgentActionDraft, AgentActionReceipt } from '@gomnang/domain/agent.ts'
import {
  CONTRIBUTION_STATUSES,
  EXPENSE_STATUSES,
  NEED_KINDS,
  PROJECT_STATUSES,
  VERDICTS,
  ROLES,
  type AssessmentSignal,
  type Shift,
  type SimilarProject,
} from '@gomnang/domain/types.ts'

/**
 * Lược đồ database. Sửa file này rồi chạy `npm run db:generate` để sinh migration SQL mới.
 * Không sửa tay các file đã sinh trong ./drizzle.
 */

export const projectStatus = pgEnum('project_status', PROJECT_STATUSES)
export const needKind = pgEnum('need_kind', NEED_KINDS)
export const contributionStatus = pgEnum('contribution_status', CONTRIBUTION_STATUSES)
export const verdict = pgEnum('verdict', VERDICTS)
export const expenseStatus = pgEnum('expense_status', EXPENSE_STATUSES)

export const agentDraftStatus = pgEnum('agent_draft_status', ['pending', 'cancelled', 'confirmed'])
export const agentDraftType = pgEnum('agent_draft_type', ['create_contribution', 'report_handover', 'review_project'])

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()

export const userRole = pgEnum('user_role', ROLES)
export const authMethod = pgEnum('auth_method', ['password', 'google', 'dev'])

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  bio: text('bio').notNull().default(''),
  phone: text('phone'),
  passwordHash: text('password_hash'),
  identityVerified: boolean('identity_verified').notNull().default(false),
  role: userRole('role').notNull().default('user'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('users_email_normalized_unique').on(sql`lower(${t.email})`)])

export const agentActionDrafts = pgTable('agent_action_drafts', {
  id: uuid('id').primaryKey(),
  actorId: uuid('actor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  interactionId: uuid('interaction_id').references(() => agentInteractions.id),
  type: agentDraftType('type').notNull(),
  payload: jsonb('payload').$type<AgentActionDraft>(),
  version: integer('version').notNull().default(1),
  status: agentDraftStatus('status').notNull().default('pending'),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  receipt: jsonb('confirmation_receipt').$type<AgentActionReceipt>(),
}, t => [
  index('agent_drafts_actor_status_idx').on(t.actorId, t.status, t.expiresAt),
  check('agent_draft_version_positive', sql`${t.version} > 0`),
  check('agent_draft_payload_valid', sql`(${t.status} = 'pending') = (${t.payload} IS NOT NULL)`),
  check('agent_draft_confirmation_valid', sql`(${t.status} = 'confirmed') = (${t.confirmedAt} IS NOT NULL) AND (${t.receipt} IS NULL OR ${t.status} = 'confirmed')`),
]).enableRLS()

export const agentConversations = pgTable('agent_conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  actorId: uuid('actor_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull(),
}, t => [index('agent_conversations_last_message_idx').on(t.lastMessageAt), index('agent_conversations_owner_page_idx').on(t.actorId, t.lastMessageAt, t.id)]).enableRLS()

export const agentInteractions = pgTable('agent_interactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').references(() => agentConversations.id, { onDelete: 'set null' }),
  status: text('status').$type<InteractionStatus>().notNull().default('running'),
  version: integer('version').notNull().default(1),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  latestTerminalKind: text('latest_terminal_kind').$type<'answered' | 'committed' | 'failed'>(),
  latestTerminalAt: timestamp('latest_terminal_at', { withTimezone: true }),
}, t => [index('agent_interaction_page_idx').on(t.updatedAt, t.id), index('agent_interaction_session_idx').on(t.conversationId),
  check('agent_interaction_terminal_pair', sql`(${t.latestTerminalKind} is null and ${t.latestTerminalAt} is null) or (${t.latestTerminalKind} is not null and ${t.latestTerminalKind} in ('answered','committed','failed') and ${t.latestTerminalAt} is not null)`)]).enableRLS()

export const agentRequests = pgTable('agent_requests', {
  id: uuid('id').primaryKey(),
  interactionId: uuid('interaction_id').references(() => agentInteractions.id),
  role: text('role').$type<AdminAgentRequestSummary['role']>().notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  outcome: text('outcome').$type<AdminAgentRequestSummary['outcome']>().notNull().default('running'),
  toolCount: integer('tool_count').notNull().default(0),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  durationMs: integer('duration_ms'),
  guardRuns: jsonb('guard_runs').$type<AiGuardRun[]>(),
  resultKind: text('result_kind'),
  errorCode: text('error_code'),
}, t => [index('agent_request_interaction_idx').on(t.interactionId), index('agent_requests_page_idx').on(t.startedAt.desc(), t.id.desc()),
  check('agent_request_duration_nonnegative', sql`${t.durationMs} >= 0`)]).enableRLS()

type OmitResultMessage<T> = T extends {message:string} ? Omit<T,'message'> : never

export const agentRequestContents = pgTable('agent_request_contents', {
  requestId: uuid('request_id').primaryKey().references(() => agentRequests.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id').notNull().references(() => agentConversations.id, { onDelete: 'cascade' }),
  userMessage: text('user_message').notNull(),
  assistantMessage: text('assistant_message'),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  result: jsonb('result').$type<OmitResultMessage<AgentChatResult>>(),
  context: jsonb('context').$type<AgentContext>(),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'cascade' }),
  clientMessageId: uuid('client_message_id'),
  inputHash: text('input_hash'),
  chatMode: text('chat_mode').$type<AgentChatMode>(),
  contextMode: text('context_mode').$type<'standalone' | 'follow_up'>(),
}, t => [uniqueIndex('agent_user_message_key').on(t.actorId, t.clientMessageId), index('agent_request_contents_conversation_idx').on(t.conversationId),
  check('agent_request_chat_mode_valid', sql`${t.chatMode} is null or ${t.chatMode} in ('chat','draft_edit')`),
  check('agent_request_context_mode_valid', sql`${t.contextMode} is null or ${t.contextMode} in ('standalone','follow_up')`)]).enableRLS()

export const agentHistoryEvents = pgTable('agent_history_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull().references(() => agentConversations.id, { onDelete: 'cascade' }),
  interactionId: uuid('interaction_id').notNull().references(() => agentInteractions.id),
  draftId: uuid('draft_id').notNull(),
  eventKey: text('event_key').notNull().unique(),
  text: text('text').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
}, t => [index('agent_events_session_page_idx').on(t.conversationId, t.occurredAt, t.id)]).enableRLS()

export const agentRequestSteps = pgTable('agent_request_steps', {
  requestId: uuid('request_id').primaryKey().references(() => agentRequests.id, { onDelete: 'cascade' }),
  steps: jsonb('steps').$type<AdminAgentRequestDetail['steps']>().notNull(),
}).enableRLS()

export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id),
  method: authMethod('method').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('auth_sessions_user_idx').on(t.userId)]).enableRLS()

export const oauthIdentities = pgTable('oauth_identities', {
  id: uuid('id').primaryKey().defaultRandom(),
  provider: text('provider').notNull(),
  subject: text('subject').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('oauth_identity_subject_unique').on(t.provider, t.subject),
  uniqueIndex('oauth_identity_user_unique').on(t.userId, t.provider),
]).enableRLS()

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    goal: text('goal').notNull(),
    beneficiaryGroup: text('beneficiary_group').notNull(),
    location: text('location').notNull(),
    wardCode: text('ward_code'),
    addressDetail: text('address_detail'),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    status: projectStatus('status').notNull().default('draft'),
    coordinatorId: uuid('coordinator_id')
      .notNull()
      .references(() => users.id),
    treasurerId: uuid('treasurer_id').references(() => users.id),
    payout: jsonb('payout').$type<PayoutInput>(),
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    hiddenBy: uuid('hidden_by').references(() => users.id),
    hiddenReason: text('hidden_reason'),
    rejectionReason: text('rejection_reason'),
    // Báo cáo tổng kết, ghi khi người điều phối chốt dự án (Đang thực hiện → Đã hoàn thành).
    report: text('report'),
    dispositionPlan: text('disposition_plan'),
    // Xoá mềm bản nháp (Q-03): không xoá cứng được vì sổ ghi vết chỉ ghi thêm và tham chiếu dự án.
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // BR-003 được giữ ở cả tầng database: kể cả code có lỗi cũng không ghi được dữ liệu vi phạm.
    check('projects_treasurer_not_coordinator', sql`${t.treasurerId} IS NULL OR ${t.treasurerId} <> ${t.coordinatorId}`),
    check('projects_end_after_start', sql`${t.endDate} >= ${t.startDate}`),
    check('projects_ward_code_format', sql`${t.wardCode} IS NULL OR ${t.wardCode} ~ '^[0-9]{5}$'`),
    check('projects_address_detail_valid', sql`${t.addressDetail} IS NULL OR (${t.wardCode} IS NOT NULL AND length(btrim(${t.addressDetail})) BETWEEN 1 AND 200)`),
    index('projects_status_idx').on(t.status),
    check('projects_moderation_consistent', sql`(${t.hiddenAt} IS NULL AND ${t.hiddenBy} IS NULL AND ${t.hiddenReason} IS NULL) OR (${t.hiddenAt} IS NOT NULL AND ${t.hiddenBy} IS NOT NULL AND ${t.hiddenReason} IS NOT NULL AND length(trim(${t.hiddenReason})) BETWEEN 10 AND 1000)`),
  ],
)

export const projectReports = pgTable('project_reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  reporterId: uuid('reporter_id').notNull().references(() => users.id),
  category: text('category').$type<'lua_dao' | 'thong_tin_sai' | 'khong_phu_hop' | 'khac'>().notNull(),
  description: text('description').notNull(),
  status: text('status').$type<'pending' | 'dismissed' | 'resolved'>().notNull().default('pending'),
  resolutionReason: text('resolution_reason'),
  resolvedBy: uuid('resolved_by').references(() => users.id),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('project_reports_pending_unique').on(t.reporterId, t.projectId).where(sql`${t.status} = 'pending'`),
  index('project_reports_reporter_at_idx').on(t.reporterId, t.createdAt), index('project_reports_status_at_idx').on(t.status, t.createdAt),
]).enableRLS()

/** Nhật ký quản trị chỉ ghi thêm; tên được chụp tại thời điểm thực hiện. */
export const adminActions = pgTable('admin_actions', {
  id: uuid('id').primaryKey().defaultRandom(),
  action: text('action').$type<AdminAction>().notNull(),
  actorId: uuid('actor_id').notNull().references(() => users.id),
  actorName: text('actor_name').notNull(),
  targetType: text('target_type').$type<'project' | 'user'>().notNull(),
  targetId: uuid('target_id').notNull(),
  targetName: text('target_name').notNull(),
  reason: text('reason').notNull(),
  before: jsonb('before').$type<Record<string, unknown> | null>(),
  after: jsonb('after').$type<Record<string, unknown> | null>(),
  at: createdAt(),
}, (t) => [
  index('admin_actions_at_idx').on(t.at, t.id),
  index('admin_actions_target_idx').on(t.targetType, t.targetId),
  check('admin_actions_action_valid', sql`${t.action} IN ('project_hidden', 'project_restored', 'verifier_created', 'user_locked', 'user_unlocked')`),
  check('admin_actions_target_valid', sql`(${t.action} IN ('project_hidden', 'project_restored') AND ${t.targetType} = 'project') OR (${t.action} IN ('verifier_created', 'user_locked', 'user_unlocked') AND ${t.targetType} = 'user')`),
  check('admin_actions_reason_valid', sql`length(trim(${t.reason})) BETWEEN 10 AND 1000`),
]).enableRLS()

/** Bản chụp hồ sơ gửi xác minh, ghi trong transaction chuyển trạng thái. */
export const verificationSubmissions = pgTable('verification_submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  submissionNo: integer('submission_no').notNull(),
  submittedBy: uuid('submitted_by').notNull().references(() => users.id),
  submittedAt: createdAt(),
  schemaVersion: integer('schema_version').notNull().default(1),
  snapshot: jsonb('snapshot').$type<VerificationSubmissionSnapshot>().notNull(),
  ruleAssessment: jsonb('rule_assessment').$type<AssessmentResult>().notNull(),
}, (t) => [
  uniqueIndex('verification_submissions_project_no').on(t.projectId, t.submissionNo),
  check('verification_submissions_no_positive', sql`${t.submissionNo} > 0`),
]).enableRLS()

/** Quyết định ghi thêm, liên kết bản chụp bất biến hoặc một lần nộp cũ thiếu bản chụp. */
export const verificationDecisions = pgTable('verification_decisions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  submissionNo: integer('submission_no'),
  decision: text('decision').$type<VerificationDecision['decision']>().notNull(),
  reason: text('reason'),
  reviewedBy: uuid('reviewed_by').notNull().references(() => users.id),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
}, (t) => [
  foreignKey({ name: 'verification_decisions_submission_fk', columns: [t.projectId, t.submissionNo],
    foreignColumns: [verificationSubmissions.projectId, verificationSubmissions.submissionNo] }),
  uniqueIndex('verification_decisions_project_no').on(t.projectId, t.submissionNo),
  uniqueIndex('verification_decisions_project_id_unique').on(t.projectId, t.id),
  uniqueIndex('verification_decisions_project_legacy').on(t.projectId).where(sql`${t.submissionNo} IS NULL`),
  check('verification_decisions_decision_valid', sql`${t.decision} IN ('approve', 'reject')`),
  check('verification_decisions_reason_valid', sql`(${t.decision} <> 'reject' OR (${t.reason} IS NOT NULL AND ${t.reason} ~ '[^[:space:]]')) AND (${t.reason} IS NULL OR length(${t.reason}) <= 1000)`),
]).enableRLS()

export const projectChangeRequests = pgTable('project_change_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  requestedBy: uuid('requested_by').notNull().references(() => users.id),
  createdAt: createdAt(),
  before: jsonb('before').$type<ChangeRequestSnapshot>().notNull(),
  proposed: jsonb('proposed').$type<StoredProjectChange>().notNull(),
  status: text('status').$type<ProjectChangeStatus>().notNull().default('pending'),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  reason: text('reason'),
}, (t) => [
  index('project_change_requests_project_created').on(t.projectId, t.createdAt),
  uniqueIndex('project_change_requests_project_id_unique').on(t.projectId, t.id),
  uniqueIndex('project_change_requests_one_pending').on(t.projectId).where(sql`${t.status} = 'pending'`),
  check('project_change_requests_status_valid', sql`${t.status} IN ('pending', 'approved', 'rejected', 'withdrawn')`),
  check('project_change_requests_decision_consistent', sql`(
    (${t.status} = 'pending' AND ${t.decidedAt} IS NULL AND ${t.decidedBy} IS NULL AND ${t.reason} IS NULL) OR
    (${t.status} <> 'pending' AND ${t.decidedAt} IS NOT NULL AND ${t.decidedBy} IS NOT NULL)
  ) AND (${t.status} <> 'rejected' OR (${t.reason} IS NOT NULL AND ${t.reason} ~ '[^[:space:]]'))
    AND (${t.reason} IS NULL OR length(${t.reason}) <= 1000)`),
]).enableRLS()

export const projectPayoutVersions = pgTable('project_payout_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  bankCode: text('bank_code').notNull(),
  accountName: text('account_name').notNull(),
  accountNumber: text('account_number').notNull(),
  approvedAt: timestamp('approved_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  changed: boolean('changed').notNull().default(false),
  verificationDecisionId: uuid('verification_decision_id').unique(),
  changeRequestId: uuid('change_request_id').unique(),
}, (t) => [
  index('project_payout_versions_approved').on(t.projectId, t.approvedAt),
  check('project_payout_versions_source', sql`num_nonnulls(${t.verificationDecisionId}, ${t.changeRequestId}) = 1
    AND (NOT ${t.changed} OR ${t.changeRequestId} IS NOT NULL)`),
  foreignKey({ name: 'project_payout_versions_verification_fk', columns: [t.projectId, t.verificationDecisionId],
    foreignColumns: [verificationDecisions.projectId, verificationDecisions.id] }),
  foreignKey({ name: 'project_payout_versions_change_fk', columns: [t.projectId, t.changeRequestId],
    foreignColumns: [projectChangeRequests.projectId, projectChangeRequests.id] }),
]).enableRLS()

export const projectTransferCodes = pgTable('project_transfer_codes', {
  projectId: uuid('project_id').primaryKey().references(() => projects.id),
  codeNumber: bigint('code_number', { mode: 'bigint' }).generatedAlwaysAsIdentity().unique(),
}).enableRLS()

export const userTransferCodes = pgTable('user_transfer_codes', {
  userId: uuid('user_id').primaryKey().references(() => users.id),
  codeNumber: bigint('code_number', { mode: 'bigint' }).generatedAlwaysAsIdentity().unique(),
}).enableRLS()

/**
 * Chỉ mục RAG đã được embedding. Chỉ dữ liệu công khai mới được đồng bộ vào đây;
 * projectId null dành cho các hướng dẫn tĩnh ở trang /help.
 */
export const chatChunks = pgTable(
  'chat_chunks',
  {
    id: text('id').primaryKey(),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    url: text('url').notNull(),
    content: text('content').notNull(),
    contentHash: text('content_hash').notNull(),
    embeddingModel: text('embedding_model').notNull(),
    embedding: vector('embedding', { dimensions: 1024 }).notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [index('chat_chunks_project_idx').on(t.projectId)],
)

/** Chỉ metadata vận hành AI; không lưu câu hỏi, history, output hoặc nội dung nguồn. */
export const chatRequests = pgTable('chat_requests', {
  requestId: integer('request_id').primaryKey().generatedAlwaysAsIdentity(),
  correlationId: uuid('correlation_id'),
  guardVersion: text('guard_version'),
  guardMetadata: jsonb('guard_metadata').$type<GuardMetrics>(),
  stageTimingsMs: jsonb('stage_timings_ms').$type<ChatStageTimingsMs>(),
  requestedProvider: text('requested_provider', { enum: ['ollama'] }),
  requestedModel: text('requested_model'),
  actualModel: text('actual_model'),
  embeddingModel: text('embedding_model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  queryPromptVersion: text('query_prompt_version').notNull(),
  status: text('status', { enum: ['answered', 'refused', 'clarification', 'failed'] }).notNull(),
  reasonCode: text('reason_code').notNull(),
  httpStatus: integer('http_status').notNull(),
  origin: text('origin', { enum: ['rule', 'model'] }),
  modelCalls: integer('model_calls').notNull().default(0),
  embeddingCalls: integer('embedding_calls').notNull().default(0),
  inputTokens: integer('input_tokens'),
  outputTokens: integer('output_tokens'),
  thinkingTokens: integer('thinking_tokens'),
  totalTokens: integer('total_tokens'),
  embeddingTokens: integer('embedding_tokens'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }).notNull(),
  latencyMs: integer('latency_ms').notNull(),
}, (t) => [
  index('chat_requests_started_at_idx').on(t.startedAt),
  uniqueIndex('chat_requests_correlation_id_idx').on(t.correlationId),
  check('chat_requests_status_valid', sql`${t.status} IN ('answered', 'refused', 'clarification', 'failed')`),
]).enableRLS()

export const chatRequestContents = pgTable('chat_request_contents', {
  requestId: integer('request_id').primaryKey().references(() => chatRequests.requestId, { onDelete: 'cascade' }),
  message: text('message').notNull(),
  reply: text('reply'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index('chat_request_contents_expires_at_idx').on(t.expiresAt)]).enableRLS()

export const needItems = pgTable(
  'need_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    unit: text('unit').notNull(),
    kind: needKind('kind').notNull(),
    targetQty: bigint('target_qty', { mode: 'number' }).notNull(),
    moneyUnitReviewRequired: boolean('money_unit_review_required').notNull().default(false),
    position: integer('position').notNull(),
    // Ca tình nguyện cho nhu cầu công sức / kỹ năng; null với các loại khác.
    shift: jsonb('shift').$type<Shift>(),
  },
  (t) => [check('need_items_target_positive', sql`${t.targetQty} > 0 AND ${t.targetQty} <= 9007199254740991`), index('need_items_project_idx').on(t.projectId),
    uniqueIndex('need_items_project_id_unique').on(t.projectId, t.id)],
)

export const contributions = pgTable(
  'contributions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    needItemId: uuid('need_item_id')
      .notNull()
      .references(() => needItems.id),
    contributorId: uuid('contributor_id')
      .notNull()
      .references(() => users.id),
    quantity: bigint('quantity', { mode: 'number' }).notNull(),
    ownerDeclarationKey: uuid('owner_declaration_key'),
    status: contributionStatus('status').notNull().default('committed'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('contributions_quantity_positive', sql`${t.quantity} > 0 AND ${t.quantity} <= 9007199254740991`),
    index('contributions_project_idx').on(t.projectId),
    uniqueIndex('owner_declaration_key_idx').on(t.projectId, t.contributorId, t.ownerDeclarationKey),
    check('owner_declaration_confirmed', sql`${t.ownerDeclarationKey} IS NULL OR ${t.status} = 'confirmed'`),
    index('contributions_need_idx').on(t.needItemId),
  ],
)

/**
 * Mỗi lần gọi model là một dòng (yêu cầu 4.2 của đề: prompt version, tools, tokens, latency, chi phí).
 * Ghi cả lần lỗi để tính tỉ lệ thất bại; không lưu nội dung hồ sơ hay câu trả lời.
 */
export const aiRequests = pgTable(
  'ai_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    feature: text('feature', { enum: ['assessment', 'assessment_eval'] }).notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    // Năng lực structured output không gọi tool nào; cột giữ chỗ cho tính năng có tool.
    tools: jsonb('tools').$type<string[]>().notNull().default([]),
    attempts: integer('attempts').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    latencyMs: integer('latency_ms').notNull(),
    costUsd: doublePrecision('cost_usd').notNull(),
    outcome: text('outcome', { enum: ['ok', 'invalid_output', 'error'] }).notNull(),
    errorCode: text('error_code'),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('ai_requests_feature_at_idx').on(t.feature, t.createdAt)],
).enableRLS()

export const assessments = pgTable(
  'assessments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['rules', 'ai'] }).notNull(),
    verdict: verdict('verdict').notNull(),
    signals: jsonb('signals').$type<AssessmentSignal[]>().notNull(),
    similarProjects: jsonb('similar_projects').$type<SimilarProject[]>().notNull(),
    aiRequestId: uuid('ai_request_id').references(() => aiRequests.id),
    createdAt: createdAt(),
  },
  (t) => [check('assessments_source_valid', sql`${t.source} IN ('rules', 'ai')`), index('assessments_project_idx').on(t.projectId)],
)

/**
 * Sổ ghi vết. Chỉ được INSERT — migration 0001 gắn trigger chặn UPDATE, DELETE và TRUNCATE ngay trong
 * PostgreSQL, nên kể cả người có quyền chạy SQL trực tiếp cũng không sửa được lịch sử qua đường thông thường.
 * Không có ON DELETE CASCADE: muốn xoá một dự án đã có vết thì database sẽ từ chối.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    entityType: text('entity_type', { enum: ['project', 'contribution', 'expense'] }).notNull(),
    entityId: uuid('entity_id').notNull(),
    fromState: text('from_state'),
    toState: text('to_state').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason'),
    // clock_timestamp() thay vì now(): nhiều dòng ghi trong cùng một transaction vẫn có thời điểm khác nhau.
    at: timestamp('at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  (t) => [index('audit_log_project_at_idx').on(t.projectId, t.at)],
)

/** Bảng tin của dự án: nhóm dự án đăng tiến độ cho người đã góp sức theo dõi. */
export const projectUpdates = pgTable(
  'project_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('project_updates_project_idx').on(t.projectId, t.createdAt)],
)

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => 'bytea' })

export const ownerContributionProofs = pgTable('owner_contribution_proofs', {
  contributionId: uuid('contribution_id').primaryKey().references(() => contributions.id),
  mime: text('mime').notNull(),
  digest: text('digest').notNull(),
  data: bytea('data').notNull(),
}, (t) => [
  check('owner_proof_size', sql`octet_length(${t.data}) BETWEEN 1 AND 3145728`),
  check('owner_proof_image', sql`${t.mime} IN ('image/png', 'image/jpeg', 'image/webp')`),
]).enableRLS()


/**
 * Chứng từ chi tải lên (US-5, Q-04): lưu ngay trong PostgreSQL nên không cần dịch vụ lưu file riêng.
 * Giới hạn ở cả database: tối đa 3 MB, chỉ ảnh JPEG/PNG/WebP và PDF (backend kiểm loại theo byte đầu file).
 */
export const files = pgTable(
  'files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    name: text('name').notNull(),
    mime: text('mime').notNull(),
    size: integer('size').notNull(),
    data: bytea('data').notNull(),
    purpose: text('purpose', { enum: ['expense_receipt', 'money_proof_original', 'money_proof_redacted'] }).notNull().default('expense_receipt'),
    createdAt: createdAt(),
  },
  (t) => [
    check('files_size_limit', sql`${t.size} > 0 AND ${t.size} <= 3145728`),
    check('files_mime_valid', sql`${t.mime} IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')`),
    check('files_purpose_valid', sql`${t.purpose} = 'expense_receipt' OR (${t.purpose} IN ('money_proof_original', 'money_proof_redacted') AND ${t.mime} <> 'application/pdf')`),
    index('files_project_idx').on(t.projectId),
    uniqueIndex('files_project_id_unique').on(t.projectId, t.id),
  ],
).enableRLS()

export const moneyContributions = pgTable('money_contributions', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull().references(() => projects.id),
  needItemId: uuid('need_item_id').notNull(),
  contributorId: uuid('contributor_id').notNull().references(() => users.id),
  amountVnd: bigint('amount_vnd', { mode: 'number' }).notNull(),
  anonymous: boolean('anonymous').notNull().default(false),
  status: text('status').$type<MoneyContributionStatus>().notNull().default('submitted'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  confirmedBy: uuid('confirmed_by').references(() => users.id),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  reason: text('reason'),
  lastActionAt: timestamp('last_action_at', { withTimezone: true }),
  idempotencyKey: uuid('idempotency_key').notNull(),
  requestFingerprint: text('request_fingerprint').notNull(),
}, (t) => [
  uniqueIndex('money_contributions_project_id_unique').on(t.projectId, t.id),
  uniqueIndex('money_contributions_retry').on(t.projectId, t.contributorId, t.idempotencyKey),
  index('money_contributions_donor_idx').on(t.contributorId, t.submittedAt),
  index('money_contributions_queue_idx').on(t.projectId, t.status, t.submittedAt, t.id),
  check('money_contributions_amount_valid', sql`${t.amountVnd} between 1 and 9007199254740991`),
  check('money_contributions_status_valid', sql`${t.status} IN ('submitted','needs_info','rejected','withdrawn','confirmed')`),
  check('money_contributions_confirmation_valid', sql`(${t.confirmedBy} IS NULL AND ${t.confirmedAt} IS NULL) OR (${t.confirmedBy} IS NOT NULL AND ${t.confirmedAt} IS NOT NULL AND ${t.status} = 'confirmed')`),
  foreignKey({ name: 'money_contributions_need_same_project', columns: [t.projectId, t.needItemId],
    foreignColumns: [needItems.projectId, needItems.id] }),
]).enableRLS()

export const contributionProofs = pgTable('contribution_proofs', {
  id: uuid('id').primaryKey().defaultRandom(),
  projectId: uuid('project_id').notNull(),
  contributionId: uuid('contribution_id').notNull(),
  submissionNo: integer('submission_no').notNull(),
  originalFileId: uuid('original_file_id').notNull().unique(),
  sha256: text('sha256').notNull(),
  transactionCode: text('transaction_code'),
  transferTime: timestamp('transfer_time', { withTimezone: true }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
  duplicateImage: boolean('duplicate_image').notNull().default(false),
  duplicateTransactionCode: boolean('duplicate_transaction_code').notNull().default(false),
}, (t) => [
  uniqueIndex('contribution_proofs_submission_unique').on(t.contributionId, t.submissionNo),
  index('contribution_proofs_image_idx').on(t.projectId, t.sha256),
  index('contribution_proofs_transaction_idx').on(t.projectId, t.transactionCode),
  check('contribution_proofs_submission_positive', sql`${t.submissionNo} > 0`),
  check('contribution_proofs_sha256_valid', sql`${t.sha256} ~ '^[0-9a-f]{64}$'`),
  foreignKey({ name: 'contribution_proofs_money_same_project', columns: [t.projectId, t.contributionId],
    foreignColumns: [moneyContributions.projectId, moneyContributions.id] }),
  foreignKey({ name: 'contribution_proofs_file_same_project', columns: [t.projectId, t.originalFileId],
    foreignColumns: [files.projectId, files.id] }),
]).enableRLS()

export const moneyPublicImages = pgTable('money_public_images', {
  contributionId: uuid('contribution_id').primaryKey(),
  projectId: uuid('project_id').notNull(),
  fileId: uuid('file_id').notNull().unique(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
}, (t) => [
  foreignKey({ name: 'money_public_images_contribution_same_project', columns: [t.projectId, t.contributionId],
    foreignColumns: [moneyContributions.projectId, moneyContributions.id] }),
  foreignKey({ name: 'money_public_images_file_same_project', columns: [t.projectId, t.fileId],
    foreignColumns: [files.projectId, files.id] }),
]).enableRLS()

/**
 * Mỗi khoản chi trừ vào một hạng mục tiền. Luồng ghi mới lưu approved ngay.
 * Ràng buộc tách người ghi và người duyệt vẫn áp dụng cho khoản chi lịch sử.
 */
export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id),
    needItemId: uuid('need_item_id')
      .notNull()
      .references(() => needItems.id),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    description: text('description').notNull(),
    receiptUrl: text('receipt_url'),
    receiptFileId: uuid('receipt_file_id').references(() => files.id),
    status: expenseStatus('status').notNull().default('pending'),
    recordedBy: uuid('recorded_by')
      .notNull()
      .references(() => users.id),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewReason: text('review_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('expenses_amount_positive', sql`${t.amount} > 0 AND ${t.amount} <= 9007199254740991`),
    check('expenses_reviewer_not_recorder', sql`${t.reviewedBy} IS NULL OR ${t.reviewedBy} <> ${t.recordedBy}`),
    index('expenses_project_idx').on(t.projectId),
    // Một chứng từ chỉ gắn với một khoản chi, kể cả khi hai request ghi chi chạy cùng lúc.
    uniqueIndex('expenses_receipt_file_unique').on(t.receiptFileId),
  ],
)
