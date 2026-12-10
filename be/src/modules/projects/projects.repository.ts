import { and, asc, desc, eq, inArray, isNull, ne, notExists } from 'drizzle-orm'
import type { AssessmentResult } from '@gomnang/domain/assess.ts'
import { readProjectAddress } from '@gomnang/domain/project-address.ts'
import { PUBLIC_PROJECT_STATUSES, type AssessmentRow, type AuditRow, type ContributionRow, type ContributionStatus, type ExpenseRow, type NeedItem, type NeedRow, type ProjectDetail, type ProjectDetailData, type ProjectInput, type ProjectRow, type ProjectStatus, type ProjectSummary, type QueueItem, type UserRow } from '@gomnang/domain/types.ts'
import { latestAssessment, toDetail, toNeedItems, toSummary, userRef } from '@gomnang/domain/views.ts'
import { canViewProject } from '@gomnang/domain/rules.ts'
import { projectDetailForViewer } from '@gomnang/domain/project-visibility.ts'
import type { ProjectDetailContext } from '@gomnang/domain/project-permissions.ts'
import { toPublicSummaries } from '@gomnang/domain/views.ts'
import { publicProjectCondition } from './projects.public.ts'
import { visibleAssessmentReferences } from '../verification/verification.visibility.ts'
import { confirmedMoneyByNeed, pendingMoneyCounts } from '../contributions/money-contributions.repository.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { aiRequests, assessments, auditLog, contributionProofs, contributions, expenses, files, moneyPublicImages, needItems, projectUpdates, projects, users } from '../../infrastructure/database/schema.ts'
import { toExpenseRow, toUpdateRow } from '../transparency/transparency.mapper.ts'
import { toUserRow } from '../users/users.mapper.ts'
import { toProjectRow } from '../projects/projects.mapper.ts'
import { toNeedRow } from '../projects/projects.mapper.ts'
import { toContributionRow } from '../contributions/contributions.mapper.ts'
import { toAuditRow } from '../../infrastructure/audit/audit.mapper.ts'
import { toAssessmentRow } from '../verification/verification.mapper.ts'

import { usersById } from '../users/users.repository.ts'
const projectContent = (input: ProjectInput) => ({
  name: input.name,
  goal: input.goal,
  beneficiaryGroup: input.beneficiaryGroup,
  location: input.location,
  wardCode: input.address?.wardCode ?? null,
  addressDetail: input.address?.detail ?? null,
  startDate: input.startDate,
  endDate: input.endDate,
  payout: input.needItems.some((need) => need.kind === 'money') ? input.payout ?? null : null,
})

/** Dự án đã xoá mềm coi như không tồn tại: mọi đường đọc/sửa đi qua đây đều nhận 404. */
export async function findProject(exec: Exec, id: string, opts: { lock?: boolean } = {}): Promise<ProjectRow | null> {
  const query = exec.select().from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt)))
  const [row] = opts.lock ? await query.for('update') : await query
  return row ? toProjectRow(row) : null
}

export async function loadChildren(exec: Exec, projectIds: string[]) {
  if (projectIds.length === 0) return { needs: [] as NeedRow[], contributions: [] as ContributionRow[], confirmedMoney: new Map<string, number>() }
  const needRows = await exec.select().from(needItems).where(inArray(needItems.projectId, projectIds)).orderBy(asc(needItems.position))
  const contributionRows = await exec.select().from(contributions).where(inArray(contributions.projectId, projectIds))
  const confirmedMoney = await confirmedMoneyByNeed(exec, { projectIds })
  return { needs: needRows.map(toNeedRow), contributions: contributionRows.map(toContributionRow), confirmedMoney }
}

export async function listExpenses(exec: Exec, projectId: string): Promise<ExpenseRow[]> {
  return (await exec.select().from(expenses).where(eq(expenses.projectId, projectId)).orderBy(asc(expenses.createdAt))).map(toExpenseRow)
}

