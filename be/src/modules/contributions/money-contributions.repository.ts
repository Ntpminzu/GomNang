import { and, count, eq, inArray, type SQL } from 'drizzle-orm'
import { OPEN_MONEY_CONTRIBUTION_STATUSES, type MoneyContributionReceipt, type PrivateMoneyContribution } from '@gomnang/domain/money-contributions.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { contributionProofs, moneyContributions } from '../../infrastructure/database/schema.ts'

type MoneyRow = typeof moneyContributions.$inferSelect

export async function findExistingDeclaration(exec: Exec, projectId: string, contributorId: string, key: string) {
  const [row] = await exec.select().from(moneyContributions).where(and(eq(moneyContributions.projectId, projectId),
    eq(moneyContributions.contributorId, contributorId), eq(moneyContributions.idempotencyKey, key)))
  return row ?? null
}

export async function insertDeclaration(exec: Exec, input: typeof moneyContributions.$inferInsert) {
  const [row] = await exec.insert(moneyContributions).values(input).returning()
  return row
}

export function firstReceipt(row: MoneyRow): MoneyContributionReceipt {
  return { id: row.id, needItemId: row.needItemId, amountVnd: row.amountVnd, anonymous: row.anonymous,
    status: 'submitted', submissionNo: 1, submittedAt: row.submittedAt.toISOString() }
}

// Caller holds the project lock. Mark both matching rows and the new receipt for the owner's queue.
export async function insertFirstProof(exec: Exec, input: typeof contributionProofs.$inferInsert) {
  const duplicateImage = await flagMatchingProofs(exec, input.projectId, eq(contributionProofs.sha256, input.sha256), 'duplicateImage')
  const duplicateTransactionCode = input.transactionCode ? await flagMatchingProofs(exec, input.projectId,
    eq(contributionProofs.transactionCode, input.transactionCode), 'duplicateTransactionCode') : false
  await exec.insert(contributionProofs).values({ ...input, duplicateImage, duplicateTransactionCode })
}

async function flagMatchingProofs(exec: Exec, projectId: string, match: SQL, flag: 'duplicateImage' | 'duplicateTransactionCode') {
  const criteria = and(eq(contributionProofs.projectId, projectId), match)
  const [found] = await exec.select({ id: contributionProofs.id }).from(contributionProofs).where(criteria).limit(1)
  if (!found) return false
  await exec.update(contributionProofs).set({ [flag]: true }).where(and(criteria, eq(contributionProofs[flag], false)))
  return true
}

export async function privateMoneyRows(exec: Exec, contributorId: string): Promise<PrivateMoneyContribution[]> {
  const rows = await exec.select({ id: moneyContributions.id, projectId: moneyContributions.projectId,
    needItemId: moneyContributions.needItemId, amountVnd: moneyContributions.amountVnd,
    status: moneyContributions.status, submittedAt: moneyContributions.submittedAt,
  }).from(moneyContributions).where(eq(moneyContributions.contributorId, contributorId))
  return rows.map((row) => ({ ...row, submittedAt: row.submittedAt.toISOString() }))
}

export async function pendingMoneyCounts(exec: Exec, projectIds: string[]) {
  if (!projectIds.length) return new Map<string, number>()
  const rows = await exec.select({ projectId: moneyContributions.projectId, total: count() })
    .from(moneyContributions).where(and(
      inArray(moneyContributions.projectId, projectIds), inArray(moneyContributions.status, [...OPEN_MONEY_CONTRIBUTION_STATUSES]),
    )).groupBy(moneyContributions.projectId)
  return new Map(rows.map((row) => [row.projectId, row.total]))
}
