import { and, eq } from 'drizzle-orm'
import type { MoneyContributionReceipt, PrivateMoneyContribution } from '@gomnang/domain/money-contributions.ts'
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
  const sameImage = await exec.update(contributionProofs).set({ duplicateImage: true }).where(and(
    eq(contributionProofs.projectId, input.projectId), eq(contributionProofs.sha256, input.sha256),
  )).returning({ id: contributionProofs.id })
  const sameCode = input.transactionCode ? await exec.update(contributionProofs).set({ duplicateTransactionCode: true })
    .where(and(eq(contributionProofs.projectId, input.projectId), eq(contributionProofs.transactionCode, input.transactionCode)))
    .returning({ id: contributionProofs.id }) : []
  await exec.insert(contributionProofs).values({ ...input,
    duplicateImage: sameImage.length > 0, duplicateTransactionCode: sameCode.length > 0,
  })
}

export async function privateMoneyRows(exec: Exec, contributorId: string): Promise<PrivateMoneyContribution[]> {
  const rows = await exec.select({ id: moneyContributions.id, projectId: moneyContributions.projectId,
    needItemId: moneyContributions.needItemId, amountVnd: moneyContributions.amountVnd,
    status: moneyContributions.status, submittedAt: moneyContributions.submittedAt,
  }).from(moneyContributions).where(eq(moneyContributions.contributorId, contributorId))
  return rows.map((row) => ({ ...row, submittedAt: row.submittedAt.toISOString() }))
}
