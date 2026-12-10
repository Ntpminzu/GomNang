import { requireProjectUser } from '@gomnang/domain/rules.ts'
import { RELEASED_BY_CANCEL, canCancelProject, canCompleteProject, canDeleteProject, canEditProject, canStartProject, canVerifyProject, canViewProject, type RuleResult } from '@gomnang/domain/rules.ts'
import { findBank } from '@gomnang/domain/banks.ts'
import { needsDispositionPlan, validateDispositionPlan } from '@gomnang/domain/cancellation.ts'
import type { VerificationProjectDetail } from '@gomnang/domain/verification.ts'
import {
  PUBLIC_PROJECT_STATUSES,
  type CancelInput,
  type CompleteInput,
  type ExpenseRow,
  type ProjectInput,
  type ProjectWriteInput,
  type ProjectRow,
  type ProjectStatus,
  type UserRow,
} from '@gomnang/domain/types.ts'
import { queryProjects, type ProjectListQuery } from '@gomnang/domain/catalog.ts'
import { normalizeProjectAddress } from '@gomnang/domain/project-address.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import type { ProjectDetailDeps, ProjectsDeps } from './projects.types.ts'
import { activePayoutChangeDate } from './project-payout.repository.ts'
import { getTransferState } from './transfer-instructions.ts'
import { pendingMoneyCounts } from '../contributions/money-contributions.repository.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
export const projectNotFound = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
const contributionNotFound = () => new HttpError(404, 'CONTRIBUTION_NOT_FOUND', 'Không tìm thấy đóng góp.')
import { checkProjectRules } from '../projects/projects.validation.ts'

export async function listProjects(deps: Pick<ProjectsDeps, 'projects' | 'db' | 'today'>, query: ProjectListQuery) {
  return queryProjects(await deps.projects.listSummaries(deps.db, PUBLIC_PROJECT_STATUSES), query, deps.today())
}

export async function getProject(deps: ProjectsDeps, id: string, user: UserRow | null) {
  return deps.db.transaction(async (tx) => {
    const detail = await deps.projects.loadVisibleDetail(tx, id, user)
    if (!detail) throw projectNotFound()
    // The public projection filters payout. Compare the approved version against the internal current value.
    const project = user && detail.needs.some((need) => need.kind === 'money') ? await deps.projects.findProject(tx, id) : null
    return {
      ...detail,
      payoutChangedAt: PUBLIC_PROJECT_STATUSES.includes(detail.status) ? await activePayoutChangeDate(tx, id) : null,
      ...await getTransferState(tx, detail, project?.payout ?? null, user),
    }
  }, { isolationLevel: 'repeatable read' })
}

export async function getVerificationDetail(deps: ProjectDetailDeps, id: string, user: UserRow): Promise<VerificationProjectDetail> {
  if (user.role !== 'verifier') throw new HttpError(403, 'NOT_VERIFIER', 'Chỉ người xác minh mới được kiểm hồ sơ.')
  return deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, id, { lock: true })
    if (!project || project.hiddenAt || project.status === 'draft') throw projectNotFound()
    ensure(canVerifyProject(project, user))
    const detail = await deps.projects.loadVisibleDetail(tx, id, user)
    if (!detail) throw projectNotFound()
    return {
      ...detail,
      payoutBankName: detail.payout ? findBank(detail.payout.bankCode)?.name ?? null : null,
      submissionHistory: await deps.verification.loadSubmissionHistory(tx, project),
    }
  })
}

function normalizeWrite(input: ProjectWriteInput): ProjectInput {
  const normalized = normalizeProjectAddress(input.address)
  if (!normalized.ok)
    throw new HttpError(422, 'VALIDATION_FAILED', 'Dữ liệu dự án chưa hợp lệ.', normalized.errors)
  return { ...input, location: normalized.location, address: normalized.address }
}

export async function createProject(deps: ProjectsDeps, body: ProjectWriteInput, user: UserRow) {
  const { db } = deps
  ensure(requireProjectUser(user))

    const id = await db.transaction(async (tx) => {
      // Người điều phối luôn là người đang đăng nhập — không bao giờ lấy từ body do client gửi.
      const input = normalizeWrite(body)
      checkProjectRules(deps.today(), input, user.id)
      const projectId = await deps.projects.insertProject(tx, input, user.id)
      await deps.audit.appendAudit(tx, {
        projectId,
        entityType: 'project',
        entityId: projectId,
        fromState: null,
        toState: 'draft',
        actorId: user.id,
        reason: null,
      })
      return projectId
    })

    log('info', 'project created', { projectId: id, userId: user.id })
    return getProject(deps, id, user)
}