export async function loadDetail(exec: Exec, id: string, viewer?: UserRow | null): Promise<ProjectDetailData | null> {
  const project = await findProject(exec, id)
  if (!project || (viewer !== undefined && !canViewProject(project, viewer))) return null

  const { needs, contributions: contributionRows, confirmedMoney } = await loadChildren(exec, [id])
  const auditRows = (await exec.select().from(auditLog).where(eq(auditLog.projectId, id)).orderBy(asc(auditLog.at))).map(toAuditRow)
  const assessmentRows = (
    await exec.select().from(assessments).leftJoin(aiRequests, eq(assessments.aiRequestId, aiRequests.id)).where(eq(assessments.projectId, id))
  ).map((r) => toAssessmentRow(r.assessments, r.ai_requests))
  const updateRows = (await exec.select().from(projectUpdates).where(eq(projectUpdates.projectId, id))).map(toUpdateRow)
  const expenseRows = await listExpenses(exec, id)
  const receiptIds = expenseRows.flatMap((e) => (e.receiptFileId ? [e.receiptFileId] : []))
  const receipts = receiptIds.length
    ? await exec.select({ id: files.id, name: files.name, mime: files.mime, size: files.size }).from(files)
      .where(and(inArray(files.id, receiptIds), eq(files.projectId, project.id), eq(files.purpose, 'expense_receipt'),
        notExists(exec.select({ id: contributionProofs.id }).from(contributionProofs).where(eq(contributionProofs.originalFileId, files.id))),
        notExists(exec.select({ id: moneyPublicImages.fileId }).from(moneyPublicImages).where(eq(moneyPublicImages.fileId, files.id)))))
    : []

  const userMap = await usersById(exec, [
    project.coordinatorId,
    ...(project.treasurerId ? [project.treasurerId] : []),
    ...contributionRows.map((c) => c.contributorId),
    ...auditRows.map((a) => a.actorId),
    ...updateRows.map((u) => u.authorId),
    ...expenseRows.flatMap((e) => (e.reviewedBy ? [e.recordedBy, e.reviewedBy] : [e.recordedBy])),
  ])

  return toDetail({
    project,
    needs,
    contributions: contributionRows,
    confirmedMoney,
    audit: auditRows,
    assessments: await visibleAssessmentReferences(exec, assessmentRows, viewer ?? null),
    updates: updateRows,
    expenses: expenseRows,
    receipts,
    users: userMap,
  })
}

/** Unfiltered detail is internal only. Every full HTTP response uses this projection. */
export async function loadVisibleDetail(exec: Exec, id: string, viewer: UserRow | null,
  context: ProjectDetailContext = 'project'): Promise<ProjectDetail | null> {
  const data = await loadDetail(exec, id, viewer)
  if (data && viewer?.id === data.coordinator.id) {
    const pending = (await pendingMoneyCounts(exec, [id])).get(id)
    if (pending) data.pendingMoneyContributionCount = pending
  }
  return data ? projectDetailForViewer(data, viewer, context) : null
}

export async function listSummaries(exec: Exec, statuses: readonly ProjectStatus[]): Promise<ProjectSummary[]> {
  const rows = (
    await exec.select().from(projects).where(and(publicProjectCondition(), inArray(projects.status, [...statuses]))).orderBy(desc(projects.createdAt))
  ).map(toProjectRow)
  const children = await loadChildren(exec, rows.map((p) => p.id))
  return toPublicSummaries(rows, children.needs, children.contributions, children.confirmedMoney)
}

