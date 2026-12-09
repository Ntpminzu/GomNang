import { and, eq, isNotNull, notExists, sql } from 'drizzle-orm'
import { ANONYMOUS_DONOR, publicBillName, type MoneyHistoryItem } from '@gomnang/domain/money.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { auditLog, contributions, files, moneyContributions, needItems, ownerContributionProofs, users } from '../../infrastructure/database/schema.ts'
import { latestProofFileId } from './money-contributions.repository.ts'

function recordedOwnerMoney(exec: Exec) {
  return and(eq(contributions.status, 'confirmed'), isNotNull(contributions.ownerDeclarationKey),
    eq(needItems.projectId, contributions.projectId), eq(needItems.kind, 'money'), eq(needItems.unit, 'VND'),
    notExists(exec.select({ id: moneyContributions.id }).from(moneyContributions)
      .where(and(eq(moneyContributions.id, contributions.id), eq(moneyContributions.projectId, contributions.projectId),
        eq(moneyContributions.status, 'confirmed')))))
}

export async function findOwnerMoneyProof(exec: Exec, id: string) {
  const [proof] = await exec.select({ projectId: contributions.projectId, mime: ownerContributionProofs.mime })
    .from(contributions).innerJoin(needItems, eq(needItems.id, contributions.needItemId))
    .innerJoin(ownerContributionProofs, eq(ownerContributionProofs.contributionId, contributions.id))
    .where(and(eq(contributions.id, id), recordedOwnerMoney(exec)))
  return proof ?? null
}

export async function ownerMoneyProofBytes(exec: Exec, id: string) {
  const [proof] = await exec.select({ data: ownerContributionProofs.data }).from(ownerContributionProofs)
    .where(eq(ownerContributionProofs.contributionId, id))
  return proof?.data ?? null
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
    .leftJoin(files, and(eq(files.id, latestProofFileId(exec)), eq(files.projectId, moneyContributions.projectId),
      eq(files.purpose, 'money_proof_original')))
    .where(and(eq(moneyContributions.projectId, projectId), eq(moneyContributions.status, 'confirmed')))

  const selfDeclared = await exec.select({ id: contributions.id, donorName: users.displayName,
    amountVnd: contributions.quantity, needLabel: needItems.label, at: contributions.createdAt,
    mime: ownerContributionProofs.mime, size: sql<number | null>`octet_length(${ownerContributionProofs.data})`,
  }).from(contributions)
    .innerJoin(needItems, eq(needItems.id, contributions.needItemId))
    .innerJoin(users, eq(users.id, contributions.contributorId))
    .leftJoin(ownerContributionProofs, eq(ownerContributionProofs.contributionId, contributions.id))
    .where(and(eq(contributions.projectId, projectId), recordedOwnerMoney(exec)))

  const result: MoneyHistoryItem[] = bills.map((row) => ({
    id: row.id, donorName: row.anonymous ? ANONYMOUS_DONOR : row.donorName, amountVnd: row.amountVnd,
    needLabel: row.needLabel, confirmedAt: row.confirmedAt?.toISOString() ?? null,
    publicImage: row.publicImage && { ...row.publicImage, name: publicBillName(row.publicImage.mime) },
  }))
  for (const { at, mime, size, ...row } of selfDeclared) {
    result.push({ ...row, source: 'owner_declared', confirmedAt: at.toISOString(),
      publicImage: mime && size ? { id: row.id, name: publicBillName(mime), mime, size } : null })
  }
  return result.sort((a, b) => (b.confirmedAt ?? '').localeCompare(a.confirmedAt ?? '') || a.id.localeCompare(b.id))
}
