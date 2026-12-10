import type { ChangeRequestDetail, ChangeRequestQueueItem, ChangeReviewInput, ChangeSet, ChangeSnapshot, ProposedChangeSnapshot } from '@gomnang/domain/change-request.ts'
import { requireProjectUser } from '@gomnang/domain/rules.ts'
import { ensure } from './store.ts'
import { validateChangeSet } from '@gomnang/domain/change-request.ts'
import { MAX_GOAL_LENGTH } from '@gomnang/domain/validate-project.ts'
import { ACCEPTING_STATUSES, PUBLIC_PROJECT_STATUSES } from '@gomnang/domain/types.ts'
import { normalizeProjectAddress, readProjectAddress, type ProjectLocationSnapshot } from '@gomnang/domain/project-address.ts'
import { toNeedItems, userRef } from '@gomnang/domain/views.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { appendAudit, findVisibleProject, network, now, preserveLegacySubmissionSnapshots, readStore, requireProjectAddress, requireUser, usersMap, writeStore, type Store } from './store.ts'

/** Mock của kế hoạch SCRUM-32: một đề nghị chờ mỗi dự án; bản công khai chỉ đổi khi verifier độc lập duyệt. */
const requests = (store: Store) => (store.changeRequests ??= [])
const notFound = () => new ApiError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Không tìm thấy đề nghị sửa.')

function snapshot(store: Store, projectId: string) {
  const project = store.projects.find((p) => p.id === projectId)!
  return {
    goal: project.goal, needs: toNeedItems(store.needs.filter((n) => n.projectId === projectId), store.contributions), payout: project.payout ?? null,
    location: project.location, address: readProjectAddress(project.wardCode, project.addressDetail),
  }
}

function beforeChange(input: ProposedChangeSnapshot, current: ReturnType<typeof snapshot>): ChangeRequestDetail['before'] {
  return {
    ...(input.goal !== undefined ? { goal: current.goal } : {}),
    ...(input.needItems ? { needItems: input.needItems.map((item) => ({ id: item.id, targetQty: current.needs.find((need) => need.id === item.id)!.targetQty })) } : {}),
    ...(input.payout ? { payout: current.payout } : {}),
    ...(input.address ? { address: { location: current.location, address: current.address } } : {}),
  }
}

function validateChangeRequest(input: ChangeSet, current: ChangeSnapshot) {
  const errors = validateChangeSet(input, current)
  const seen = new Set<string>()
  input.needItems?.forEach(({ id }, index) => {
    if (seen.has(id) || !current.needs.some((need) => need.id === id)) {
      errors[`needItems.${index}.id`] = 'Hạng mục phải thuộc dự án và chỉ xuất hiện một lần.'
    } else if (errors[`needItems.${id}.targetQty`]) {
      errors[`needItems.${index}.targetQty`] = errors[`needItems.${id}.targetQty`]
    }
    delete errors[`needItems.${id}.targetQty`]
    seen.add(id)
  })
  if (Object.keys(errors).length > 0) throw new ApiError(422, 'VALIDATION_FAILED', 'Đề nghị sửa chưa hợp lệ.', errors)
}

const addressValues = (value: ProjectLocationSnapshot | undefined) => value ? [value.location, value.address?.wardCode, value.address?.detail] : null
const contentChanged = () => new ApiError(409, 'PROJECT_CONTENT_CHANGED', 'Bản công khai đã đổi. Hãy gửi đề nghị mới.')

export async function submitChangeRequest(projectId: string, raw: ChangeSet, mode: DemoMode = 'normal'): Promise<ChangeRequestDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  ensure(requireProjectUser(user))
  if (project.coordinatorId !== user.id) throw new ApiError(403, 'NOT_ALLOWED', 'Chỉ chủ dự án được đề nghị sửa.')
  if (!ACCEPTING_STATUSES.includes(project.status) || project.hiddenAt)
    throw new ApiError(409, 'PROJECT_NOT_ACCEPTING', 'Dự án hiện không nhận đề nghị sửa.')
  if (requests(store).some((r) => r.projectId === projectId && r.status === 'pending')) throw new ApiError(409, 'CHANGE_REQUEST_PENDING', 'Dự án đang có một đề nghị sửa chờ duyệt.')
  const { address: addressInput, ...otherFields } = raw
  const input = otherFields.goal === undefined ? otherFields : { ...otherFields, goal: otherFields.goal.trim() }
  if (input.goal !== undefined && input.goal.length > MAX_GOAL_LENGTH)
    throw new ApiError(400, 'BAD_REQUEST', 'Dữ liệu không hợp lệ.', { goal: 'Mục tiêu tối đa 2.000 ký tự.' })
  const address = addressInput !== undefined ? requireProjectAddress(addressInput) : undefined
  const current = snapshot(store, projectId)
  validateChangeRequest({ ...input, address: addressInput }, current)
  const proposed = { ...input, ...(address ? { address: { location: address.location, address: address.address } } : {}) }
  const before = beforeChange(proposed, current)
  if (proposed.address && !proposed.needItems && !proposed.payout && proposed.goal === before.goal &&
    JSON.stringify(addressValues(proposed.address)) === JSON.stringify(addressValues(before.address))) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Hãy thay đổi ít nhất một trường.')
  }
  const request: ChangeRequestDetail = { id: crypto.randomUUID(), projectId, status: 'pending', before, proposed, createdAt: now(), requestedBy: userRef(usersMap(store), user.id), reason: null, decidedAt: null }
  requests(store).push(request)
  writeStore(store)
  return request
}

