import { validateEditRequest, type EditRequest, type EditRequestInput, type EditRequestQueueItem, type EditRequestSnapshot, type EditReviewInput } from '@gomnang/domain/edit-request.ts'
import { PUBLIC_PROJECT_STATUSES, type ProjectRow } from '@gomnang/domain/types.ts'
import { toNeedItems, userRef } from '@gomnang/domain/views.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { appendAudit, findVisibleProject, network, now, readStore, requireUser, usersMap, writeStore, type Store } from './store.ts'

/** Mock của đề xuất contract SCRUM-32: một đề nghị chờ mỗi dự án, verifier độc lập duyệt rồi mới áp vào bản công khai. */
function snapshotOf(store: Store, project: ProjectRow): EditRequestSnapshot {
  const needs = toNeedItems(store.needs.filter((n) => n.projectId === project.id), store.contributions)
  return {
    goal: project.goal,
    needs: needs.map((n) => ({ needItemId: n.id, label: n.label, unit: n.unit, kind: n.kind, targetQty: n.targetQty, confirmedQty: n.confirmedQty })),
    payout: project.payout ?? null,
  }
}

export async function submitEditRequest(projectId: string, input: EditRequestInput, mode: DemoMode = 'normal'): Promise<EditRequest> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  if (project.coordinatorId !== user.id) throw new ApiError(403, 'NOT_COORDINATOR', 'Chỉ chủ dự án được đề nghị sửa.')
  if (!PUBLIC_PROJECT_STATUSES.includes(project.status) || project.status === 'completed' || project.status === 'cancelled' || project.hiddenAt)
    throw new ApiError(409, 'PROJECT_NOT_EDITABLE', 'Chỉ đề nghị sửa được dự án đang công khai và chưa kết thúc.')
  const requests = (store.editRequests ??= [])
  if (requests.some((r) => r.projectId === projectId && r.status === 'pending'))
    throw new ApiError(409, 'EDIT_REQUEST_PENDING', 'Dự án đang có một đề nghị sửa chờ duyệt.')
  const current = snapshotOf(store, project)
  const errors = validateEditRequest(input, current)
  if (Object.keys(errors).length > 0) throw new ApiError(422, 'VALIDATION_FAILED', 'Đề nghị sửa chưa hợp lệ.', errors)
  const request: EditRequest = {
    id: crypto.randomUUID(),
    projectId,
    status: 'pending',
    submittedAt: now(),
    submittedBy: userRef(usersMap(store), user.id),
    current,
    proposed: { ...input, goal: input.goal.trim() },
    decision: null,
  }
  requests.push(request)
  writeStore(store)
  return request
}

export async function listEditRequests(mode: DemoMode = 'normal'): Promise<EditRequestQueueItem[]> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  if (user.role !== 'verifier') throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh xem được đề nghị sửa.')
  if (mode === 'empty') return []
  const users = usersMap(store)
  return (store.editRequests ?? [])
    .filter((r) => r.status === 'pending')
    .flatMap((r) => {
      const project = store.projects.find((p) => p.id === r.projectId)
      return project && !project.hiddenAt ? [{ ...r, projectName: project.name, coordinator: userRef(users, project.coordinatorId) }] : []
    })
}

export async function reviewEditRequest(id: string, input: EditReviewInput, mode: DemoMode = 'normal'): Promise<EditRequest> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const request = (store.editRequests ?? []).find((r) => r.id === id)
  const project = request && store.projects.find((p) => p.id === request.projectId)
  if (!request || !project) throw new ApiError(404, 'EDIT_REQUEST_NOT_FOUND', 'Không tìm thấy đề nghị sửa.')
  if (user.role !== 'verifier') throw new ApiError(403, 'NOT_VERIFIER', 'Chỉ người xác minh duyệt được đề nghị sửa.')
  if (project.coordinatorId === user.id) throw new ApiError(403, 'CONFLICT_OF_INTEREST', 'Bạn là người điều phối dự án này.')
  if (request.status !== 'pending') throw new ApiError(409, 'EDIT_REQUEST_DECIDED', 'Đề nghị này đã được xử lý.')
  const reason = input.reason?.trim() || null
  if (input.decision === 'reject' && !reason) throw new ApiError(422, 'REASON_REQUIRED', 'Ghi lý do trả lại đề nghị.')
  if (input.decision === 'approve') {
    // Áp bản mới trong cùng "giao dịch" + audit; đổi tài khoản thì ghi mốc để hiện banner 30 ngày.
    project.goal = request.proposed.goal
    for (const t of request.proposed.needTargets) {
      const need = store.needs.find((n) => n.id === t.needItemId)
      if (need) need.targetQty = t.targetQty
    }
    if (JSON.stringify(request.proposed.payout) !== JSON.stringify(project.payout ?? null)) {
      project.payout = request.proposed.payout
      project.payoutChangedAt = now()
    }
    appendAudit(store, { projectId: project.id, entityType: 'project', entityId: project.id, fromState: project.status, toState: project.status, actorId: user.id, reason: 'Duyệt đề nghị sửa dự án' })
  }
  request.status = input.decision === 'approve' ? 'approved' : 'rejected'
  request.decision = { by: userRef(usersMap(store), user.id), at: now(), reason }
  writeStore(store)
  return request
}
