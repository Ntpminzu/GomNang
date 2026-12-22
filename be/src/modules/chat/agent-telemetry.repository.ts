import { createHash, randomUUID } from 'node:crypto'
import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import type { AgentChatMode, AgentChatRequest, AgentChatResult, AgentContext, InteractionStatus, AdminAgentRequestDetail, AdminAgentRequestSummary } from '@gomnang/domain/agent.ts'
import type { ChatTurn, UserRow } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Db, Exec } from '../../infrastructure/database/client.ts'
import { users, agentInteractions, agentConversations, agentRequestContents, agentRequests, agentRequestSteps } from '../../infrastructure/database/schema.ts'

import { activeClarificationOf, agentContentCutoff, safeHistoryText, sessionHistory, sessionRows } from './agent-history.repository.ts'
export { agentContentCutoff } from './agent-history.repository.ts'

type TrackRequest = {
  requestId: string; conversationId?: string; interactionId?: string; replay?: AgentChatResult; previous?: InteractionStatus
  /** Lịch sử đọc từ đúng phiên cho lượt chat thường của User. */
  history?: ChatTurn[]
  /** Ngữ cảnh dựng từ projectChoice đã kiểm. */
  choiceContext?: AgentContext
  hasActiveClarification?: true
}

export type AgentTraceStep = AdminAgentRequestDetail['steps'][number]

function responseFields({message,...fields}:AgentChatResult) {
  return fields
}

/** Request treo quá timeout tối đa (300 giây) cộng thời gian dọn trạng thái thì không khóa phiên nữa. */
export const RUNNING_CHAT_WINDOW_MS = 330_000
const unavailable = () => new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại không khả dụng.')
const choiceChanged = () => new HttpError(409, 'AGENT_INTERACTION_CHANGED', 'Lựa chọn này không còn hiệu lực. Hãy tải lại.')
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
/** Fingerprint của bản ghi cũ, giữ nguyên để replay request đã lưu. */
function legacyFingerprint(input: AgentChatRequest) {
  return sha([input.message, input.selectedDraft, input.context, input.interactionId, input.resolvesRequestId])
}
/** Fingerprint theo contract mới, có phiên và lựa chọn dự án. */
export function messageFingerprint(input: AgentChatRequest) {
  return 'v2:' + sha(['v2', input.message, input.selectedDraft ?? null, input.context ?? null, input.conversationId ?? null,
    input.projectChoice ?? null, input.interactionId ?? null, input.resolvesRequestId ?? null])
}
function sameFingerprint(stored: string | null, input: AgentChatRequest) {
  return stored?.startsWith('v2:') ? stored === messageFingerprint(input) : stored === legacyFingerprint(input)
}
export async function replayAgentMessage(
  db: Exec,
  owner: string,
  input: AgentChatRequest,
  now = new Date()
) {
  if (!input.clientMessageId) return
  const [old] = await db
    .select()
    .from(agentRequestContents)
    .innerJoin(
      agentConversations,
      eq(agentConversations.id, agentRequestContents.conversationId)
    )
    .innerJoin(agentRequests, eq(agentRequests.id, agentRequestContents.requestId))
    .where(
      and(
        eq(agentRequestContents.actorId, owner),
        eq(agentRequestContents.clientMessageId, input.clientMessageId)
      )
    )
  if (!old) return
  const content = old.agent_request_contents
  if (old.agent_conversations.lastMessageAt <= agentContentCutoff(now))
    throw unavailable()
  if (!sameFingerprint(content.inputHash, input))
    throw new HttpError(
      409,
      'AGENT_MESSAGE_CONFLICT',
      'Mã gửi đã dùng cho tin khác.'
    )
  if (content.result && content.assistantMessage !== null)
    return {
      requestId: content.requestId,
      replay: { ...content.result, message: content.assistantMessage },
    }
  if (
    old.agent_requests.outcome !== 'running' ||
    +now - +old.agent_requests.startedAt >= RUNNING_CHAT_WINDOW_MS
  )
    throw new HttpError(
      409,
      'AGENT_MESSAGE_FINISHED',
      'Lượt trước đã dừng. Có thể gửi lại yêu cầu.'
    )
  throw new HttpError(
    409,
    'AGENT_MESSAGE_PENDING',
    'Hãy tải lại để kiểm tra kết quả.'
  )
}
async function runningChat(tx: Exec, conversationId: string, at: Date) {
  const [row] = await tx
    .select({ id: agentRequests.id })
    .from(agentRequests)
    .innerJoin(
      agentRequestContents,
      eq(agentRequestContents.requestId, agentRequests.id)
    )
    .where(
      and(
        eq(agentRequestContents.conversationId, conversationId),
        eq(agentRequestContents.chatMode, 'chat'),
        eq(agentRequests.outcome, 'running'),
        sql`${agentRequests.startedAt}>${new Date(+at - RUNNING_CHAT_WINDOW_MS).toISOString()}::timestamptz`
      )
    )
    .limit(1)
  return !!row
}

