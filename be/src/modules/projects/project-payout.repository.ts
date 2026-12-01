import { and, desc, eq, gt, sql } from 'drizzle-orm'
import type { PayoutInput } from '@gomnang/domain/types.ts'
import { validatePayout } from '@gomnang/domain/validate-project.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { projectChangeRequests, projectPayoutVersions, verificationDecisions, verificationSubmissions } from '../../infrastructure/database/schema.ts'

export function samePayout(current: PayoutInput | null | undefined, candidate: PayoutInput) {
  return current?.bankCode === candidate.bankCode && current.accountName === candidate.accountName &&
    current.accountNumber === candidate.accountNumber
}

export async function latestPayoutVersion(exec: Exec, projectId: string) {
  const [row] = await exec.select({
    version: projectPayoutVersions,
    submissionPayout: sql<PayoutInput | null>`${verificationSubmissions.snapshot}->'payout'`,
    proposed: projectChangeRequests.proposed,
  }).from(projectPayoutVersions)
    .leftJoin(verificationDecisions, and(eq(verificationDecisions.id, projectPayoutVersions.verificationDecisionId),
      eq(verificationDecisions.decision, 'approve')))
    .leftJoin(verificationSubmissions, and(eq(verificationSubmissions.projectId, verificationDecisions.projectId),
      eq(verificationSubmissions.submissionNo, verificationDecisions.submissionNo)))
    .leftJoin(projectChangeRequests, and(eq(projectChangeRequests.id, projectPayoutVersions.changeRequestId),
      eq(projectChangeRequests.status, 'approved')))
    .where(eq(projectPayoutVersions.projectId, projectId))
    .orderBy(desc(projectPayoutVersions.approvedAt), desc(projectPayoutVersions.id)).limit(1)
  return row && samePayout(row.submissionPayout ?? row.proposed?.payout, row.version) ? row.version : null
}

export async function activePayoutChangeDate(exec: Exec, projectId: string) {
  const [row] = await exec.select({ at: projectPayoutVersions.approvedAt }).from(projectPayoutVersions)
    .where(and(eq(projectPayoutVersions.projectId, projectId), eq(projectPayoutVersions.changed, true),
      gt(projectPayoutVersions.approvedAt, sql`clock_timestamp() - interval '720 hours'`)))
    .orderBy(desc(projectPayoutVersions.approvedAt)).limit(1)
  return row?.at.toISOString() ?? null
}

export async function saveInitialApprovedPayout(exec: Exec, projectId: string, submissionNo: number | null,
  verificationDecisionId: string, current: PayoutInput | null | undefined, approvedAt: Date) {
  if (submissionNo === null) return
  const [row] = await exec.select({ payout: sql<unknown>`${verificationSubmissions.snapshot}->'payout'` })
    .from(verificationSubmissions).where(and(eq(verificationSubmissions.projectId, projectId),
      eq(verificationSubmissions.submissionNo, submissionNo)))
  const value = row?.payout as Partial<PayoutInput> | null | undefined
  if (typeof value?.bankCode !== 'string' || typeof value.accountName !== 'string' || typeof value.accountNumber !== 'string') return
  const payout = { bankCode: value.bankCode, accountName: value.accountName, accountNumber: value.accountNumber }
  if (!samePayout(current, payout) || Object.keys(validatePayout(payout)).length) return
  await exec.insert(projectPayoutVersions).values({ projectId, ...payout, verificationDecisionId, approvedAt })
}

export async function saveApprovedPayoutChange(exec: Exec, projectId: string, payout: PayoutInput,
  changeRequestId: string, approvedAt: Date, changed: boolean) {
  await exec.insert(projectPayoutVersions).values({ projectId, ...payout, changeRequestId, approvedAt, changed })
}
