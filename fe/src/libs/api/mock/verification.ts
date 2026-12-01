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
  canReviewProject,
  canSubmitProject,
  canTransitionContribution,
  canViewProject,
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
import { claimOf, latestAssessment, toDetail, toMember, toNeedItems, toSummary, userRef } from '@gomnang/domain/views.ts'
import { BANKS } from '@gomnang/domain/banks.ts'
import type { ClaimResponse, ReleaseInput } from '@gomnang/domain/claim.ts'
import type { VerificationProjectDetail, VerificationRoundInput, VerificationSubmissionHistory, VerificationSubmissionItem } from '@gomnang/domain/verification.ts'
import { getSessionUser } from './session.ts'


import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { STORE_KEY, settings, configureMock, seedStore, readStore, writeStore, resetMockData, network, today, now, ACTIVE_STATUSES, STATUS_BY_KIND, ensure, projectNotFound, currentUser, requireUser, usersMap, detailOf, findVisibleProject, appendAudit, normalizeInput, content, checkProjectRules, replaceNeeds } from './store.ts'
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
      claim: claimOf(users, p),
    }))
}

export async function submitProject(id: string, mode: DemoMode = 'normal'): Promise<ProjectDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  ensure(canSubmitProject(project, user))

  const input: ProjectInput = {
    ...content(project),
    needItems: store.needs
      .filter((n) => n.projectId === id)
      .sort((a, b) => a.position - b.position)
      .map(({ label, unit, kind, targetQty }) => ({ label, unit, kind, targetQty })),
  }
  checkProjectRules(store, input, project.coordinatorId)

  const others = store.projects.filter((p) => p.id !== id && ACTIVE_STATUSES.includes(p.status))
  store.assessments.push({ id: crypto.randomUUID(), projectId: id, source: 'rules', ...assessProject(input, others), createdAt: now() })
  project.status = 'pending_verification'
  project.rejectionReason = null
  appendAudit(store, {
    projectId: id,
    entityType: 'project',
    entityId: id,
    fromState: 'draft',
    toState: 'pending_verification',
    actorId: user.id,
    reason: null,
  })
  writeStore(store)
  return detailOf(store, project)
}

export async function reviewProject(id: string, input: ReviewInput, mode: DemoMode = 'normal'): Promise<ReviewProjectResult> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  ensure(canReviewProject(project, user, input))

  const next: ProjectStatus = input.decision === 'approve' ? 'published' : 'draft'
  const reason = input.reason?.trim() || null
  project.status = next
  project.rejectionReason = input.decision === 'reject' ? reason : null
  // Đã quyết định thì nhả hồ sơ (SCRUM-38).
  project.claimedBy = project.claimedAt = project.claimId = null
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
export async function requestAiAssessment(id: string, _input: VerificationRoundInput = {}, mode: DemoMode = 'normal'): Promise<ProjectDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  ensure(canRequestAiAssessment(findVisibleProject(store, id, user), user))
  throw new ApiError(503, 'AI_MODEL_UNAVAILABLE', 'Bản chạy thử không có máy chủ AI. Kết quả kiểm theo quy tắc vẫn dùng được.')
}

/**
 * Mock của GET /submissions: suy từ sổ ghi vết — mỗi lần chuyển sang "Chờ xác minh" là một lần nộp,
 * bước kế tiếp của dự án là kết quả. shortcut: không có bản chụp thật như BE (snapshot lấy nội dung hiện tại), đủ cho demo.
 */
function historyOf(store: ReturnType<typeof readStore>, project: ProjectRow): VerificationSubmissionHistory {
  const users = usersMap(store)
  const steps = store.audit.filter((a) => a.projectId === project.id && a.entityType === 'project').sort((a, b) => a.at.localeCompare(b.at))
  const banks = new Map<string, string>(BANKS.map((b) => [b.code, b.name]))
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
      schemaVersion: 1,
      snapshot: {
        ...content(project),
        treasurerId: project.treasurerId,
        payout: project.payout ?? null,
        bankName: project.payout ? (banks.get(project.payout.bankCode) ?? null) : null,
        needItems: store.needs.filter((n) => n.projectId === project.id).map((n, position) => ({ id: n.id, position, label: n.label, unit: n.unit, kind: n.kind, targetQty: n.targetQty, shift: n.shift ?? null })),
      },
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
  return historyOf(store, project)
}

export async function getVerificationProject(id: string, mode: DemoMode = 'normal'): Promise<VerificationProjectDetail> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  return {
    ...detailOf(store, project),
    payoutBankName: project.payout ? (BANKS.find((b) => b.code === project.payout!.bankCode)?.name ?? null) : null,
    submissionHistory: historyOf(store, project),
  }
}

/** Mock của SCRUM-38: một người giữ hồ sơ, hết 24 giờ coi như đã nhả; nhận lại trong lượt còn hạn trả lượt cũ. */
export async function claimProject(id: string, _input: { expectedSubmissionNo: number | null }, mode: DemoMode = 'normal'): Promise<ClaimResponse> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  if (user.role !== 'verifier') throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh mới nhận được hồ sơ.')
  if (project.coordinatorId === user.id) throw new ApiError(403, 'CONFLICT_OF_INTEREST', 'Bạn là người điều phối dự án này nên không xác minh được.')
  if (project.status !== 'pending_verification') throw new ApiError(409, 'PROJECT_NOT_PENDING', 'Dự án không ở trạng thái Chờ xác minh.')
  const held = claimOf(usersMap(store), project)
  if (held && held.claimedBy.id !== user.id) throw new ApiError(409, 'PROJECT_ALREADY_CLAIMED', `${held.claimedBy.name} vừa nhận hồ sơ này.`)
  if (!held) {
    project.claimedBy = user.id
    project.claimedAt = now()
    project.claimId = crypto.randomUUID()
    writeStore(store)
  }
  return { claim: claimOf(usersMap(store), project) }
}

export async function releaseProject(id: string, input: ReleaseInput, mode: DemoMode = 'normal'): Promise<ClaimResponse> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, id, user)
  const held = claimOf(usersMap(store), project)
  if (held?.claimedBy.id !== user.id || held.claimId !== input.claimId) throw new ApiError(403, 'NOT_CLAIM_OWNER', 'Bạn không giữ hồ sơ này.')
  project.claimedBy = project.claimedAt = project.claimId = null
  writeStore(store)
  return { claim: null }
}
