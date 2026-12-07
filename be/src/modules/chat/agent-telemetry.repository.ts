import { createHash, randomUUID } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { AgentChatRequest, AgentChatResult, InteractionStatus, AdminAgentRequestDetail, AdminAgentRequestSummary } from '@gomnang/domain/agent.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Db, Exec } from '../../infrastructure/database/client.ts'
import { users, agentInteractions, agentConversations, agentRequestContents, agentRequests, agentRequestSteps } from '../../infrastructure/database/schema.ts'

import { agentContentCutoff, safeHistoryText } from './agent-history.repository.ts'
export { agentContentCutoff } from './agent-history.repository.ts'

type TrackRequest = { requestId: string; conversationId?: string; interactionId?: string; replay?: AgentChatResult; previous?: InteractionStatus }

export type AgentTraceStep = AdminAgentRequestDetail['steps'][number]

function responseFields({message,...fields}:AgentChatResult) {
  return fields
}

const unavailable = () => new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại không khả dụng.')
function messageFingerprint(input: AgentChatRequest) {
  return createHash('sha256').update(JSON.stringify([input.message, input.selectedDraft, input.context, input.interactionId, input.resolvesRequestId])).digest('hex')
}
export async function replayAgentMessage(db: Exec, owner: string, input: AgentChatRequest, now = new Date()) {
  if (!input.clientMessageId) return
  const [old] = await db.select().from(agentRequestContents)
    .innerJoin(agentConversations, eq(agentConversations.id, agentRequestContents.conversationId))
    .innerJoin(agentRequests, eq(agentRequests.id, agentRequestContents.requestId))
    .where(and(eq(agentRequestContents.actorId, owner), eq(agentRequestContents.clientMessageId, input.clientMessageId)))
  if (!old) return
  const content = old.agent_request_contents
  if (old.agent_conversations.lastMessageAt <= agentContentCutoff(now)) throw unavailable()
  if (content.inputHash !== messageFingerprint(input)) throw new HttpError(409, 'AGENT_MESSAGE_CONFLICT', 'Mã gửi đã dùng cho tin khác.')
  if (content.result && content.assistantMessage !== null) return { requestId: content.requestId, replay: { ...content.result,message:content.assistantMessage } }
  if (old.agent_requests.outcome !== 'running') throw new HttpError(409, 'AGENT_MESSAGE_FINISHED', 'Lượt trước đã dừng. Có thể gửi lại yêu cầu.')
  throw new HttpError(409, 'AGENT_MESSAGE_PENDING', 'Hãy tải lại để kiểm tra kết quả.')
}
export async function beginAgentRequest(db: Db, input: {
  actor: UserRow | null; rawMessage: string; conversationId?: string; chat?: AgentChatRequest; group?: boolean; fingerprint?: AgentChatRequest
}, startedAt = new Date()): Promise<TrackRequest> {
  const role = input.actor?.role ?? 'guest'
  const requestId = randomUUID()
  return db.transaction(async tx => {
    let interactionId: string | undefined
    let previous: InteractionStatus | undefined
    const chat = input.chat
    const owner = input.actor?.id
    const original = input.fingerprint ?? chat
    const hash = original && messageFingerprint(original)
    if ((input.group || chat?.clientMessageId) && role === 'user' && owner) {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, owner)).for('update')
      const existing = original && await replayAgentMessage(tx, owner, original, startedAt)
      if (existing) return existing
      if (chat?.interactionId) {
        const [row] = await tx.select().from(agentInteractions).innerJoin(agentConversations, eq(agentConversations.id, agentInteractions.conversationId))
          .where(and(eq(agentInteractions.id, chat.interactionId), eq(agentConversations.actorId, owner))).for('update')
        if (!row || row.agent_conversations.lastMessageAt <= agentContentCutoff(startedAt)) throw unavailable()
        if (chat.resolvesRequestId) {
          const [originalRequest] = await tx.select().from(agentRequestContents)
            .innerJoin(agentConversations, eq(agentConversations.id, agentRequestContents.conversationId))
            .innerJoin(agentRequests, eq(agentRequests.id, agentRequestContents.requestId))
            .where(and(eq(agentConversations.actorId, owner), eq(agentRequestContents.requestId, chat.resolvesRequestId))).for('update')
          if (!originalRequest || originalRequest.agent_conversations.lastMessageAt <= agentContentCutoff(startedAt)
            || !originalRequest.agent_request_contents.result?.interactionChoices?.some(item => item.id === chat.interactionId)) throw unavailable()
          if (originalRequest.agent_requests.interactionId) throw new HttpError(409, 'AGENT_INTERACTION_CHANGED', 'Lựa chọn đã được ghi nhận.')
          await tx.update(agentRequests).set({ interactionId: chat.interactionId }).where(eq(agentRequests.id, chat.resolvesRequestId))
        }
        if (chat.expectedInteractionVersion && chat.expectedInteractionVersion !== row.agent_interactions.version)
          throw new HttpError(409, 'AGENT_INTERACTION_CHANGED', 'Câu hỏi đang chờ đã thay đổi. Hãy tải lại.')
        previous = row.agent_interactions.status
        if (!['awaiting_input', 'awaiting_confirmation', 'failed'].includes(previous))
          throw new HttpError(409, 'AGENT_INTERACTION_CHANGED', 'Yêu cầu đã đổi trạng thái. Hãy tải lại.')
        interactionId = chat.interactionId
        input.conversationId = row.agent_conversations.id
      }
    }
    let conversationId: string | undefined
    if (input.actor && (role === 'user' || role === 'verifier')) {
      const actorId = input.actor.id
      if (input.conversationId) {
        const [conversation] = await tx.select().from(agentConversations)
          .where(and(eq(agentConversations.id, input.conversationId), eq(agentConversations.actorId, actorId))).for('update')
        if (!conversation || conversation.lastMessageAt <= agentContentCutoff(startedAt))
          throw new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại không khả dụng. Hãy bắt đầu một lượt mới.')
        conversationId = conversation.id
        await tx.update(agentConversations).set({ lastMessageAt: sql`greatest(${agentConversations.lastMessageAt}, ${startedAt.toISOString()}::timestamptz)` })
          .where(eq(agentConversations.id, conversationId))
      } else {
        const [created] = await tx.insert(agentConversations).values({ actorId, lastMessageAt: startedAt }).returning({ id: agentConversations.id })
        conversationId = created.id
      }
    } else if (input.conversationId) {
      throw new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại không khả dụng. Hãy bắt đầu một lượt mới.')
    }
    if (input.group && conversationId && role === 'user') {
      if (!interactionId) {
        const [created] = await tx.insert(agentInteractions).values({ conversationId, startedAt, updatedAt: startedAt }).returning({ id: agentInteractions.id })
        interactionId = created.id
      } else await tx.update(agentInteractions).set({ status: 'running', updatedAt: startedAt }).where(eq(agentInteractions.id, interactionId))
    }
    await tx.insert(agentRequests).values({ id: requestId, role, startedAt, interactionId })
    if (conversationId) {
      await tx.insert(agentRequestContents).values({ requestId, conversationId, userMessage: safeHistoryText(input.rawMessage), context: chat?.context, actorId: owner, clientMessageId: chat?.clientMessageId, inputHash: hash })
    }
    return { requestId, conversationId, interactionId, previous }
  })
}

