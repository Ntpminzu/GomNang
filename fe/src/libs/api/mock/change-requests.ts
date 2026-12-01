import type { ChangeRequestDetail, ChangeRequestQueueItem, ChangeReviewInput, ChangeSet } from '@gomnang/domain/change-request.ts'
import { requireProjectUser } from '@gomnang/domain/rules.ts'
import { ensure } from './store.ts'
import { validateChangeSet } from '@gomnang/domain/change-request.ts'
import { PUBLIC_PROJECT_STATUSES } from '@gomnang/domain/types.ts'
import { toNeedItems, userRef } from '@gomnang/domain/views.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { appendAudit, findVisibleProject, network, now, readStore, requireUser, usersMap, writeStore, type Store } from './store.ts'

/** Mock của kế hoạch SCRUM-32: một đề nghị chờ mỗi dự án; bản công khai chỉ đổi khi verifier độc lập duyệt. */
const requests = (store: Store) => (store.changeRequests ??= [])
const notFound = () => new ApiError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Không tìm thấy đề nghị sửa.')

function snapshot(store: Store, projectId: string) {
  const project = store.projects.find((p) => p.id === projectId)!
  return { goal: project.goal, needs: toNeedItems(store.needs.filter((n) => n.projectId === projectId), store.contributions), payout: project.payout ?? null }
}

export async function submitChangeRequest(projectId: string, input: ChangeSet, mode: DemoMode = 'normal'): Promise<ChangeRequestDetail> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  ensure(requireProjectUser(user))
  if (project.coordinatorId !== user.id) throw new ApiError(403, 'NOT_COORDINATOR', 'Chỉ chủ dự án được đề nghị sửa.')
  if (!PUBLIC_PROJECT_STATUSES.includes(project.status) || ['completed', 'cancelled'].includes(project.status) || project.hiddenAt)
    throw new ApiError(409, 'PROJECT_NOT_EDITABLE', 'Chỉ đề nghị sửa được dự án đang công khai và chưa kết thúc.')
  if (requests(store).some((r) => r.projectId === projectId && r.status === 'pending')) throw new ApiError(409, 'CHANGE_REQUEST_PENDING', 'Dự án đang có một đề nghị sửa chờ duyệt.')
  const current = snapshot(store, projectId)
  const errors = validateChangeSet(input, current)
  if (Object.keys(errors).length > 0) throw new ApiError(422, 'VALIDATION_FAILED', 'Đề nghị sửa chưa hợp lệ.', errors)
  const before: ChangeSet = {
    ...(input.goal !== undefined ? { goal: current.goal } : {}),
    ...(input.needItems ? { needItems: input.needItems.map((i) => ({ id: i.id, targetQty: current.needs.find((n) => n.id === i.id)!.targetQty })) } : {}),
    ...(input.payout && current.payout ? { payout: current.payout } : {}),
  }
  const request: ChangeRequestDetail = { id: crypto.randomUUID(), projectId, status: 'pending', before, proposed: input, createdAt: now(), requestedBy: userRef(usersMap(store), user.id), reason: null, decidedAt: null }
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
  if (request.status !== 'pending') throw new ApiError(409, 'CHANGE_REQUEST_DECIDED', 'Đề nghị này đã được xử lý.')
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
  const request = requests(store).find((r) => r.id === requestId && r.projectId === projectId)
  const project = store.projects.find((p) => p.id === projectId)
  if (!request || !project) throw notFound()
  if (project.coordinatorId === user.id) throw new ApiError(403, 'CONFLICT_OF_INTEREST', 'Bạn là người điều phối dự án này.')
  if (user.role !== 'verifier') throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh duyệt được đề nghị sửa.')
  if (request.status !== 'pending') throw new ApiError(409, 'CHANGE_REQUEST_DECIDED', 'Đề nghị này đã được xử lý.')
  const reason = input.reason?.trim() || null
  if (input.decision === 'reject' && !reason) throw new ApiError(422, 'REASON_REQUIRED', 'Ghi lý do trả lại đề nghị.')
  if (input.decision === 'approve') {
    // Kiểm lại lúc duyệt: số đã xác nhận có thể đã tăng sau khi gửi (kế hoạch 32 → 422, giữ yêu cầu chờ).
    const errors = validateChangeSet(request.proposed, snapshot(store, projectId))
    if (Object.keys(errors).length > 0) throw new ApiError(422, 'VALIDATION_FAILED', 'Đề nghị không còn hợp lệ với số đã xác nhận.', errors)
    if (request.proposed.goal !== undefined) project.goal = request.proposed.goal
    for (const item of request.proposed.needItems ?? []) store.needs.find((n) => n.id === item.id)!.targetQty = item.targetQty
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
