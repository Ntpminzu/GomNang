import { and, eq, desc, isNull, sql } from 'drizzle-orm'
import type { AgentChatResult, InteractionStatus } from '@gomnang/domain/agent.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import type { Db, Tx } from '../../infrastructure/database/client.ts'
import { agentActionDrafts as drafts, agentConversations as sessions, agentInteractions as jobs, agentHistoryEvents as events, agentRequestContents as contents, agentRequests as runs } from '../../infrastructure/database/schema.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { agentContentCutoff, safeHistoryText } from './agent-history.repository.ts'
import { selectHistory } from './chat.rag.ts'
import type { AgentChatInput } from './agent.schema.ts'

export function resultStatus(result: AgentChatResult): InteractionStatus {
  switch (result.kind) {
    case 'reply': return 'completed'
    case 'clarification': return 'awaiting_input'
    case 'action_draft': return 'awaiting_confirmation'
    default: return result.kind
  }
}
/**
 * Phân giải ID tường minh của caller cũ (`interactionId`, `resolvesRequestId`). Không dò việc đang chờ,
 * không gọi guard hay model. Quyền sở hữu và trạng thái việc được khóa lại trong beginAgentRequest.
 */
export async function checkExplicitTarget(db: Db, actor: UserRow, input: AgentChatInput) {
  if (input.resolvesRequestId && !input.interactionId) throw new HttpError(400, 'BAD_REQUEST', 'Cần chọn yêu cầu đang chờ.')
  if (!input.selectedDraft || !input.interactionId) return
  const [row] = await db.select({ id: drafts.interactionId }).from(drafts)
    .where(and(eq(drafts.actorId, actor.id), eq(drafts.id, input.selectedDraft.id)))
  if (row?.id && row.id !== input.interactionId) throw new HttpError(409, 'AGENT_INTERACTION_CHANGED', 'Bản nháp thuộc yêu cầu khác.')
}
/** Gắn lượt sửa nháp vào việc của nháp, chỉ khi lượt chưa thuộc việc nào. */
export async function linkRequestToInteraction(tx: Tx, requestId: string, interactionId: string) {
  await tx.update(runs).set({ interactionId }).where(and(eq(runs.id, requestId), isNull(runs.interactionId)))
}
/** Việc mới cho nháp thay đối tượng tạo trong lượt sửa; cùng transaction với việc ghi nháp. */
export async function openDraftInteraction(tx: Tx, requestId: string, at: Date) {
  const [content] = await tx.select({ conversationId: contents.conversationId }).from(contents).where(eq(contents.requestId, requestId))
  if (!content) return undefined
  const [job] = await tx.insert(jobs).values({ conversationId: content.conversationId, status: 'awaiting_confirmation', startedAt: at, updatedAt: at })
    .returning({ id: jobs.id })
  await linkRequestToInteraction(tx, requestId, job.id)
  return job.id
}
export async function activeInteractionDraft(db: Db, actorId: string, id: string) {
  const [row] = await db.select({ id: drafts.id, version: drafts.version }).from(drafts)
    .where(and(eq(drafts.interactionId, id), eq(drafts.actorId, actorId), eq(drafts.status, 'pending'), sql`${drafts.expiresAt}>now()`))
    .orderBy(desc(drafts.createdAt)).limit(1)
  return row
}

export async function resumeContext(db: Db, id: string, actorId: string) {
  const rows = await db.select({ question: contents.userMessage, answer: contents.assistantMessage, context: contents.context, kind: runs.resultKind })
    .from(runs).innerJoin(contents, eq(contents.requestId, runs.id)).innerJoin(sessions, eq(sessions.id, contents.conversationId))
    .where(and(eq(runs.interactionId, id), eq(sessions.actorId, actorId),
      sql`${sessions.lastMessageAt}>${agentContentCutoff(new Date()).toISOString()}::timestamptz`))
    .orderBy(desc(runs.startedAt), desc(runs.id)).limit(5)
  const context = rows.find(row => row.context)?.context
  const history = selectHistory(rows.reverse().flatMap(row => row.answer && row.kind !== 'refused'
    ? [{ role: 'user' as const, content: safeHistoryText(row.question) }, { role: 'assistant' as const, content: safeHistoryText(row.answer) }]
    : []))
  return { history, context: context ?? undefined }
}
/** Lịch sử của riêng bản nháp đang chọn (không kéo context dự án cũ để cho phép đổi đối tượng). */
export async function draftHistory(db: Db, actorId: string, draftId: string) {
  const [row] = await db.select({ interactionId: drafts.interactionId }).from(drafts)
    .where(and(eq(drafts.actorId, actorId), eq(drafts.id, draftId)))
  return row?.interactionId ? (await resumeContext(db, row.interactionId, actorId)).history : []
}

export async function draftEvent(tx: Tx, interactionId: string | null, draftId: string, version: number, action: 'edit' | 'cancel' | 'confirm', now: Date, text: string) {
  if (!interactionId) return
  const [job] = await tx.select().from(jobs).where(eq(jobs.id, interactionId)).for('update')
  if (!job?.conversationId) throw new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại đã hết hạn.')
  const touched = await tx.update(sessions).set({ lastMessageAt: sql`greatest(${sessions.lastMessageAt},${now.toISOString()}::timestamptz)` })
    .where(and(eq(sessions.id, job.conversationId), sql`${sessions.lastMessageAt}>${agentContentCutoff(now).toISOString()}::timestamptz`)).returning({ id: sessions.id })
  if (!touched.length) throw new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại đã hết hạn.')
  await tx.insert(events).values({ interactionId, conversationId: job.conversationId, draftId, eventKey: [draftId, version, action].join('/'), occurredAt: now, text }).onConflictDoNothing()
  await tx.update(jobs).set({ status: action === 'confirm' ? 'completed' : action === 'cancel' ? 'cancelled' : 'awaiting_confirmation', updatedAt: now, ...(action === 'confirm' ? { latestTerminalKind: 'committed' as const, latestTerminalAt: now } : {}), version: sql`${jobs.version}+1` }).where(eq(jobs.id, interactionId))
}