export async function beginAgentRequest(
  db: Db,
  input: {
    actor: UserRow | null
    rawMessage: string
    conversationId?: string
    chat?: AgentChatRequest
    group?: boolean
    fingerprint?: AgentChatRequest
    /** Chế độ do server xác định. Khi có, lượt User đọc ngữ cảnh theo phiên và kiểm lựa chọn dự án. */
    mode?: AgentChatMode
  },
  startedAt = new Date()
): Promise<TrackRequest> {
  const role = input.actor?.role ?? 'guest'
  const requestId = randomUUID()
  return db.transaction(async (tx) => {
    let interactionId: string | undefined
    let previous: InteractionStatus | undefined
    const chat = input.chat
    const owner = input.actor?.id
    const original = input.fingerprint ?? chat
    const hash = original && messageFingerprint(original)
    if (
      (input.group || input.mode || chat?.clientMessageId) &&
      role === 'user' &&
      owner
    ) {
      await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, owner))
        .for('update')
      const existing =
        original && (await replayAgentMessage(tx, owner, original, startedAt))
      if (existing) return existing
      if (chat?.interactionId) {
        const [row] = await tx
          .select()
          .from(agentInteractions)
          .innerJoin(
            agentConversations,
            eq(agentConversations.id, agentInteractions.conversationId)
          )
          .where(
            and(
              eq(agentInteractions.id, chat.interactionId),
              eq(agentConversations.actorId, owner)
            )
          )
          .for('update')
        if (
          !row ||
          row.agent_conversations.lastMessageAt <= agentContentCutoff(startedAt)
        )
          throw unavailable()
        if (chat.resolvesRequestId) {
          const [originalRequest] = await tx
            .select()
            .from(agentRequestContents)
            .innerJoin(
              agentConversations,
              eq(agentConversations.id, agentRequestContents.conversationId)
            )
            .innerJoin(
              agentRequests,
              eq(agentRequests.id, agentRequestContents.requestId)
            )
            .where(
              and(
                eq(agentConversations.actorId, owner),
                eq(agentRequestContents.requestId, chat.resolvesRequestId)
              )
            )
            .for('update')
          if (
            !originalRequest ||
            originalRequest.agent_conversations.lastMessageAt <=
              agentContentCutoff(startedAt) ||
            !originalRequest.agent_request_contents.result?.interactionChoices?.some(
              (item) => item.id === chat.interactionId
            )
          )
            throw unavailable()
          if (originalRequest.agent_requests.interactionId)
            throw new HttpError(
              409,
              'AGENT_INTERACTION_CHANGED',
              'Lựa chọn đã được ghi nhận.'
            )
          await tx
            .update(agentRequests)
            .set({ interactionId: chat.interactionId })
            .where(eq(agentRequests.id, chat.resolvesRequestId))
        }
        if (
          chat.expectedInteractionVersion &&
          chat.expectedInteractionVersion !== row.agent_interactions.version
        )
          throw new HttpError(
            409,
            'AGENT_INTERACTION_CHANGED',
            'Câu hỏi đang chờ đã thay đổi. Hãy tải lại.'
          )
        previous = row.agent_interactions.status
        if (
          !['awaiting_input', 'awaiting_confirmation', 'failed'].includes(previous)
        )
          throw new HttpError(
            409,
            'AGENT_INTERACTION_CHANGED',
            'Yêu cầu đã đổi trạng thái. Hãy tải lại.'
          )
        interactionId = chat.interactionId
        input.conversationId = row.agent_conversations.id
      }
    }
    let conversationId: string | undefined
    let existingConversation = false
    if (input.actor && (role === 'user' || role === 'verifier')) {
      const actorId = input.actor.id
      if (input.conversationId) {
        const [conversation] = await tx
          .select()
          .from(agentConversations)
          .where(
            and(
              eq(agentConversations.id, input.conversationId),
              eq(agentConversations.actorId, actorId)
            )
          )
          .for('update')
        if (
          !conversation ||
          conversation.lastMessageAt <= agentContentCutoff(startedAt)
        )
          throw new HttpError(
            404,
            'AGENT_CONVERSATION_NOT_FOUND',
            'Hội thoại không khả dụng. Hãy bắt đầu một lượt mới.'
          )
        conversationId = conversation.id
        existingConversation = true
        await tx
          .update(agentConversations)
          .set({
            lastMessageAt: sql`greatest(${agentConversations.lastMessageAt}, ${startedAt.toISOString()}::timestamptz)`,
          })
          .where(eq(agentConversations.id, conversationId))
      } else {
        const [created] = await tx
          .insert(agentConversations)
          .values({ actorId, lastMessageAt: startedAt })
          .returning({ id: agentConversations.id })
        conversationId = created.id
      }
    } else if (input.conversationId) {
      throw new HttpError(
        404,
        'AGENT_CONVERSATION_NOT_FOUND',
        'Hội thoại không khả dụng. Hãy bắt đầu một lượt mới.'
      )
    }
    let history: ChatTurn[] | undefined
    let choiceContext: AgentContext | undefined
    let hasActiveClarification: true | undefined
    if (input.mode && role === 'user' && owner && conversationId) {
      // Ngữ cảnh và câu hỏi còn hiệu lực đọc trước khi ghi request mới, dưới khóa User và khóa phiên.
      const rows = existingConversation
        ? await sessionRows(tx, owner, conversationId, startedAt)
        : []
      if (
        input.mode === 'chat' &&
        existingConversation &&
        (await runningChat(tx, conversationId, startedAt))
      )
        throw new HttpError(
          409,
          'AGENT_MESSAGE_PENDING',
          'Phiên đang xử lý một tin khác. Hãy tải lại rồi gửi tiếp.'
        )
      const active =
        input.mode === 'chat' && !chat?.interactionId
          ? activeClarificationOf(rows)
          : null
      if (active) hasActiveClarification = true
      if (chat?.projectChoice) {
        const { requestId: questionId, projectId } = chat.projectChoice
        if (
          !active ||
          active.requestId !== questionId ||
          !active.choices.some((choice) => choice.id === projectId)
        )
          throw choiceChanged()
        choiceContext = { kind: 'project', projectId }
        if (active.interactionId) {
          const [job] = await tx
            .select({ id: agentInteractions.id })
            .from(agentInteractions)
            .where(
              and(
                eq(agentInteractions.id, active.interactionId),
                eq(agentInteractions.conversationId, conversationId)
              )
            )
            .for('update')
          if (job) interactionId = job.id
        }
      }
      if (input.mode === 'chat' && !chat?.interactionId)
        history = sessionHistory(rows)
    }
    if (input.group && conversationId && role === 'user') {
      if (!interactionId) {
        const [created] = await tx
          .insert(agentInteractions)
          .values({ conversationId, startedAt, updatedAt: startedAt })
          .returning({ id: agentInteractions.id })
        interactionId = created.id
      } else
        await tx
          .update(agentInteractions)
          .set({ status: 'running', updatedAt: startedAt })
          .where(eq(agentInteractions.id, interactionId))
      if (input.mode === 'chat') {
        // Tin chat thường mới đóng các câu hỏi đang chờ thuộc luồng mới trong cùng phiên, giữ nguyên mốc updated_at cũ.
        await tx
          .update(agentInteractions)
          .set({ status: 'expired', version: sql`${agentInteractions.version}+1` })
          .where(
            and(
              eq(agentInteractions.conversationId, conversationId),
              inArray(agentInteractions.status, ['awaiting_input']),
              ne(agentInteractions.id, interactionId),
              sql`exists (select 1 from agent_requests ar join agent_request_contents am on am.request_id=ar.id where ar.interaction_id=${agentInteractions.id} and am.chat_mode='chat')`
            )
          )
      }
    }
    await tx
      .insert(agentRequests)
      .values({ id: requestId, role, startedAt, interactionId })
    if (conversationId) {
      await tx
        .insert(agentRequestContents)
        .values({
          requestId,
          conversationId,
          userMessage: safeHistoryText(input.rawMessage),
          context: choiceContext ?? chat?.context,
          actorId: owner,
          clientMessageId: chat?.clientMessageId,
          inputHash: hash,
          chatMode: input.mode,
        })
    }
    return {
      requestId,
      conversationId,
      interactionId,
      previous,
      history,
      choiceContext,
      hasActiveClarification,
    }
  })
}

export async function finishAgentRequest(
  db: Db, request: TrackRequest, outcome: Exclude<AdminAgentRequestSummary['outcome'], 'running'>,
  reply: string | null, steps: AgentTraceStep[], now = new Date(), result?: AgentChatResult,
  telemetry?: { durationMs: number; errorCode: string | null; guardRuns: import('@gomnang/domain/ai-usage.ts').AiGuardRun[] },
  contextMode?: 'standalone' | 'follow_up',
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
      await tx.update(agentRequestContents).set({
        assistantMessage: safeHistoryText(reply), repliedAt: now, result: snapshot, contextMode,
      }).where(eq(agentRequestContents.requestId, request.requestId))
    }
  })
}
