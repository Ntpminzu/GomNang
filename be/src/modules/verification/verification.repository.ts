import { and, asc, desc, eq, getTableColumns, inArray, isNull } from 'drizzle-orm'
import type { AssessmentResult } from '@gomnang/domain/assess.ts'
import type { ProjectRow, QueueItem, UserRow } from '@gomnang/domain/types.ts'
import type { VerificationDecision, VerificationSubmissionHistory, VerificationSubmissionItem } from '@gomnang/domain/verification.ts'
import { latestAssessment, toSummary, userRef } from '@gomnang/domain/views.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { aiRequests, assessments, projects, verificationDecisions, verificationSubmissions } from '../../infrastructure/database/schema.ts'
import { toProjectRow } from '../projects/projects.mapper.ts'
import { toAssessmentRow } from './verification.mapper.ts'
import { loadChildren } from '../projects/projects.repository.ts'
import { usersById } from '../users/users.repository.ts'
import { visibleAssessmentReferences } from './verification.visibility.ts'

export async function findLatestSubmissionNo(exec: Exec, projectId: string): Promise<number | null> {
  const [latest] = await exec.select({ submissionNo: verificationSubmissions.submissionNo })
    .from(verificationSubmissions).where(eq(verificationSubmissions.projectId, projectId))
    .orderBy(desc(verificationSubmissions.submissionNo)).limit(1)
  return latest?.submissionNo ?? null
}

export async function insertSubmission(
  exec: Exec,
  values: Omit<typeof verificationSubmissions.$inferInsert, 'id' | 'submissionNo' | 'submittedAt' | 'schemaVersion'>,
) {
  // Caller giữ khóa project trong cùng transaction, nên số lần gửi được cấp tuần tự.
  const latest = await findLatestSubmissionNo(exec, values.projectId)
  await exec.insert(verificationSubmissions).values({ ...values, submissionNo: (latest ?? 0) + 1 })
}

export async function insertDecision(exec: Exec, values: Omit<typeof verificationDecisions.$inferInsert, 'id' | 'reviewedAt'>) {
  const [decision] = await exec.insert(verificationDecisions).values(values).returning({
    id: verificationDecisions.id, reviewedAt: verificationDecisions.reviewedAt,
  })
  return decision
}

/** Caller checks access while holding the project lock. */
export async function loadSubmissionHistory(exec: Exec, project: ProjectRow): Promise<VerificationSubmissionHistory> {
  const { ruleAssessment: _ruleAssessment, ...submissionColumns } = getTableColumns(verificationSubmissions)
  const submissions = await exec.select(submissionColumns).from(verificationSubmissions)
    .where(eq(verificationSubmissions.projectId, project.id)).orderBy(desc(verificationSubmissions.submissionNo))
  const decisions = await exec.select().from(verificationDecisions).where(eq(verificationDecisions.projectId, project.id))
  const people = await usersById(exec, [...submissions.map((row) => row.submittedBy), ...decisions.map((row) => row.reviewedBy)])
  const decisionsBySubmission = new Map<number | null, VerificationDecision>()
  for (const row of decisions) {
    decisionsBySubmission.set(row.submissionNo, {
      decision: row.decision, reason: row.reason, reviewedBy: userRef(people, row.reviewedBy), reviewedAt: row.reviewedAt.toISOString(),
    })
  }
  const activeSubmissionNo = project.status === 'pending_verification' ? submissions[0]?.submissionNo ?? null : null
  const items = submissions.map((row): VerificationSubmissionItem => {
    const decision = decisionsBySubmission.get(row.submissionNo) ?? null
    let status: VerificationSubmissionItem['status'] = row.submissionNo === activeSubmissionNo ? 'pending' : 'unknown'
    if (decision) status = decision.decision === 'approve' ? 'approved' : 'rejected'
    return {
      id: row.id, submissionNo: row.submissionNo, submittedAt: row.submittedAt.toISOString(),
      submittedBy: userRef(people, row.submittedBy), schemaVersion: row.schemaVersion, snapshot: row.snapshot, status, decision,
    }
  })
  return {
    items, activeSubmissionNo,
    legacyRejectionReason: items.length === 0 ? project.rejectionReason : null,
    legacyDecision: decisionsBySubmission.get(null) ?? null,
  }
}

export async function listQueue(exec: Exec, viewer: UserRow): Promise<QueueItem[]> {
  const rows = (
    await exec.select().from(projects).where(and(eq(projects.status, 'pending_verification'), isNull(projects.hiddenAt), isNull(projects.deletedAt))).orderBy(asc(projects.updatedAt))
  ).map(toProjectRow)
  if (rows.length === 0) return []

  const ids = rows.map((p) => p.id)
  const children = await loadChildren(exec, ids)
  const assessmentRows = await visibleAssessmentReferences(exec, (await exec.select().from(assessments).where(inArray(assessments.projectId, ids))).map((a) => toAssessmentRow(a)), viewer)
  const userMap = await usersById(exec, rows.map((p) => p.coordinatorId))

  return rows.map((p) => ({
    ...toSummary(p, children.needs, children.contributions, children.confirmedMoney),
    coordinator: userRef(userMap, p.coordinatorId),
    latestAssessment: latestAssessment(assessmentRows, p.id),
  }))
}

export async function insertAssessment(exec: Exec, projectId: string, result: AssessmentResult, source: 'rules' | 'ai' = 'rules', aiRequestId: string | null = null) {
  await exec.insert(assessments).values({ projectId, source, ...result, aiRequestId })
}

/** Một dòng telemetry cho mỗi lần gọi AI (bảng ai_requests); trả id để gắn vào đánh giá. */
export async function insertAiRequest(exec: Exec, values: typeof aiRequests.$inferInsert): Promise<string> {
  const [row] = await exec.insert(aiRequests).values(values).returning({ id: aiRequests.id })
  return row.id
}