export async function listChangeRequests(projectId: string, mode: DemoMode = 'normal'): Promise<{ items: ChangeRequestDetail[] }> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  if (project.coordinatorId !== user.id && user.role !== 'verifier') throw notFound()
  return { items: requests(store).filter((r) => r.projectId === projectId).reverse() }
}

export async function getChangeRequest(projectId: string, requestId: string, mode: DemoMode = 'normal'): Promise<ChangeRequestDetail> {
  const { items } = await listChangeRequests(projectId, mode)
  const item = items.find((request) => request.id === requestId)
  if (!item) throw notFound()
  return item
}

export async function withdrawChangeRequest(projectId: string, requestId: string, mode: DemoMode = 'normal'): Promise<ChangeRequestDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const request = requests(store).find((r) => r.id === requestId && r.projectId === projectId)
  if (!request || store.projects.find((p) => p.id === projectId)?.coordinatorId !== user.id) throw notFound()
  ensure(requireProjectUser(user))
  if (request.status !== 'pending') throw new ApiError(409, 'CHANGE_REQUEST_NOT_PENDING', 'Đề nghị này đã được xử lý.')
  request.status = 'withdrawn'
  request.decidedAt = now()
  writeStore(store)
  return request
}

export async function listPendingChangeRequests(mode: DemoMode = 'normal'): Promise<{ items: ChangeRequestQueueItem[] }> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  if (user.role !== 'verifier') throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh xem được đề nghị sửa.')
  const items = requests(store).flatMap((r) => {
    const project = store.projects.find((p) => p.id === r.projectId)
    return r.status === 'pending' && project && !project.hiddenAt && project.coordinatorId !== user.id
      ? [{ id: r.id, projectId: r.projectId, createdAt: r.createdAt, projectName: project.name }]
      : []
  })
  return { items: mode === 'empty' ? [] : items }
}

export async function reviewChangeRequest(projectId: string, requestId: string, input: ChangeReviewInput, mode: DemoMode = 'normal'): Promise<ChangeRequestDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  if (project.coordinatorId === user.id) throw new ApiError(403, 'CONFLICT_OF_INTEREST', 'Bạn là người điều phối dự án này.')
  if (user.role !== 'verifier') throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh duyệt được đề nghị sửa.')
  if (project.hiddenAt || !PUBLIC_PROJECT_STATUSES.includes(project.status)) throw notFound()
  const request = requests(store).find((r) => r.id === requestId && r.projectId === projectId)
  if (!request) throw notFound()
  if (request.status !== 'pending') throw new ApiError(409, 'CHANGE_REQUEST_NOT_PENDING', 'Đề nghị này đã được xử lý.')
  const reason = input.reason?.trim() || null
  if (input.decision === 'reject' && !reason) throw new ApiError(422, 'REASON_REQUIRED', 'Ghi lý do trả lại đề nghị.')
  if (input.decision === 'approve') {
    if (!ACCEPTING_STATUSES.includes(project.status))
      throw new ApiError(409, 'PROJECT_NOT_ACCEPTING', 'Dự án hiện không nhận đề nghị sửa.')
    const current = snapshot(store, projectId)
    const { address, ...otherFields } = request.proposed
    const proposedAddress = address?.address
    const addressInput = proposedAddress ? { provinceCode: proposedAddress.provinceCode, wardCode: proposedAddress.wardCode, detail: proposedAddress.detail ?? '' } : undefined
    if (address && (!addressInput || !normalizeProjectAddress(addressInput).ok)) throw contentChanged()
    validateChangeRequest({ ...otherFields, ...(addressInput ? { address: addressInput } : {}) }, {
      goal: current.goal, needs: current.needs, payout: current.payout,
    })
    const before = beforeChange(request.proposed, current)
    const original = request.before
    const payoutValues = (payout: typeof before.payout) => payout ? [payout.bankCode, payout.accountName, payout.accountNumber] : null
    if (before.goal !== original.goal
      || JSON.stringify(before.needItems) !== JSON.stringify(original.needItems)
      || JSON.stringify(payoutValues(before.payout)) !== JSON.stringify(payoutValues(original.payout))
      || JSON.stringify(addressValues(before.address)) !== JSON.stringify(addressValues(original.address))) {
      throw contentChanged()
    }
    preserveLegacySubmissionSnapshots(store, project)
    if (request.proposed.goal !== undefined) project.goal = request.proposed.goal
    for (const item of request.proposed.needItems ?? []) store.needs.find((n) => n.id === item.id)!.targetQty = item.targetQty
    if (address && proposedAddress) {
      project.location = address.location
      project.wardCode = proposedAddress.wardCode
      project.addressDetail = proposedAddress.detail
    }
    if (request.proposed.payout) {
      project.payout = request.proposed.payout
      project.payoutChangedAt = now()
    }
    appendAudit(store, { projectId, entityType: 'project', entityId: projectId, fromState: project.status, toState: project.status, actorId: user.id, reason: 'Duyệt đề nghị sửa dự án' })
  }
  request.status = input.decision === 'approve' ? 'approved' : 'rejected'
  request.reason = reason
  request.decidedAt = now()
  writeStore(store)
  return request
}
