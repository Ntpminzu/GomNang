import { and, asc, count, desc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { OPEN_MONEY_CONTRIBUTION_STATUSES, type MoneyContributionReceipt, type MoneyContributionStatus, type PrivateMoneyContribution } from '@gomnang/domain/money-contributions.ts'
import type { MoneyContribution } from '@gomnang/domain/money.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { contributionProofs, contributions, files, moneyContributions, needItems, projects, users } from '../../infrastructure/database/schema.ts'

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
export async function insertProof(exec: Exec, input: typeof contributionProofs.$inferInsert) {
  const duplicateImage = await flagMatchingProofs(exec, input, eq(contributionProofs.sha256, input.sha256), 'duplicateImage')
  const duplicateTransactionCode = input.transactionCode ? await flagMatchingProofs(exec, input,
    eq(contributionProofs.transactionCode, input.transactionCode), 'duplicateTransactionCode') : false
  await exec.insert(contributionProofs).values({ ...input, duplicateImage, duplicateTransactionCode })
}

async function flagMatchingProofs(exec: Exec, input: Pick<typeof contributionProofs.$inferInsert, 'projectId' | 'contributionId'>,
  match: SQL, flag: 'duplicateImage' | 'duplicateTransactionCode') {
  const criteria = and(eq(contributionProofs.projectId, input.projectId), ne(contributionProofs.contributionId, input.contributionId), match)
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

export async function submittedMoneyCounts(exec: Exec, projectIds: string[], coordinatorId: string) {
  if (!projectIds.length) return new Map<string, number>()
  const rows = await exec.select({ projectId: moneyContributions.projectId, total: count() })
    .from(moneyContributions).where(and(
      inArray(moneyContributions.projectId, projectIds), eq(moneyContributions.status, 'submitted'),
      ne(moneyContributions.contributorId, coordinatorId),
    )).groupBy(moneyContributions.projectId)
  return new Map(rows.map((row) => [row.projectId, row.total]))
}

export async function findMoneyContribution(exec: Exec, id: string) {
  const [row] = await exec.select().from(moneyContributions).where(eq(moneyContributions.id, id)).limit(1)
  return row ?? null
}

export function listMoneyForOwner(exec: Exec, projectId: string, statuses: MoneyContributionStatus[], contributionId?: string) {
  return listMoney(exec, { projectId, statuses }, contributionId)
}

export function listMoneyForDonor(exec: Exec, contributorId: string, contributionId?: string) {
  return listMoney(exec, { contributorId }, contributionId)
}

async function listMoney(exec: Exec, scope: { projectId: string; statuses: MoneyContributionStatus[] } | { contributorId: string },
  contributionId?: string): Promise<MoneyContribution[]> {
  const ownerView = 'projectId' in scope
  const scopeFilter = ownerView
    ? and(eq(moneyContributions.projectId, scope.projectId), inArray(moneyContributions.status, scope.statuses))
    : eq(moneyContributions.contributorId, scope.contributorId)
  const rows = await exec.select({ money: moneyContributions, projectName: projects.name,
    needLabel: needItems.label, contributorName: users.displayName,
  }).from(moneyContributions)
    .innerJoin(projects, eq(projects.id, moneyContributions.projectId))
    .innerJoin(needItems, eq(needItems.id, moneyContributions.needItemId))
    .innerJoin(users, eq(users.id, moneyContributions.contributorId))
    .where(and(isNull(projects.deletedAt), scopeFilter,
      contributionId ? eq(moneyContributions.id, contributionId) : undefined))
    .orderBy(ownerView ? asc(moneyContributions.submittedAt) : desc(moneyContributions.submittedAt), asc(moneyContributions.id))
  if (!rows.length) return []

  const proofs = await exec.select({ proof: contributionProofs,
    image: { id: files.id, name: files.name, mime: files.mime, size: files.size },
  }).from(contributionProofs).innerJoin(files, eq(files.id, contributionProofs.originalFileId))
    .where(inArray(contributionProofs.contributionId, rows.map(({ money }) => money.id)))
    .orderBy(asc(contributionProofs.submissionNo))
  const proofsByContribution = new Map<string, typeof proofs>()
  for (const entry of proofs) {
    const id = entry.proof.contributionId
    const group = proofsByContribution.get(id)
    if (group) group.push(entry)
    else proofsByContribution.set(id, [entry])
  }

  return rows.map(({ money, projectName, needLabel, contributorName }) => {
    const entries = proofsByContribution.get(money.id) ?? []
    const lastProof = entries.at(-1)?.proof
    return {
      id: money.id, projectId: money.projectId, projectName, needItemId: money.needItemId, needLabel,
      amountVnd: money.amountVnd, anonymous: money.anonymous, status: money.status, reason: money.reason,
      contributor: { id: money.contributorId, name: contributorName },
      proofs: entries.map(({ proof, image }) => ({
        submissionNo: proof.submissionNo, submittedAt: proof.submittedAt.toISOString(),
        transactionCode: proof.transactionCode, transferTime: proof.transferTime?.toISOString() ?? null, image,
      })),
      createdAt: money.submittedAt.toISOString(), decidedAt: (money.lastActionAt ?? money.confirmedAt)?.toISOString() ?? null,
      duplicate: ownerView && lastProof ? { image: lastProof.duplicateImage, transactionCode: lastProof.duplicateTransactionCode } : null,
    }
  })
}

export async function setMoneyConfirmed(exec: Exec, id: string, projectId: string, actorId: string) {
  const [changed] = await exec.update(moneyContributions)
    .set({ status: 'confirmed', confirmedBy: actorId, confirmedAt: sql`clock_timestamp()`, reason: null, lastActionAt: null })
    .where(and(eq(moneyContributions.id, id), eq(moneyContributions.projectId, projectId), eq(moneyContributions.status, 'submitted')))
    .returning({ id: moneyContributions.id })
  return !!changed
}

export async function setMoneyAction(exec: Exec, row: MoneyRow, status: Exclude<MoneyContributionStatus, 'confirmed'>, reason: string | null) {
  const [changed] = await exec.update(moneyContributions)
    .set({ status, reason, lastActionAt: status === 'submitted' ? null : sql`clock_timestamp()` })
    .where(and(eq(moneyContributions.id, row.id), eq(moneyContributions.projectId, row.projectId), eq(moneyContributions.status, row.status)))
    .returning({ id: moneyContributions.id })
  return !!changed
}

/** Correlated with the money_contributions row joined by the caller. */
export function latestProofFileId(exec: Exec) {
  const proof = alias(contributionProofs, 'latest_proof')
  const latest = exec.select({ id: proof.originalFileId }).from(proof)
    .where(and(eq(proof.projectId, moneyContributions.projectId), eq(proof.contributionId, moneyContributions.id)))
    .orderBy(desc(proof.submissionNo)).limit(1)
  return sql<string | null>`(${latest})`
}

export async function latestProofNumber(exec: Exec, contributionId: string) {
  const [latest] = await exec.select({ number: contributionProofs.submissionNo }).from(contributionProofs)
    .where(eq(contributionProofs.contributionId, contributionId)).orderBy(desc(contributionProofs.submissionNo)).limit(1)
  return latest?.number ?? 0
}

export async function confirmedMoneyByNeed(exec: Exec, scope: { projectIds: string[] } | { needId: string }): Promise<Map<string, number>> {
  if ('projectIds' in scope && !scope.projectIds.length) return new Map()
  const scopeFilter = 'projectIds' in scope ? inArray(moneyContributions.projectId, scope.projectIds) : eq(moneyContributions.needItemId, scope.needId)
  const rows = await exec.select({ needItemId: moneyContributions.needItemId, total: sql<string>`sum(${moneyContributions.amountVnd})::text` })
    .from(moneyContributions).where(and(scopeFilter, eq(moneyContributions.status, 'confirmed'))).groupBy(moneyContributions.needItemId)
  return new Map(rows.map(({ needItemId, total }) => [needItemId, Number(total)]))
}

/** Evaluate both serialized totals before converting a new aggregate to a JavaScript number. */
export async function fitsMoneyConfirmationTotal(exec: Exec, money: Pick<MoneyRow, 'projectId' | 'needItemId' | 'amountVnd'>,
  { alreadyCommitted = false } = {}) {
  const [bills] = await exec.select({
    project: sql<string>`coalesce(sum(${moneyContributions.amountVnd}), 0)::text`,
    need: sql<string>`coalesce(sum(${moneyContributions.amountVnd}) filter (where ${moneyContributions.needItemId} = ${money.needItemId}), 0)::text`,
  }).from(moneyContributions).where(and(eq(moneyContributions.projectId, money.projectId), eq(moneyContributions.status, 'confirmed')))
  const [legacy] = await exec.select({
    project: sql<string>`coalesce(sum(${contributions.quantity}) filter (where ${contributions.status} = 'confirmed'), 0)::text`,
    need: sql<string>`coalesce(sum(${contributions.quantity}) filter (where ${contributions.needItemId} = ${money.needItemId}
      and ${contributions.status} in ('committed', 'delivered', 'confirmed')), 0)::text`,
  }).from(contributions).innerJoin(needItems, eq(needItems.id, contributions.needItemId))
    .where(and(eq(contributions.projectId, money.projectId), eq(needItems.kind, 'money'), eq(needItems.unit, 'VND')))
  const amount = BigInt(money.amountVnd)
  const addsToCommitted = alreadyCommitted ? 0n : amount
  const max = BigInt(Number.MAX_SAFE_INTEGER)
  return BigInt(bills.project) + BigInt(legacy.project) + amount <= max &&
    BigInt(bills.need) + BigInt(legacy.need) + addsToCommitted <= max
}
