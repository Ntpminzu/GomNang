import { and, eq } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { ExpenseRow, FileMeta } from '@gomnang/domain/types.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { contributionProofs, expenses, files, moneyContributions, moneyPublicImages, projectUpdates } from '../../infrastructure/database/schema.ts'
import { latestProofFileId } from '../contributions/money-contributions.repository.ts'
import { toExpenseRow } from './transparency.mapper.ts'

export async function insertUpdate(exec: Exec, values: { projectId: string; authorId: string; body: string }): Promise<string> {
  const [row] = await exec.insert(projectUpdates).values(values).returning({ id: projectUpdates.id })
  return row.id
}

export async function insertExpense(
  exec: Exec,
  values: {
    projectId: string
    needItemId: string
    amount: number
    description: string
    receiptFileId: string
    recordedBy: string
  },
): Promise<string> {
  const [row] = await exec.insert(expenses).values({ ...values, status: 'approved' }).returning({ id: expenses.id })
  return row.id
}

export async function insertFile(
  exec: Exec,
  values: typeof files.$inferInsert,
): Promise<FileMeta> {
  const [row] = await exec.insert(files).values(values).returning({ id: files.id, name: files.name, mime: files.mime, size: files.size })
  return row
}

/** Thông tin file (không kèm nội dung) và trạng thái khoản chi đang gắn nó; null nếu chưa gắn. */
export async function findFile(exec: Exec, id: string) {
  const redactedContribution = alias(moneyContributions, 'redacted_contribution')
  const [row] = await exec
    .select({
      id: files.id,
      projectId: files.projectId,
      uploadedBy: files.uploadedBy,
      name: files.name,
      mime: files.mime,
      size: files.size,
      purpose: files.purpose,
      proofStatus: moneyContributions.status,
      latestProofFileId: latestProofFileId(exec),
      proofContributorId: moneyContributions.contributorId,
      redactedStatus: redactedContribution.status,
      expenseStatus: expenses.status,
      expenseProjectId: expenses.projectId,
    })
    .from(files)
    .leftJoin(expenses, eq(expenses.receiptFileId, files.id))
    .leftJoin(contributionProofs, and(eq(contributionProofs.originalFileId, files.id), eq(contributionProofs.projectId, files.projectId)))
    .leftJoin(moneyContributions, and(eq(moneyContributions.id, contributionProofs.contributionId), eq(moneyContributions.projectId, files.projectId)))
    .leftJoin(moneyPublicImages, eq(moneyPublicImages.fileId, files.id))
    .leftJoin(redactedContribution, eq(redactedContribution.id, moneyPublicImages.contributionId))
    .where(eq(files.id, id))
  return row ?? null
}

export async function fileData(exec: Exec, id: string): Promise<Uint8Array> {
  const [row] = await exec.select({ data: files.data }).from(files).where(eq(files.id, id))
  return row.data
}

export async function findExpense(exec: Exec, id: string, opts: { lock?: boolean } = {}): Promise<ExpenseRow | null> {
  const query = exec.select().from(expenses).where(eq(expenses.id, id))
  const [row] = opts.lock ? await query.for('update') : await query
  return row ? toExpenseRow(row) : null
}

export async function setExpenseReview(exec: Exec, id: string, status: 'approved' | 'rejected', reviewedBy: string, reviewReason: string | null) {
  await exec.update(expenses).set({ status, reviewedBy, reviewReason, updatedAt: new Date() }).where(eq(expenses.id, id))
}
