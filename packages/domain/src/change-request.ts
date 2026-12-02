import type { NeedItem, PayoutInput, UserRef } from './types.ts'
import { validateNeedTargetQty, validatePayout, validateProjectGoal, type FieldErrors } from './validate-project.ts'

/**
 * Đề nghị sửa dự án đã công khai (DA-13, SCRUM-32/33) theo kế hoạch của An: docs/superpowers/plans/2026-12-01-scrum-32.md.
 * Chỉ sửa mục tiêu, chỉ tiêu từng nhu cầu, tài khoản nhận tiền; body chỉ chứa nhóm được đề nghị.
 */
export const PAYOUT_CHANGE_BANNER_DAYS = 30

/** Body POST và hai phía before/proposed của response: nhóm nào không đổi thì không có. */
export type ChangeSet = { goal?: string; needItems?: { id: string; targetQty: number }[]; payout?: PayoutInput }

export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'

export type ChangeRequestDetail = {
  id: string
  projectId: string
  status: ChangeRequestStatus
  before: Omit<ChangeSet, 'payout'> & { payout?: PayoutInput | null }
  proposed: ChangeSet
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
export type ChangeSnapshot = { goal: string; needs: Pick<NeedItem, 'id' | 'label' | 'unit' | 'kind' | 'targetQty' | 'confirmedQty'>[]; payout: PayoutInput | null }

/** Form đầy đủ → ChangeSet chỉ gồm nhóm thật sự đổi. */
export function toChangeSet(form: { goal: string; targets: Record<string, number>; payout: PayoutInput | null }, current: ChangeSnapshot): ChangeSet {
  const set: ChangeSet = {}
  if (form.goal.trim() !== current.goal) set.goal = form.goal.trim()
  const needItems = current.needs.filter((n) => form.targets[n.id] !== n.targetQty).map((n) => ({ id: n.id, targetQty: form.targets[n.id] }))
  if (needItems.length > 0) set.needItems = needItems
  if (form.payout && (current.payout || Object.values(form.payout).some((value) => value.trim()))
    && JSON.stringify(form.payout) !== JSON.stringify(current.payout)) set.payout = form.payout
  return set
}

/** Kiểm như máy chủ: có ít nhất một thay đổi, chỉ tiêu không thấp hơn số đã xác nhận, tiền ≤ 10 triệu, tài khoản hợp lệ. */
export function validateChangeSet(set: ChangeSet, current: ChangeSnapshot): FieldErrors {
  const errors: FieldErrors = {}
  if (set.goal === undefined && !set.needItems && !set.payout) errors.goal = 'Chưa có thay đổi nào so với bản đang công khai.'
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