export async function updateProject(deps: ProjectsDeps, id: string, body: ProjectWriteInput, user: UserRow) {
  const { db } = deps

    await db.transaction(async (tx) => {
      const project = await deps.projects.findProject(tx, id, { lock: true })
      if (!project || !canViewProject(project, user)) throw projectNotFound()
      ensure(canEditProject(project, user))
      const input = normalizeWrite(body)
      checkProjectRules(deps.today(), input, project.coordinatorId)
      await deps.projects.updateProjectContent(tx, id, input)
    })

    return getProject(deps, id, user)
}

/** Xoá mềm bản nháp kèm một dòng sổ ghi vết, cùng transaction. Sau đó mọi đường đọc trả 404. */
export async function deleteProject(deps: ProjectsDeps, id: string, user: UserRow) {
  await deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, id, { lock: true })
    if (!project || !canViewProject(project, user)) throw projectNotFound()
    ensure(canDeleteProject(project, user))
    await deps.projects.softDeleteProject(tx, id)
    await deps.audit.appendAudit(tx, {
      projectId: id,
      entityType: 'project',
      entityId: id,
      fromState: project.status,
      toState: 'deleted',
      actorId: user.id,
      reason: null,
    })
  })
  log('info', 'project deleted', { projectId: id, userId: user.id })
}

/**
 * Đổi trạng thái dự án sau khi hỏi quy tắc trong packages/domain, kèm một dòng sổ ghi vết — cùng một transaction.
 * Khoá dòng dự án (FOR UPDATE) để hai người bấm cùng lúc không ghi đè nhau.
 */
async function changeStatus(
  deps: ProjectsDeps,
  id: string,
  user: UserRow,
  to: ProjectStatus,
  check: (project: ProjectRow, children: Awaited<ReturnType<ProjectsDeps['projects']['loadChildren']>>,
    expenses: ExpenseRow[], exec: Exec) => RuleResult | Promise<RuleResult>,
  extra: { reason?: string; report?: string; dispositionPlan?: string | null } = {},
) {
  await deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, id, { lock: true })
    if (!project || !canViewProject(project, user)) throw projectNotFound()
    const children = await deps.projects.loadChildren(tx, [project.id])
    ensure(await check(project, children, await deps.projects.listExpenses(tx, project.id), tx))
    await deps.projects.setProjectStatus(tx, project.id, to, null, extra.dispositionPlan)
    if (extra.report !== undefined) await deps.projects.setProjectReport(tx, id, extra.report)
    await deps.audit.appendAudit(tx, {
      projectId: id,
      entityType: 'project',
      entityId: id,
      fromState: project.status,
      toState: to,
      actorId: user.id,
      reason: extra.reason ?? null,
    })
    if (to === 'cancelled') {
      for (const contributionId of await deps.projects.releaseCommitments(tx, id)) {
        await deps.audit.appendAudit(tx, {
          projectId: id,
          entityType: 'contribution',
          entityId: contributionId,
          fromState: 'committed',
          toState: 'cancelled',
          actorId: user.id,
          reason: RELEASED_BY_CANCEL,
        })
      }
    }
  })
  deps.events?.publish(id)
  log('info', 'project status changed', { projectId: id, userId: user.id, to })
  return getProject(deps, id, user)
}

export const startProject = (deps: ProjectsDeps, id: string, user: UserRow) =>
  changeStatus(deps, id, user, 'in_progress', (project) => canStartProject(project, user))

export const completeProject = (deps: ProjectsDeps, id: string, input: CompleteInput, user: UserRow) =>
  changeStatus(
    deps,
    id,
    user,
    'completed',
    async (project, { contributions }, expenses, exec) =>
      canCompleteProject(project, user, input, contributions, expenses.filter((e) => e.status === 'pending').length,
        (await pendingMoneyCounts(exec, [id])).get(id)),
    {
    report: input.report.trim(),
  })

export const cancelProject = (deps: ProjectsDeps, id: string, input: CancelInput, user: UserRow) =>
  changeStatus(deps, id, user, 'cancelled', (project, { needs, contributions, confirmedMoney }) => {
    const rule = canCancelProject(project, user, input)
    if (!rule.ok) return rule
    const materialNeeds = new Set(needs.filter((need) => need.kind === 'money' || need.kind === 'goods').map((need) => need.id))
    const planRequired = confirmedMoney.size > 0 || needsDispositionPlan(contributions.filter((row) => materialNeeds.has(row.needItemId)))
    const error = validateDispositionPlan(input.dispositionPlan, planRequired)
    if (error) throw new HttpError(422, 'VALIDATION_FAILED', 'Chưa hủy được dự án.', { dispositionPlan: error })
    return rule
  }, { reason: input.reason.trim(), dispositionPlan: input.dispositionPlan?.trim() || null })
