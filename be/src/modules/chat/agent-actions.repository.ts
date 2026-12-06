import { and, eq, gt } from 'drizzle-orm'
import type { AgentActionDraft, AgentActionReceipt } from '@gomnang/domain/agent.ts'
import type { Tx } from '../../infrastructure/database/client.ts'
import { agentActionDrafts } from '../../infrastructure/database/schema.ts'

export type DraftRow = typeof agentActionDrafts.$inferSelect

export async function lockDraft(tx: Tx, id: string, actorId: string) {
  const [row] = await tx.select().from(agentActionDrafts)
    .where(and(eq(agentActionDrafts.id, id), eq(agentActionDrafts.actorId, actorId))).for('update')
  return row
}

export function activeDrafts(tx: Tx, actorId: string, type: AgentActionDraft['type'], now: Date) {
  return tx.select().from(agentActionDrafts).where(and(
    eq(agentActionDrafts.actorId, actorId), eq(agentActionDrafts.type, type), eq(agentActionDrafts.status, 'pending'),
    gt(agentActionDrafts.expiresAt, now),
  )).orderBy(agentActionDrafts.id).for('update')
}

export async function insertDraft(tx: Tx, actorId: string, payload: AgentActionDraft, createdAt: Date, interactionId?: string) {
  await tx.insert(agentActionDrafts).values({
    id: payload.id, actorId, interactionId, type: payload.type, payload, version: payload.version, createdAt,
    expiresAt: new Date(payload.expiresAt),
  })
}

export async function updateDraft(tx: Tx, id: string, payload: AgentActionDraft) {
  await tx.update(agentActionDrafts).set({ payload, version: payload.version }).where(eq(agentActionDrafts.id, id))
}

export async function cancelDraft(tx: Tx, id: string) {
  await tx.update(agentActionDrafts).set({ status: 'cancelled', payload: null }).where(eq(agentActionDrafts.id, id))
}

export async function recordReceipt(tx: Tx, id: string, receipt: AgentActionReceipt) {
  await tx.update(agentActionDrafts).set({
    status: 'confirmed', confirmedAt: new Date(receipt.confirmedAt), receipt, payload: null,
  }).where(eq(agentActionDrafts.id, id))
}