/** Chỉ các trường đã công khai, phục vụ tìm đoạn nguồn cho chatbot. */
export async function listPublicChatSources(exec: Exec) {
  const rows = await exec.select({
    id: projects.id,
    name: projects.name,
    goal: projects.goal,
    status: projects.status,
    beneficiaryGroup: projects.beneficiaryGroup,
    location: projects.location,
    startDate: projects.startDate,
    endDate: projects.endDate,
  }).from(projects).where(and(inArray(projects.status, [...PUBLIC_PROJECT_STATUSES]), isNull(projects.hiddenAt), isNull(projects.deletedAt)))
  if (rows.length === 0) return []
  const needs = await exec.select({
    projectId: needItems.projectId,
    label: needItems.label,
    unit: needItems.unit,
    targetQty: needItems.targetQty,
  }).from(needItems).where(inArray(needItems.projectId, rows.map((row) => row.id))).orderBy(asc(needItems.position))
  const needsByProject = new Map<string, typeof needs>()
  for (const need of needs) {
    const group = needsByProject.get(need.projectId) ?? []
    group.push(need)
    needsByProject.set(need.projectId, group)
  }
  return rows.map((row) => ({ ...row, needs: needsByProject.get(row.id) ?? [] }))
}

export async function activeProjectNames(exec: Exec, excludeId: string): Promise<{ id: string; name: string }[]> {
  return exec
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(inArray(projects.status, ['pending_verification', 'published', 'in_progress']), ne(projects.id, excludeId), isNull(projects.hiddenAt), isNull(projects.deletedAt)))
}

export async function loadProjectInput(exec: Exec, project: ProjectRow): Promise<ProjectInput> {
  const needRows = await exec.select().from(needItems).where(eq(needItems.projectId, project.id)).orderBy(asc(needItems.position))
  return {
    name: project.name,
    goal: project.goal,
    beneficiaryGroup: project.beneficiaryGroup,
    location: project.location,
    address: readProjectAddress(project.wardCode, project.addressDetail),
    startDate: project.startDate,
    endDate: project.endDate,
    treasurerId: project.treasurerId,
    payout: project.payout ?? null,
    needItems: needRows.map((n) => ({ label: n.label, unit: n.unit, kind: n.kind, targetQty: n.targetQty, shift: n.shift ?? null })),
  }
}

export async function replaceNeeds(exec: Exec, projectId: string, items: ProjectInput['needItems']) {
  await exec.delete(needItems).where(eq(needItems.projectId, projectId))
  if (items.length === 0) return
  await exec
    .insert(needItems)
    .values(
      items.map((n, position) => ({ projectId, label: n.label, unit: n.unit, kind: n.kind, targetQty: n.targetQty, shift: n.shift ?? null, position })),
    )
}

export async function insertProject(exec: Exec, input: ProjectInput, coordinatorId: string): Promise<string> {
  const [row] = await exec
    .insert(projects)
    .values({ ...projectContent(input), treasurerId: null, coordinatorId, status: 'draft' })
    .returning({ id: projects.id })
  await replaceNeeds(exec, row.id, input.needItems)
  return row.id
}

export async function updateProjectContent(exec: Exec, id: string, input: ProjectInput) {
  await exec.update(projects).set({ ...projectContent(input), updatedAt: new Date() }).where(eq(projects.id, id))
  await replaceNeeds(exec, id, input.needItems)
}

export async function softDeleteProject(exec: Exec, id: string) {
  await exec.update(projects).set({ deletedAt: new Date(), updatedAt: new Date() }).where(eq(projects.id, id))
}

export async function setProjectStatus(exec: Exec, id: string, status: ProjectStatus, rejectionReason: string | null,
  dispositionPlan?: string | null) {
  await exec.update(projects).set({ status, rejectionReason, dispositionPlan, updatedAt: new Date() }).where(eq(projects.id, id))
}

/** Huỷ dự án thì giải phóng mọi cam kết chưa bàn giao; trả về id để ghi vết từng cái. */
export async function releaseCommitments(exec: Exec, projectId: string): Promise<string[]> {
  const rows = await exec
    .update(contributions)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(and(eq(contributions.projectId, projectId), eq(contributions.status, 'committed')))
    .returning({ id: contributions.id })
  return rows.map((r) => r.id)
}

export async function setProjectReport(exec: Exec, id: string, report: string) {
  await exec.update(projects).set({ report, updatedAt: new Date() }).where(eq(projects.id, id))
}
