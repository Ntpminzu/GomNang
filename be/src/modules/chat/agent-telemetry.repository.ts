import { randomUUID } from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import type { AdminAgentRequestDetail, AdminAgentRequestSummary } from '@gomnang/domain/agent.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import { agentConversations, agentRequestContents, agentRequests, agentRequestSteps } from '../../infrastructure/database/schema.ts'

const CONTENT_TTL_MS = 90 * 86_400_000
export const agentContentCutoff = (now: Date): Date => new Date(now.getTime() - CONTENT_TTL_MS)

type TrackRequest = { requestId: string; conversationId?: string }
export type AgentTraceStep = AdminAgentRequestDetail['steps'][number]

export async function beginAgentRequest(db: Db, input: {
  actor: UserRow | null; rawMessage: string; conversationId?: string
}, startedAt = new Date()): Promise<TrackRequest> {
  const role = input.actor?.role ?? 'guest'
  const requestId = randomUUID()
  return db.transaction(async tx => {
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
    await tx.insert(agentRequests).values({ id: requestId, role, startedAt })
    if (conversationId) {
      await tx.insert(agentRequestContents).values({ requestId, conversationId, userMessage: input.rawMessage })
    }
    return { requestId, conversationId }
  })
}

export async function finishAgentRequest(
  db: Db, request: TrackRequest, outcome: Exclude<AdminAgentRequestSummary['outcome'], 'running'>,
  reply: string | null, steps: AgentTraceStep[], now = new Date(),
) {
  await db.transaction(async tx => {
    const [updated] = await tx.update(agentRequests).set({
      outcome, toolCount: steps.filter(step => step.status !== 'denied').length,
    }).where(and(eq(agentRequests.id, request.requestId), eq(agentRequests.outcome, 'running')))
      .returning({ id: agentRequests.id })
    if (!updated) return
    if (steps.length) await tx.insert(agentRequestSteps).values({ requestId: request.requestId, steps })
    if (reply !== null && request.conversationId) {
      await tx.update(agentConversations)
        .set({ lastMessageAt: sql`greatest(${agentConversations.lastMessageAt}, ${now.toISOString()}::timestamptz)` })
        .where(eq(agentConversations.id, request.conversationId))
      await tx.update(agentRequestContents).set({ assistantMessage: reply }).where(eq(agentRequestContents.requestId, request.requestId))
    }
  })
}
