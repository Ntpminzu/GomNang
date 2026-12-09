import { storeMockOwnerProof } from './money.ts'
import { assessProject } from '@gomnang/domain/assess.ts'
import { isProjectOpenForMoney } from '@gomnang/domain/money-transfer.ts'
import { RECEIPT_MAX_BYTES, sniffReceiptType } from '@gomnang/domain/files.ts'
import { canPledgeForProject } from '@gomnang/domain/rules.ts'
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
  canRecordOwnContribution,
  requireProjectUser,
  canEditProject,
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
  type OwnerContributionInput,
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
  type TransitionInput,
  type UserRow,
} from '@gomnang/domain/types.ts'
import { todayInVietnam, validateProject } from '@gomnang/domain/validate-project.ts'
import { latestAssessment, toDetail, toMember, toNeedItems, toSummary, userRef } from '@gomnang/domain/views.ts'
import { getSessionUser } from './session.ts'


import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { STORE_KEY, settings, configureMock, seedStore, readStore, writeStore, resetMockData, network, today, now, ACTIVE_STATUSES, STATUS_BY_KIND, ensure, projectNotFound, currentUser, requireUser, usersMap, detailOf, findVisibleProject, appendAudit, normalizeInput, content, checkProjectRules, replaceNeeds } from './store.ts'
export async function recordOwnContribution(projectId: string, input: OwnerContributionInput, proof: Blob | null, mode: DemoMode = 'normal'): Promise<Contribution> {
  await network(mode)
  if (proof && proof.size > RECEIPT_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 3 MiB.')
  const buffer = proof && await proof.arrayBuffer()
  const mime = buffer && sniffReceiptType(new Uint8Array(buffer))
  if (buffer && (!mime || mime === 'application/pdf')) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Chọn ảnh JPEG, PNG hoặc WebP.')
  const digest = buffer && Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer))).join(',')
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  ensure(requireProjectUser(user))
  if (project.coordinatorId !== user.id) throw new ApiError(403, 'NOT_COORDINATOR', 'Chỉ chủ dự án được ghi khoản tự đóng góp.')
  const declarations = store.ownerDeclarations ??= []
  const prior = declarations.find((entry) => entry.projectId === project.id && entry.actorId === user.id && entry.key === input.idempotencyKey)
  if (prior) {
    const receipt = detailOf(store, project).contributions.find((row) => row.id === prior.contributionId)!
    if (receipt.needItemId !== input.needItemId || receipt.quantity !== input.quantity || prior.digest !== digest)
      throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', 'Khóa này đã được dùng cho nội dung khác.')
    return receipt
  }
  const need = store.needs.find((row) => row.projectId === project.id && row.id === input.needItemId)
  if (!need) throw new ApiError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục trong dự án.')
  const [totals] = toNeedItems([need], store.contributions)
  ensure(canRecordOwnContribution(project, totals, input.quantity, user))
  if (need.kind === 'money' && !proof) throw new ApiError(422, 'PROOF_REQUIRED', 'Khoản tiền tự góp cần ảnh chứng từ.')
  const id = crypto.randomUUID()
  store.contributions.push({ id, projectId, needItemId: need.id, contributorId: user.id, quantity: input.quantity,
    source: 'owner_declared', status: 'confirmed', createdAt: now() })
  declarations.push({ projectId, actorId: user.id, key: input.idempotencyKey, contributionId: id, digest })
  appendAudit(store, { projectId, entityId: id, entityType: 'contribution', actorId: user.id, fromState: null, toState: 'confirmed', reason: 'Chủ dự án tự đóng góp' })
  writeStore(store)
  if (proof && mime) storeMockOwnerProof(id, proof, mime)
  return detailOf(store, project).contributions.find((row) => row.id === id)!
}

export async function commitContribution(
  projectId: string,
  input: CommitInput,
  mode: DemoMode = 'normal',
): Promise<Contribution> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)

  const need = store.needs.find((n) => n.id === input.needItemId && n.projectId === projectId)
  if (!need) throw new ApiError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục nhu cầu này trong dự án.')
  if (need.kind === 'money' && isProjectOpenForMoney(project.status, !!project.hiddenAt)) {
    ensure(canPledgeForProject(project, user))
    throw new ApiError(409, 'MONEY_PROOF_REQUIRED', 'Hãy dùng “Tôi đã góp tiền” để gửi ảnh giao dịch.')
  }
  const [totals] = toNeedItems([need], store.contributions)
  ensure(canCommit(project, totals, input.quantity, user))

  const row: ContributionRow = {
    id: crypto.randomUUID(),
    projectId,
    needItemId: need.id,
    contributorId: user.id,
    quantity: input.quantity,
    status: 'committed',
    createdAt: now(),
  }
  store.contributions.push(row)
  appendAudit(store, {
    projectId,
    entityType: 'contribution',
    entityId: row.id,
    fromState: null,
    toState: 'committed',
    actorId: user.id,
    reason: null,
  })
  writeStore(store)
  return detailOf(store, project).contributions.find((c) => c.id === row.id)!
}

export async function transitionContribution(
  id: string,
  input: TransitionInput,
  mode: DemoMode = 'normal',
): Promise<Contribution> {
  const { to } = input
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)

  const contribution = store.contributions.find((c) => c.id === id)
  const project = contribution && store.projects.find((p) => p.id === contribution.projectId)
  const need = contribution && store.needs.find((n) => n.id === contribution.needItemId)
  if (!contribution || !project || project.deletedAt || !need) {
    throw new ApiError(404, 'CONTRIBUTION_NOT_FOUND', 'Không tìm thấy đóng góp.')
  }
  const withdrawHidden = project.hiddenAt && user.id === contribution.contributorId && contribution.status === 'committed' && to === 'cancelled'
  if (!canViewProject(project, user) && !withdrawHidden) throw new ApiError(404, 'CONTRIBUTION_NOT_FOUND', 'Không tìm thấy đóng góp.')
  ensure(canTransitionContribution(contribution, to, project, need.kind, user))

  const from = contribution.status
  contribution.status = to
  appendAudit(store, {
    projectId: project.id,
    entityType: 'contribution',
    entityId: id,
    fromState: from,
    toState: to,
    actorId: user.id,
    reason: input.note?.trim() || null,
  })
  writeStore(store)
  return {
    id, needItemId: need.id, needLabel: need.label, needKind: need.kind, unit: need.unit,
    quantity: contribution.quantity, status: to,
    contributor: userRef(usersMap(store), contribution.contributorId), createdAt: contribution.createdAt,
  }
}
