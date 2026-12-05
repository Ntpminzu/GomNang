import { and, eq, inArray, isNotNull, lte } from 'drizzle-orm'
import type { Db } from '../../infrastructure/database/client.ts'
import { agentInteractions, agentActionDrafts, agentConversations, agentRequestContents, chatRequestContents } from '../../infrastructure/database/schema.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import { agentContentCutoff, retentionDays } from './agent-history.repository.ts'

const DAY_MS = 86_400_000

export function chatContentExpiry(startedAt: Date) {
  return new Date(startedAt.getTime() + retentionDays * DAY_MS)
}

export async function purgeExpiredChatContent(db: Db, now = new Date()) {
  const rows = await db.delete(chatRequestContents).where(lte(chatRequestContents.expiresAt, now))
    .returning({ requestId: chatRequestContents.requestId })
  return rows.length
}

export async function purgeExpiredAgentContent(db: Db, now = new Date()) {
  return db.transaction(async tx => {
    const conversations = await tx.select({ id: agentConversations.id }).from(agentConversations)
      .where(lte(agentConversations.lastMessageAt, agentContentCutoff(now))).for('update')
    const cutoff = new Date(now.getTime() - DAY_MS)
    await tx.update(agentActionDrafts).set({ receipt: null }).where(and(
      eq(agentActionDrafts.status, 'confirmed'), isNotNull(agentActionDrafts.receipt), lte(agentActionDrafts.confirmedAt, cutoff),
    ))
    await tx.delete(agentActionDrafts).where(and(eq(agentActionDrafts.status, 'pending'), lte(agentActionDrafts.expiresAt, cutoff)))
    if (!conversations.length) return 0
    const ids = conversations.map(conversation => conversation.id)
    await tx.update(agentInteractions).set({ status: 'expired' }).where(and(inArray(agentInteractions.conversationId, ids), inArray(agentInteractions.status, ['running', 'awaiting_input', 'awaiting_confirmation', 'failed'])))
    const removed = await tx.delete(agentRequestContents).where(inArray(agentRequestContents.conversationId, ids))
      .returning({ id: agentRequestContents.requestId })
    await tx.delete(agentConversations).where(inArray(agentConversations.id, ids))
    log('info', 'expired agent conversations purged', { conversations: ids.length, requestContents: removed.length })
    return removed.length
  })
}

export function scheduleChatContentPurge(db: Db) {
  let active: Promise<void> | undefined
  const tick = () => {
    if (active) return
    active = Promise.all([purgeExpiredChatContent(db), purgeExpiredAgentContent(db)])
      .then(([deleted, agentDeleted]) => log('info', 'expired chat content purged', { deleted, agentDeleted }))
      .catch(() => log('error', 'chat content purge failed', { code: 'CHAT_CONTENT_PURGE_FAILED' }))
      .finally(() => { active = undefined })
  }
  const timer = setInterval(tick, DAY_MS)
  timer.unref()
  tick()
  return async () => {
    clearInterval(timer)
    await active
  }
}
