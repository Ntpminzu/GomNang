import { and, eq } from 'drizzle-orm'
import type { ContributionRow, ContributionStatus, NeedItem, NeedRow } from '@gomnang/domain/types.ts'
import { toNeedItems } from '@gomnang/domain/views.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { contributions, needItems } from '../../infrastructure/database/schema.ts'
import { toNeedRow } from '../projects/projects.mapper.ts'
import { toContributionRow } from './contributions.mapper.ts'
import { confirmedMoneyByNeed } from './money-contributions.repository.ts'

export async function findNeed(exec: Exec, id: string): Promise<NeedRow | null> {
  const [row] = await exec.select().from(needItems).where(eq(needItems.id, id))
  return row ? toNeedRow(row) : null
}

export async function lockNeedWithTotals(exec: Exec, needId: string, projectId: string): Promise<{ need: NeedRow; totals: NeedItem } | null> {
  const [row] = await exec.select().from(needItems).where(and(eq(needItems.id, needId), eq(needItems.projectId, projectId))).for('update')
  if (!row) return null
  const need = toNeedRow(row)
  const rows = await exec.select().from(contributions).where(eq(contributions.needItemId, needId))
  const confirmedMoney = need.kind === 'money' ? await confirmedMoneyByNeed(exec, { needId }) : undefined
  const [totals] = toNeedItems([need], rows.map(toContributionRow), confirmedMoney)
  return { need, totals }
}

export async function insertContribution(
  exec: Exec,
  values: { projectId: string; needItemId: string; contributorId: string; quantity: number },
): Promise<string> {
  const [row] = await exec
    .insert(contributions)
    .values({ ...values, status: 'committed' })
    .returning({ id: contributions.id })
  return row.id
}

export async function findContribution(exec: Exec, id: string, opts: { lock?: boolean } = {}): Promise<ContributionRow | null> {
  const query = exec.select().from(contributions).where(eq(contributions.id, id))
  const [row] = opts.lock ? await query.for('update') : await query
  return row ? toContributionRow(row) : null
}

export async function setContributionStatus(exec: Exec, id: string, expected: ContributionStatus, status: ContributionStatus) {
  const [changed] = await exec.update(contributions).set({ status, updatedAt: new Date() })
    .where(and(eq(contributions.id, id), eq(contributions.status, expected)))
    .returning({ id: contributions.id })
  return !!changed
}
