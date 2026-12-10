import { isDeepStrictEqual } from 'node:util'
import { canViewProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import { ACCEPTING_STATUSES, PUBLIC_PROJECT_STATUSES, type ProjectRow, type UserRow } from '@gomnang/domain/types.ts'
import { validateNeedTargetQty, validatePayout, validateProjectGoal } from '@gomnang/domain/validate-project.ts'
import { toNeedItems } from '@gomnang/domain/views.ts'
import type { ChangeProjectInput, ChangeRequestSnapshot, ReviewChangeInput, StoredProjectChange } from '@gomnang/domain/project-changes.ts'
import { hasCompleteProjectAddress, normalizeProjectAddress, readProjectAddress, type ProjectLocationSnapshot } from '@gomnang/domain/project-address.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import type { ProjectsDeps } from './projects.types.ts'
import * as requests from './project-changes.repository.ts'
import { latestPayoutVersion, samePayout, saveApprovedPayoutChange } from './project-payout.repository.ts'

const missingProject = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
const missingRequest = () => new HttpError(404, 'CHANGE_REQUEST_NOT_FOUND', 'Không tìm thấy đề nghị sửa.')
const notPending = () => new HttpError(409, 'CHANGE_REQUEST_NOT_PENDING', 'Đề nghị sửa đã được xử lý.')
const contentChanged = () => new HttpError(409, 'PROJECT_CONTENT_CHANGED', 'Bản công khai đã đổi. Hãy gửi đề nghị mới.')

function addressFields(snapshot?: ProjectLocationSnapshot) {
  return snapshot && {
    location: snapshot.location,
    wardCode: snapshot.address?.wardCode ?? null,
    addressDetail: snapshot.address?.detail ?? null,
  }
}

function equalSnapshots(expected: ChangeRequestSnapshot, actual: ChangeRequestSnapshot) {
  const { address: expectedAddress, ...expectedFields } = expected
  const { address: actualAddress, ...actualFields } = actual
  return isDeepStrictEqual(expectedFields, actualFields) &&
    isDeepStrictEqual(addressFields(expectedAddress), addressFields(actualAddress))
}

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
  const { address, ...fields } = patch
  const proposed: StoredProjectChange = fields
  const currentAddress = readProjectAddress(project.wardCode, project.addressDetail)
  if (address) {
    before.address = { location: project.location, address: currentAddress }
    const normalized = normalizeProjectAddress(address)
    if (normalized.ok) proposed.address = { location: normalized.location, address: normalized.address }
    else if (expectedBefore) throw contentChanged()
    else Object.assign(errors, normalized.errors)
  } else if (!expectedBefore && !hasCompleteProjectAddress(currentAddress)) {
    errors.address = 'Hãy bổ sung địa chỉ dự án trước khi gửi đề nghị.'
  }
  if (patch.goal !== undefined) {
    before.goal = project.goal
    const goalError = validateProjectGoal(patch.goal)
    if (goalError) errors.goal = goalError
  }
  if (patch.needItems || patch.payout) {
    const { needs, contributions, confirmedMoney } = await deps.projects.loadChildren(exec, [project.id])
    const needById = new Map(toNeedItems(needs, contributions, confirmedMoney).map((need) => [need.id, need]))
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
        const confirmed = need.confirmedQty
        const targetError = validateNeedTargetQty(need.kind, targetQty)
        if (targetError) errors[field] = targetError
        else if (targetQty < confirmed) errors[field] = `Tối thiểu ${confirmed}.`
      })
    }
    if (patch.payout) {
      before.payout = project.payout ?? null
      if (!needs.some((need) => need.kind === 'money')) errors.payout = 'Dự án chưa có hạng mục tiền.'
      Object.assign(errors, validatePayout(patch.payout))
    }
  }
  if (Object.keys(errors).length) throw new HttpError(422, 'VALIDATION_FAILED', 'Đề nghị sửa chưa hợp lệ.', errors)
  if (expectedBefore && !equalSnapshots(expectedBefore, before)) throw contentChanged()
  const payoutChanged = !!patch.payout && !samePayout(before.payout, patch.payout)
  const verified = patch.payout ? await latestPayoutVersion(exec, project.id) : null
  const needsAttestation = !!patch.payout && !samePayout(verified, patch.payout)
  const differs = patch.goal !== before.goal || !isDeepStrictEqual(before.needItems, patch.needItems) ||
    !isDeepStrictEqual(addressFields(before.address), addressFields(proposed.address))
  if (!differs && !payoutChanged && !needsAttestation) {
    throw new HttpError(422, 'VALIDATION_FAILED', 'Hãy thay đổi ít nhất một trường.')
  }
  return { before, proposed, payoutChanged, needsAttestation }
}

export async function requestChange(deps: ProjectsDeps, projectId: string, patch: ChangeProjectInput, viewer: UserRow) {
  return deps.db.transaction(async (tx) => {
    const project = await lockVisibleProject(deps, tx, projectId, viewer)
    ownerOnly(project, viewer)
    assertOpen(project)
    const { before, proposed } = await validatedChange(deps, tx, project, patch)
    const inserted = await requests.insertChangeRequest(tx, { projectId, requestedBy: viewer.id, before, proposed })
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
      const { address, ...patch } = row.proposed
      if (address && !address.address?.detail) throw contentChanged()
      const selection = address?.address
      payoutUpdate = await validatedChange(deps, tx, project, {
        ...patch,
        address: selection?.detail
          ? { provinceCode: selection.provinceCode, wardCode: selection.wardCode, detail: selection.detail }
          : undefined,
      }, row.before)
      for (const need of [...(row.proposed.needItems ?? [])].sort((one, two) => one.id.localeCompare(two.id))) {
        await requests.updateTarget(tx, projectId, need.id, need.targetQty)
      }
      await requests.applyProjectFields(tx, projectId, { goal: patch.goal, payout: patch.payout, ...addressFields(address) })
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
