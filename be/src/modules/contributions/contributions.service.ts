import { canCommit, canPledgeForProject, canTransitionContribution, canViewProject } from '@gomnang/domain/rules.ts'
import { isProjectOpenForMoney } from '@gomnang/domain/money-transfer.ts'
import type { CommitInput, NeedKind, TransitionInput, UserRow } from '@gomnang/domain/types.ts'
import type { Tx } from '../../infrastructure/database/client.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import type { ContributionsDeps, ContributionStreamAccess } from './contributions.types.ts'
import { fitsMoneyConfirmationTotal } from './money-contributions.repository.ts'
export const projectNotFound = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
export const moneyTotalOutOfRange = () => new HttpError(409, 'MONEY_TOTAL_OUT_OF_RANGE', 'Tổng tiền sau xác nhận vượt giới hạn biểu diễn chính xác.')
const contributionNotFound = () => new HttpError(404, 'CONTRIBUTION_NOT_FOUND', 'Không tìm thấy đóng góp.')

export async function assertCanViewContributions(deps: ContributionsDeps, projectId: string, user: UserRow | null): Promise<ContributionStreamAccess> {
  const project = await deps.projects.findProject(deps.db, projectId)
  if (!project || !canViewProject(project, user)) throw projectNotFound()
  return { canRetainOnHide: !!user && (user.id === project.coordinatorId || user.role === 'admin'),
    canViewMoneyQueue: user?.role === 'user' && user.id === project.coordinatorId }
}

export async function commitContribution(deps: ContributionsDeps, id: string, input: CommitInput, user: UserRow) {
  const contributionId = await deps.db.transaction(tx => commitContributionInTransaction(deps, tx, id, input, user))
  deps.events?.publish(id)
  log('info', 'contribution committed', { projectId: id, contributionId, userId: user.id, quantity: input.quantity })
  const detail = await deps.projects.loadDetail(deps.db, id)
  return detail?.contributions.find(c => c.id === contributionId)
}

type ContributionMutationDeps = Pick<ContributionsDeps, 'projects' | 'contributions' | 'audit'>
export async function commitContributionInTransaction(
  deps: ContributionMutationDeps, tx: Tx, id: string, input: CommitInput, user: UserRow, allowedKinds?: readonly NeedKind[],
) {
  // Khoá dòng dự án: cam kết không lọt vào đúng lúc dự án đang được chốt sổ hoặc huỷ (hai thao tác đó cũng khoá dòng này).
  const project = await deps.projects.findProject(tx, id, { lock: true })
  if (!project || !canViewProject(project, user)) throw projectNotFound()

  const locked = await deps.contributions.lockNeedWithTotals(tx, input.needItemId, id)
  if (!locked) {
    throw new HttpError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục nhu cầu này trong dự án.')
  }
  if (allowedKinds && !allowedKinds.includes(locked.need.kind))
    throw new HttpError(409, 'PROJECT_NOT_ACCEPTING', 'Hạng mục không còn nhận loại đóng góp đã chọn.')
  if (locked.need.kind === 'money' && isProjectOpenForMoney(project.status, !!project.hiddenAt)) {
    ensure(canPledgeForProject(project, user))
    throw new HttpError(409, 'MONEY_PROOF_REQUIRED', 'Hãy dùng “Tôi đã góp tiền” để gửi ảnh giao dịch.')
  }
  ensure(canCommit(project, locked.totals, input.quantity, user))

  const newId = await deps.contributions.insertContribution(tx, {
    projectId: id,
    needItemId: input.needItemId,
    contributorId: user.id,
    quantity: input.quantity,
  })
  await deps.audit.appendAudit(tx, {
    projectId: id,
    entityType: 'contribution',
    entityId: newId,
    fromState: null,
    toState: 'committed',
    actorId: user.id,
    reason: null,
  })
  return newId
}

export async function transitionContribution(deps: ContributionsDeps, id: string, input: TransitionInput, user: UserRow) {
  const projectId = await deps.db.transaction(tx => transitionContributionInTransaction(deps, tx, id, input, user))
  deps.events?.publish(projectId)
  log('info', 'contribution transitioned', { contributionId: id, userId: user.id, to: input.to })
  const detail = await deps.projects.loadDetail(deps.db, projectId)
  return detail?.contributions.find(c => c.id === id)
}

export async function transitionContributionInTransaction(
  deps: ContributionMutationDeps, tx: Tx, id: string, input: TransitionInput, user: UserRow, requireOwn = false,
) {
  const { to } = input
  const initial = await deps.contributions.findContribution(tx, id)
  if (!initial) throw contributionNotFound()
  const project = await deps.projects.findProject(tx, initial.projectId, { lock: true })
  const contribution = await deps.contributions.findContribution(tx, id, { lock: true })
  if (!contribution || (requireOwn && contribution.contributorId !== user.id)) throw contributionNotFound()
  const need = await deps.contributions.findNeed(tx, contribution.needItemId)
  if (!project || !need) throw contributionNotFound()
  const ownWithdrawal = user.id === contribution.contributorId && contribution.status === 'committed' && to === 'cancelled'
  if (!canViewProject(project, user) && !(project.hiddenAt && ownWithdrawal)) throw contributionNotFound()

  ensure(canTransitionContribution(contribution, to, project, need.kind, user))
  if (to === 'confirmed' && need.kind === 'money' && need.unit === 'VND' &&
    !(await fitsMoneyConfirmationTotal(tx, { projectId: project.id, needItemId: need.id, amountVnd: contribution.quantity }, { alreadyCommitted: true })))
    throw moneyTotalOutOfRange()
  const changed = await deps.contributions.setContributionStatus(tx, id, contribution.status, to)
  if (!changed) throw new HttpError(409, 'INVALID_TRANSITION', 'Trạng thái đóng góp đã thay đổi.')
  await deps.audit.appendAudit(tx, {
    projectId: project.id,
    entityType: 'contribution',
    entityId: id,
    fromState: contribution.status,
    toState: to,
    actorId: user.id,
    reason: input.note?.trim() || null,
  })
  return project.id
}
