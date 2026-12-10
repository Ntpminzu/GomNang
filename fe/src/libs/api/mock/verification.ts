import { assessProject, redactAssessmentReferences } from '@gomnang/domain/assess.ts'
import type { ReviewProjectResult } from '@gomnang/domain/types.ts'
import {
  DEMO_ASSESSMENTS,
  DEMO_AUDIT,
  DEMO_CONTRIBUTIONS,
  DEMO_NEEDS,
  DEMO_PROJECTS,
  DEMO_USERS,
} from '@gomnang/domain/demo-data.ts'
import {
  canCommit,
  canEditProject,
  canRequestAiAssessment,
  canVerifyProject,
  validateReviewReason,
  canSubmitProject,
  canTransitionContribution,
  canViewProject,
  canViewSubmissionHistory,
  type RuleResult,
} from '@gomnang/domain/rules.ts'
import {
  PUBLIC_PROJECT_STATUSES,
  type AssessmentRow,
  type AuditRow,
  type CommitInput,
  type Contribution,
  type ContributionRow,
  type Member,
  type NeedRow,
  type ProjectDetail,
  type ProjectInput,
  type ProjectRow,
  type ProjectStatus,
  type ProjectSummary,
  type QueueItem,
  type ReviewInput,
  type TransitionTarget,
  type UserRow,
} from '@gomnang/domain/types.ts'
import { todayInVietnam, validateProject } from '@gomnang/domain/validate-project.ts'
import { latestAssessment, toDetail, toMember, toNeedItems, toSummary, userRef } from '@gomnang/domain/views.ts'
import { BANKS } from '@gomnang/domain/banks.ts'
import { VERIFICATION_ADDRESS_SCHEMA_VERSION, type VerificationProjectDetail, type VerificationRoundInput, type VerificationSubmissionHistory, type VerificationSubmissionItem } from '@gomnang/domain/verification.ts'
import { hasCompleteProjectAddress, readProjectAddress } from '@gomnang/domain/project-address.ts'
import { getSessionUser } from './session.ts'


import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { STORE_KEY, settings, configureMock, seedStore, readStore, writeStore, resetMockData, network, today, now, ACTIVE_STATUSES, STATUS_BY_KIND, ensure, projectNotFound, currentUser, requireUser, usersMap, detailOf, findVisibleProject, appendAudit, normalizeInput, content, checkProjectRules, replaceNeeds } from './store.ts'
import { submissionSnapshot } from './store.ts'
export async function getVerificationQueue(mode: DemoMode = 'normal'): Promise<QueueItem[]> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  if (user.role !== 'verifier') {
    throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh mới xem được hàng chờ xác minh.')
  }
  if (mode === 'empty') return []

  const users = usersMap(store)
  const visibleReferenceIds = new Set(store.projects.filter((p) => !p.hiddenAt && canViewProject(p, user)).map((p) => p.id))
  const visibleAssessments = store.assessments.map((row) => redactAssessmentReferences(row, visibleReferenceIds))
  return store.projects
    .filter((p) => p.status === 'pending_verification' && !p.hiddenAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((p) => ({
      ...toSummary(p, store.needs, store.contributions),
      coordinator: userRef(users, p.coordinatorId),
      latestAssessment: latestAssessment(visibleAssessments, p.id),
    }))
}

export async function submitProject(id: string, mode: DemoMode = 'normal'): Promise<ProjectDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  ensure(canSubmitProject(project, user))
  if (!hasCompleteProjectAddress(readProjectAddress(project.wardCode, project.addressDetail)))
    throw new ApiError(422, 'VALIDATION_FAILED', 'Dữ liệu dự án chưa hợp lệ.', { address: 'Hãy bổ sung địa chỉ trước khi gửi xác minh.' })

  const input: ProjectInput = {
    ...content(project),
    needItems: store.needs
      .filter((n) => n.projectId === id)
      .sort((a, b) => a.position - b.position)
      .map(({ label, unit, kind, targetQty, shift }) => ({ label, unit, kind, targetQty, shift })),
  }
  checkProjectRules(store, input, project.coordinatorId)

  const others = store.projects.filter((p) => p.id !== id && ACTIVE_STATUSES.includes(p.status))
  store.assessments.push({ id: crypto.randomUUID(), projectId: id, source: 'rules', ...assessProject(input, others), createdAt: now() })
  project.status = 'pending_verification'
  project.rejectionReason = null
  const audit = appendAudit(store, {
    projectId: id,
    entityType: 'project',
    entityId: id,
    fromState: 'draft',
    toState: 'pending_verification',
    actorId: user.id,
    reason: null,
  })
  const snapshots = store.submissionSnapshots ??= {}
  snapshots[audit.id] = { schemaVersion: VERIFICATION_ADDRESS_SCHEMA_VERSION, snapshot: submissionSnapshot(store, project, true) }
  writeStore(store)
  return detailOf(store, project)
}