export async function finishAgentRequest(
  db: Db, request: TrackRequest, outcome: Exclude<AdminAgentRequestSummary['outcome'], 'running'>,
  reply: string | null, steps: AgentTraceStep[], now = new Date(), result?: AgentChatResult,
  telemetry?: { durationMs: number; errorCode: string | null; guardRuns: import('@gomnang/domain/ai-usage.ts').AiGuardRun[] },
) {
  await db.transaction(async tx => {
    const [updated] = await tx.update(agentRequests).set({
      outcome, finishedAt: now, resultKind: result?.kind, ...telemetry, toolCount: steps.filter(step => step.status !== 'denied').length,
    }).where(and(eq(agentRequests.id, request.requestId), eq(agentRequests.outcome, 'running')))
      .returning({ id: agentRequests.id })
    if (!updated) return
    if (request.interactionId) {
      const status = result?.interactionStatus ?? (outcome === 'cancelled' ? request.previous ?? 'cancelled' : 'failed')
      const terminal = outcome === 'failed' ? 'failed' : result?.kind === 'reply' ? 'answered' : null
      await tx.update(agentInteractions).set({ status, updatedAt: now, ...(terminal ? { latestTerminalKind: terminal, latestTerminalAt: now } : {}), version: sql`${agentInteractions.version}+1` })
        .where(and(eq(agentInteractions.id, request.interactionId), eq(agentInteractions.status, 'running')))
    }
    if (steps.length) await tx.insert(agentRequestSteps).values({ requestId: request.requestId, steps })
    if (reply !== null && request.conversationId) {
      const touched = await tx.update(agentConversations)
        .set({ lastMessageAt: sql`greatest(${agentConversations.lastMessageAt}, ${now.toISOString()}::timestamptz)` })
        .where(and(eq(agentConversations.id, request.conversationId), sql`${agentConversations.lastMessageAt}>${agentContentCutoff(now).toISOString()}::timestamptz`)).returning({ id: agentConversations.id })
      if (!touched.length) return
      const snapshot=result ? responseFields(result) : undefined
      await tx.update(agentRequestContents).set({ assistantMessage: safeHistoryText(reply), repliedAt: now, result:snapshot }).where(eq(agentRequestContents.requestId, request.requestId))
    }
  })
}
