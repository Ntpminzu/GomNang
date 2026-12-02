import { and, eq, isNotNull, isNull, notExists, sql } from 'drizzle-orm'
import { ANONYMOUS_DONOR, type MoneyHistoryItem } from '@gomnang/domain/money.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { auditLog, contributionProofs, contributions, files, moneyContributions, moneyPublicImages, needItems, users } from '../../infrastructure/database/schema.ts'

export async function originalImages(exec: Exec, contributionId: string) {
  return exec.select({ bytes: files.data }).from(contributionProofs)
    .innerJoin(files, eq(files.id, contributionProofs.originalFileId))
    .where(eq(contributionProofs.contributionId, contributionId))
}

export async function discardMoneyDraft(exec: Exec, contributionId: string) {
  const [draft] = await exec.delete(moneyPublicImages)
    .where(and(eq(moneyPublicImages.contributionId, contributionId), isNull(moneyPublicImages.publishedAt)))
    .returning({ id: moneyPublicImages.fileId })
  if (draft) await exec.delete(files).where(and(eq(files.id, draft.id), eq(files.purpose, 'money_proof_redacted')))
}

export async function recordMoneyDraft(exec: Exec, values: typeof moneyPublicImages.$inferInsert) {
  await exec.insert(moneyPublicImages).values(values)
}

export async function publishMoneyDraft(exec: Exec, contributionId: string, fileId: string, ownerId: string) {
  const [file] = await exec.select({ id: files.id }).from(files)
    .where(and(eq(files.id, fileId), eq(files.uploadedBy, ownerId), eq(files.purpose, 'money_proof_redacted')))
  if (!file) return false
  const [published] = await exec.update(moneyPublicImages).set({ publishedAt: sql`clock_timestamp()` })
    .where(and(eq(moneyPublicImages.contributionId, contributionId), eq(moneyPublicImages.fileId, fileId),
      isNull(moneyPublicImages.publishedAt)))
    .returning({ id: moneyPublicImages.fileId })
  return !!published
}

export async function readMoneyHistory(exec: Exec, projectId: string): Promise<MoneyHistoryItem[]> {
  const confirmedAt = sql`coalesce(${moneyContributions.confirmedAt}, (
    select max(${auditLog.at}) from ${auditLog}
    where ${auditLog.projectId} = ${moneyContributions.projectId}
      and ${auditLog.entityId} = ${moneyContributions.id}
      and ${auditLog.entityType} = 'contribution'
      and ${auditLog.fromState} = 'submitted' and ${auditLog.toState} = 'confirmed'
  ))`.mapWith(moneyContributions.confirmedAt)
  const bills = await exec.select({
    id: moneyContributions.id, donorName: users.displayName, anonymous: moneyContributions.anonymous,
    amountVnd: moneyContributions.amountVnd, needLabel: needItems.label, confirmedAt,
    publicImage: { id: files.id, name: files.name, mime: files.mime, size: files.size },
  }).from(moneyContributions)
    .innerJoin(needItems, eq(needItems.id, moneyContributions.needItemId))
    .innerJoin(users, eq(users.id, moneyContributions.contributorId))
    .leftJoin(moneyPublicImages, and(eq(moneyPublicImages.contributionId, moneyContributions.id), isNotNull(moneyPublicImages.publishedAt)))
    .leftJoin(files, and(eq(files.id, moneyPublicImages.fileId), eq(files.purpose, 'money_proof_redacted')))
    .where(and(eq(moneyContributions.projectId, projectId), eq(moneyContributions.status, 'confirmed')))

  const selfDeclared = await exec.select({ id: contributions.id, donorName: users.displayName,
    amountVnd: contributions.quantity, needLabel: needItems.label, at: contributions.createdAt,
  }).from(contributions)
    .innerJoin(needItems, eq(needItems.id, contributions.needItemId))
    .innerJoin(users, eq(users.id, contributions.contributorId))
    .where(and(eq(contributions.projectId, projectId), eq(contributions.status, 'confirmed'), isNotNull(contributions.ownerDeclarationKey),
      eq(needItems.kind, 'money'), eq(needItems.unit, 'VND'),
      notExists(exec.select({ id: moneyContributions.id }).from(moneyContributions)
        .where(and(eq(moneyContributions.id, contributions.id), eq(moneyContributions.projectId, projectId),
          eq(moneyContributions.status, 'confirmed'))))))

  const result: MoneyHistoryItem[] = bills.flatMap((row) => row.confirmedAt ? [{
    id: row.id, donorName: row.anonymous ? ANONYMOUS_DONOR : row.donorName, amountVnd: row.amountVnd,
    needLabel: row.needLabel, confirmedAt: row.confirmedAt.toISOString(), publicImage: row.publicImage,
  }] : [])
  for (const { at, ...row } of selfDeclared)
    result.push({ ...row, source: 'owner_declared', confirmedAt: at.toISOString(), publicImage: null })
  return result.sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt) || a.id.localeCompare(b.id))
}
