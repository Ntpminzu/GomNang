import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import type { AssessmentResult } from '@gomnang/domain/assess.ts'
import type { AssessmentRow, AuditRow, ContributionRow, ContributionStatus, NeedItem, NeedRow, ProjectDetail, ProjectInput, ProjectRow, ProjectStatus, ProjectSummary, QueueItem, UserRow } from '@gomnang/domain/types.ts'
import { latestAssessment, toDetail, toNeedItems, toSummary, userRef } from '@gomnang/domain/views.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { aiRequests, assessments, auditLog, contributions, needItems, projects, users } from '../../infrastructure/database/schema.ts'
import { toUserRow } from '../users/users.mapper.ts'
import { toProjectRow } from '../projects/projects.mapper.ts'
import { toNeedRow } from '../projects/projects.mapper.ts'
import { toContributionRow } from '../contributions/contributions.mapper.ts'
import { toAuditRow } from '../../infrastructure/audit/audit.mapper.ts'
import { toAssessmentRow } from '../verification/verification.mapper.ts'

import { loadChildren } from '../projects/projects.repository.ts'
import { usersById } from '../users/users.repository.ts'
import { verificationSubmissions } from '../../infrastructure/database/schema.ts'
import { visibleAssessmentReferences } from './verification.visibility.ts'

export async function insertSubmission(
  exec: Exec,
  values: Omit<typeof verificationSubmissions.$inferInsert, 'id' | 'submissionNo' | 'submittedAt' | 'schemaVersion'>,
) {
  // Caller giữ khóa project trong cùng transaction, nên số lần gửi được cấp tuần tự.
  const [last] = await exec.select({ value: sql<number>`coalesce(max(${verificationSubmissions.submissionNo}), 0)::integer` })
    .from(verificationSubmissions).where(eq(verificationSubmissions.projectId, values.projectId))
  await exec.insert(verificationSubmissions).values({ ...values, submissionNo: last.value + 1 })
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
    ...toSummary(p, children.needs, children.contributions),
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
