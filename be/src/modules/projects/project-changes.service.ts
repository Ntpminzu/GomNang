import { isDeepStrictEqual } from 'node:util'
import { canViewProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import { ACCEPTING_STATUSES, PUBLIC_PROJECT_STATUSES, type ProjectRow, type UserRow } from '@gomnang/domain/types.ts'
import { MIN_GOAL_LENGTH, validatePayout } from '@gomnang/domain/validate-project.ts'
import type { ChangeProjectInput, ChangeRequestSnapshot, ReviewChangeInput } from '@gomnang/domain/project-changes.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import type { ProjectsDeps } from './projects.types.ts'
import * as requests from './project-changes.repository.ts'
import { latestPayoutVersion, samePayout, saveApprovedPayoutChange } from './project-payout.repository.ts'

const missingProject = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
const missingRequest = () => new HttpError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Không tìm thấy đề nghị sửa.')
const notPending = () => new HttpError(409, 'CHANGE_REQUEST_NOT_PENDING', 'Đề nghị sửa đã được xử lý.')

async function lockVisibleProject(deps: ProjectsDeps, exec: Exec, projectId: string, viewer: UserRow) {
  const project = await deps.projects.findProject(exec, projectId, { lock: true })
  if (!project || !canViewProject(project, viewer)) throw missingProject()
  return project
}

function ownerOnly(project: ProjectRow, viewer: UserRow) {
  ensure(requireProjectUser(viewer))
  if (project.coordinatorId !== viewer.id) throw new HttpError(403, 'NOT_ALLOWED', 'Chỉ chủ dự án được thực hiện thao tác này.')
}

function assertChangeReadable(project: ProjectRow, viewer: UserRow) {
  if (project.coordinatorId === viewer.id) return
  if (viewer.role !== 'verifier' || project.hiddenAt || !PUBLIC_PROJECT_STATUSES.includes(project.status)) throw missingRequest()
}

function assertOpen(project: ProjectRow) {
  if (project.hiddenAt || !ACCEPTING_STATUSES.includes(project.status)) {
    throw new HttpError(409, 'PROJECT_NOT_ACCEPTING', 'Dự án hiện không nhận đề nghị sửa.')
  }
}

async function validatedChange(deps: ProjectsDeps, exec: Exec, project: ProjectRow, patch: ChangeProjectInput,
  expectedBefore?: ChangeRequestSnapshot) {
  const errors: Record<string, string> = {}
  const before: ChangeRequestSnapshot = {}
  if (patch.goal !== undefined) {
    before.goal = project.goal
    if (patch.goal.length < MIN_GOAL_LENGTH) errors.goal = `Mục tiêu cần ít nhất ${MIN_GOAL_LENGTH} ký tự.`
  }
  if (patch.needItems || patch.payout) {
    const { needs, contributions } = await deps.projects.loadChildren(exec, [project.id])
    const needById = new Map(needs.map((need) => [need.id, need]))
    const confirmedByNeed = new Map<string, number>()
    for (const row of contributions) {
      if (row.status === 'confirmed') confirmedByNeed.set(row.needItemId, (confirmedByNeed.get(row.needItemId) ?? 0) + row.quantity)
    }
    if (patch.needItems) {
      const seen = new Set<string>()
      before.needItems = []
      patch.needItems.forEach(({ id, targetQty }, index) => {
        const need = needById.get(id)
        if (!need || seen.has(id)) {
          errors[`needItems.${index}.id`] = 'Hạng mục phải thuộc dự án và chỉ xuất hiện một lần.'
          return
        }
        seen.add(id)
        before.needItems!.push({ id, targetQty: need.targetQty })
        const field = `needItems.${index}.targetQty`
        const confirmed = confirmedByNeed.get(id) ?? 0
        if (!Number.isInteger(targetQty) || targetQty < 1 || targetQty > 10_000_000) {
          errors[field] = 'Chỉ tiêu phải là số nguyên từ 1 đến 10.000.000.'
        } else if (targetQty < confirmed) errors[field] = `Tối thiểu ${confirmed}.`
      })
    }
    if (patch.payout) {
      before.payout = project.payout ?? null
      if (!needs.some((need) => need.kind === 'money')) errors.payout = 'Dự án chưa có hạng mục tiền.'
      Object.assign(errors, validatePayout(patch.payout))
    }
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'VALIDATION_FAILED', 'Đề nghị sửa chưa hợp lệ.', errors)
  if (expectedBefore && !isDeepStrictEqual(expectedBefore, before)) {
    throw new HttpError(409, 'PROJECT_CONTENT_CHANGED', 'Bản công khai đã đổi. Hãy gửi đề nghị mới.')
  }
  const payoutChanged = !!patch.payout && !samePayout(before.payout, patch.payout)
  const verified = patch.payout ? await latestPayoutVersion(exec, project.id) : null
  const needsAttestation = !!patch.payout && !samePayout(verified, patch.payout)
  const differs = patch.goal !== before.goal || !isDeepStrictEqual(before.needItems, patch.needItems)
  if (!differs && !payoutChanged && !needsAttestation) {
    throw new HttpError(422, 'VALIDATION_FAILED', 'Hãy thay đổi ít nhất một trường.')
  }
  return { before, payoutChanged, needsAttestation }
}

export async function requestChange(deps: ProjectsDeps, projectId: string, patch: ChangeProjectInput, viewer: UserRow) {
  return deps.db.transaction(async (tx) => {
    const project = await lockVisibleProject(deps, tx, projectId, viewer)
    ownerOnly(project, viewer)
    assertOpen(project)
    const { before } = await validatedChange(deps, tx, project, patch)
    const inserted = await requests.insertChangeRequest(tx, { projectId, requestedBy: viewer.id, before, proposed: patch })
    if (!inserted) throw new HttpError(409, 'CHANGE_REQUEST_PENDING', 'Dự án đã có đề nghị đang chờ.')
    return requests.changeDetail(tx, inserted)
  })
}

export async function readChanges(deps: ProjectsDeps, projectId: string, viewer: UserRow, requestId?: string) {
  return deps.db.transaction(async (tx) => {
    const project = await lockVisibleProject(deps, tx, projectId, viewer)
    assertChangeReadable(project, viewer)
    if (!requestId) return requests.listChangeRequests(tx, projectId)
    const row = await requests.findChangeRequest(tx, projectId, requestId)
    if (!row) throw missingRequest()
    return requests.changeDetail(tx, row)
  })
}

export async function getChangeQueue(deps: ProjectsDeps, actor: UserRow) {
  if (actor.role !== 'verifier') throw new HttpError(403, 'NOT_VERIFIER', 'Chỉ người xác minh mới xem được hàng chờ.')
  return requests.listChangeQueue(deps.db, actor.id)
}

export async function settleChange(deps: ProjectsDeps, projectId: string, requestId: string,
  actor: UserRow, input: ReviewChangeInput | null) {
  const result = await deps.db.transaction(async (tx) => {
    const project = await lockVisibleProject(deps, tx, projectId, actor)
    if (input) {
      if (project.coordinatorId === actor.id) throw new HttpError(403, 'CONFLICT_OF_INTEREST', 'Bạn không thể tự duyệt đề nghị của mình.')
      if (actor.role !== 'verifier') throw new HttpError(403, 'NOT_VERIFIER', 'Chỉ người xác minh mới được duyệt đề nghị.')
      assertChangeReadable(project, actor)
    } else ownerOnly(project, actor)

    const row = await requests.findChangeRequest(tx, projectId, requestId, true)
    if (!row) throw missingRequest()
    if (row.status !== 'pending') throw notPending()
    const status = !input ? 'withdrawn' : input.decision === 'approve' ? 'approved' : 'rejected'
    const reason = input?.reason?.trim() || null
    if (status === 'rejected' && !reason) throw new HttpError(422, 'REASON_REQUIRED', 'Hãy nhập lý do trả đề nghị.')
    const approved = status === 'approved'
    let payoutUpdate: Awaited<ReturnType<typeof validatedChange>> | null = null
    if (approved) {
      assertOpen(project)
      payoutUpdate = await validatedChange(deps, tx, project, row.proposed, row.before)
      for (const need of [...(row.proposed.needItems ?? [])].sort((one, two) => one.id.localeCompare(two.id))) {
        await requests.updateTarget(tx, projectId, need.id, need.targetQty)
      }
      await requests.applyProjectFields(tx, projectId, { goal: row.proposed.goal, payout: row.proposed.payout })
    }
    const updated = await requests.decideChangeRequest(tx, requestId, status, actor.id, reason)
    if (!updated) throw notPending()
    if (row.proposed.payout && payoutUpdate && (payoutUpdate.payoutChanged || payoutUpdate.needsAttestation)) {
      await saveApprovedPayoutChange(tx, projectId, row.proposed.payout, requestId, updated.decidedAt!, payoutUpdate.payoutChanged)
    }
    await deps.audit.appendAudit(tx, { projectId, actorId: actor.id, entityType: 'project', entityId: requestId,
      fromState: 'change_pending', toState: `change_${status}`, reason })
    return requests.changeDetail(tx, updated)
  })
  if (result.status === 'approved') deps.events?.publish(projectId)
  return result
}