function requiredRound(input: VerificationRoundInput) {
  const value = input?.expectedSubmissionNo
  if (value !== null && (!Number.isInteger(value) || value < 1 || value > 2147483647))
    throw new ApiError(400, 'BAD_REQUEST', 'Lần nộp không hợp lệ.')
  return value
}

function checkRound(value: number | null, history: VerificationSubmissionHistory) {
  if (value !== history.activeSubmissionNo)
    throw new ApiError(409, 'SUBMISSION_CHANGED', 'Hồ sơ đã được nộp lại. Vui lòng tải lại.')
}

function findReviewTarget(store: ReturnType<typeof readStore>, id: string, actor: UserRow) {
  const project = store.projects.find((row) => row.id === id && !row.deletedAt)
  if (!project) throw projectNotFound()
  if (actor.role === 'verifier') {
    if (project.hiddenAt || (project.status === 'draft' && !project.rejectionReason?.trim())) throw projectNotFound()
  } else if (!canViewProject(project, actor)) throw projectNotFound()
  return project
}

export async function reviewProject(id: string, input: ReviewInput, mode: DemoMode = 'normal'): Promise<ReviewProjectResult> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const round = requiredRound(input)
  const project = findReviewTarget(store, id, user)
  ensure(canVerifyProject(project, user))
  checkRound(round, historyOf(store, project))
  ensure(validateReviewReason(input))

  const next: ProjectStatus = input.decision === 'approve' ? 'published' : 'draft'
  const reason = input.reason?.trim() || null
  project.status = next
  project.rejectionReason = input.decision === 'reject' ? reason : null
  appendAudit(store, {
    projectId: id,
    entityType: 'project',
    entityId: id,
    fromState: 'pending_verification',
    toState: next,
    actorId: user.id,
    reason,
  })
  writeStore(store)
  if (next === 'draft') return { id, status: 'draft', accessLost: true }
  return detailOf(store, project)
}

/** Bản chạy thử không có máy chủ AI: kiểm đúng quyền như backend rồi báo AI không sẵn sàng (cùng mã lỗi backend khi thiếu model). */
export async function requestAiAssessment(id: string, input: VerificationRoundInput, mode: DemoMode = 'normal'): Promise<ProjectDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const round = requiredRound(input)
  const project = findReviewTarget(store, id, user)
  ensure(canRequestAiAssessment(project, user))
  checkRound(round, historyOf(store, project))
  throw new ApiError(503, 'AI_MODEL_UNAVAILABLE', 'Bản chạy thử không có máy chủ AI. Kết quả kiểm theo quy tắc vẫn dùng được.')
}

/** Dùng sổ ghi vết để rút ra kết quả, giữ riêng nội dung đã chụp của mỗi lần gửi mới. */
function historyOf(store: ReturnType<typeof readStore>, project: ProjectRow): VerificationSubmissionHistory {
  const users = usersMap(store)
  const steps = store.audit.filter((a) => a.projectId === project.id && a.entityType === 'project').sort((a, b) => a.at.localeCompare(b.at))
  const items: VerificationSubmissionItem[] = []
  steps.forEach((step, i) => {
    if (step.toState !== 'pending_verification') return
    const next = steps.slice(i + 1).find((a) => a.fromState === 'pending_verification')
    const approved = next?.toState === 'published'
    items.push({
      id: step.id,
      submissionNo: items.length + 1,
      submittedAt: step.at,
      submittedBy: userRef(users, step.actorId),
      ...(store.submissionSnapshots?.[step.id] ?? { schemaVersion: 1, snapshot: submissionSnapshot(store, project, false) }),
      status: !next ? 'pending' : approved ? 'approved' : 'rejected',
      decision: next ? { decision: approved ? 'approve' : 'reject', reason: next.reason, reviewedBy: userRef(users, next.actorId), reviewedAt: next.at } : null,
    })
  })
  items.reverse()
  return {
    items,
    activeSubmissionNo: project.status === 'pending_verification' ? (items[0]?.submissionNo ?? null) : null,
    legacyRejectionReason: items.length === 0 ? project.rejectionReason : null,
    legacyDecision: null,
  }
}

export async function getSubmissionHistory(id: string, mode: DemoMode = 'normal'): Promise<VerificationSubmissionHistory> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  if (!canViewSubmissionHistory(project, user)) throw projectNotFound()
  return historyOf(store, project)
}

export async function getVerificationProject(id: string, mode: DemoMode = 'normal'): Promise<VerificationProjectDetail> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  ensure(canRequestAiAssessment(project, user))
  return {
    ...detailOf(store, project),
    payoutBankName: project.payout ? (BANKS.find((b) => b.code === project.payout!.bankCode)?.name ?? null) : null,
    submissionHistory: historyOf(store, project),
  }
}
