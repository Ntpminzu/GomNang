import type { NeedItem, PayoutInput, UserRef } from './types.ts'
import { hasCompleteProjectAddress, normalizeProjectAddress, type ProjectAddressInput, type ProjectAddressView, type ProjectLocationSnapshot } from './project-address.ts'
import { validateNeedTargetQty, validatePayout, validateProjectGoal, type FieldErrors } from './validate-project.ts'

/**
 * Đề nghị sửa dự án đã công khai (DA-13, SCRUM-32/33) theo kế hoạch của An: docs/superpowers/plans/2026-12-01-scrum-32.md.
 * Body chỉ chứa các nhóm mục tiêu, chỉ tiêu, tài khoản hoặc địa chỉ được đề nghị.
 */
export const PAYOUT_CHANGE_BANNER_DAYS = 30

/** Body POST và ảnh chụp trong response chỉ chứa các nhóm được đề nghị. */
export type ChangeSet = { goal?: string; needItems?: { id: string; targetQty: number }[]; payout?: PayoutInput; address?: ProjectAddressInput }
export type ProposedChangeSnapshot = Omit<ChangeSet, 'address'> & { address?: ProjectLocationSnapshot }
export type ChangeBeforeSnapshot = Omit<ProposedChangeSnapshot, 'payout'> & { payout?: PayoutInput | null }

export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'

export type ChangeRequestDetail = {
  id: string
  projectId: string
  status: ChangeRequestStatus
  before: ChangeBeforeSnapshot
  proposed: ProposedChangeSnapshot
  createdAt: string
  requestedBy: UserRef
  decidedBy?: UserRef | null
  /** Lý do trả lại. */
  reason: string | null
  decidedAt: string | null
}

/** Một dòng của GET /verification-change-requests?status=pending. */
export type ChangeRequestQueueItem = Pick<ChangeRequestDetail, 'id' | 'projectId' | 'createdAt'> & { projectName: string }

export type ChangeReviewInput = { decision: 'approve' | 'reject'; reason?: string }

/** Bản đang công khai mà FE có trong ProjectDetail. */
export type ChangeSnapshot = {
  goal: string
  needs: Pick<NeedItem, 'id' | 'label' | 'unit' | 'kind' | 'targetQty' | 'confirmedQty'>[]
  payout: PayoutInput | null
  location?: string
  address?: ProjectAddressView | null
}

/** Form đầy đủ → ChangeSet chỉ gồm nhóm thật sự đổi. */
export function toChangeSet(form: { goal: string; targets: Record<string, number>; payout: PayoutInput | null; address?: ProjectAddressInput }, current: ChangeSnapshot): ChangeSet {
  const set: ChangeSet = {}
  if (form.goal.trim() !== current.goal) set.goal = form.goal.trim()
  const needItems = current.needs.filter((n) => form.targets[n.id] !== n.targetQty).map((n) => ({ id: n.id, targetQty: form.targets[n.id] }))
  if (needItems.length > 0) set.needItems = needItems
  if (form.payout && (current.payout || Object.values(form.payout).some((value) => value.trim()))
    && JSON.stringify(form.payout) !== JSON.stringify(current.payout)) set.payout = form.payout
  if (form.address && (form.address.provinceCode !== current.address?.provinceCode ||
    form.address.wardCode !== current.address?.wardCode || form.address.detail.trim() !== current.address?.detail)) {
    set.address = form.address
  }
  return set
}

/** Kiểm như máy chủ: có ít nhất một thay đổi, chỉ tiêu không thấp hơn số đã xác nhận, tiền ≤ 10 triệu, tài khoản hợp lệ. */
export function validateChangeSet(set: ChangeSet, current: ChangeSnapshot): FieldErrors {
  const errors: FieldErrors = {}
  if (set.goal === undefined && !set.needItems && !set.payout && !set.address)
    errors.goal = 'Chưa có thay đổi nào so với bản đang công khai.'
  if (set.address) {
    const normalized = normalizeProjectAddress(set.address)
    if (!normalized.ok) Object.assign(errors, normalized.errors)
  } else if ('address' in current && !hasCompleteProjectAddress(current.address)) {
    errors.address = 'Hãy bổ sung địa chỉ dự án trước khi gửi đề nghị.'
  }
  if (set.goal !== undefined) {
    const goalError = validateProjectGoal(set.goal)
    if (goalError) errors.goal = goalError
  }
  for (const item of set.needItems ?? []) {
    const need = current.needs.find((n) => n.id === item.id)
    const key = `needItems.${item.id}.targetQty`
    if (!need) {
      errors[key] = 'Hạng mục không còn tồn tại.'
      continue
    }
    const targetError = validateNeedTargetQty(need.kind, item.targetQty)
    if (targetError) errors[key] = targetError
    else if (item.targetQty < need.confirmedQty)
      errors[key] = `Không thấp hơn số đã xác nhận (${need.confirmedQty.toLocaleString('vi-VN')} ${need.unit}).`
  }
  if (set.payout) Object.assign(errors, validatePayout(set.payout))
  return errors
}
