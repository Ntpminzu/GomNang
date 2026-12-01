import type { NeedItem, PayoutInput, UserRef } from './types.ts'
import { validatePayout, type FieldErrors } from './validate-project.ts'

/**
 * Đề nghị sửa dự án đã công khai (DA-13, SCRUM-32/33). Chỉ sửa mục tiêu, mức kêu gọi từng nhu cầu và tài khoản nhận tiền;
 * bản công khai chỉ đổi khi verifier duyệt. Đề xuất của FE — An chốt khi làm BE 32.
 */
export const EDIT_GOAL_MAX = 2000
export const PAYOUT_CHANGE_BANNER_DAYS = 30

export type EditRequestInput = {
  goal: string
  needTargets: { needItemId: string; targetQty: number }[]
  /** null khi dự án không có nhu cầu tiền. */
  payout: PayoutInput | null
}

export type EditRequestStatus = 'pending' | 'approved' | 'rejected'

/** Bản đang công khai lúc gửi đề nghị, để verifier so sánh. */
export type EditRequestSnapshot = {
  goal: string
  needs: { needItemId: string; label: string; unit: string; kind: NeedItem['kind']; targetQty: number; confirmedQty: number }[]
  payout: PayoutInput | null
}

export type EditRequest = {
  id: string
  projectId: string
  status: EditRequestStatus
  submittedAt: string
  submittedBy: UserRef
  current: EditRequestSnapshot
  proposed: EditRequestInput
  decision: { by: UserRef; at: string; reason: string | null } | null
}

/** Một dòng hàng chờ duyệt đề nghị sửa của verifier. */
export type EditRequestQueueItem = EditRequest & { projectName: string; coordinator: UserRef }

export type EditReviewInput = { decision: 'approve' | 'reject'; reason?: string }

/** Kiểm như máy chủ: mục tiêu không rỗng, mức kêu gọi không thấp hơn số đã xác nhận, tiền ≤ 10 triệu, tài khoản hợp lệ khi có nhu cầu tiền. */
export function validateEditRequest(input: EditRequestInput, current: EditRequestSnapshot): FieldErrors {
  const errors: FieldErrors = {}
  const goal = input.goal.trim()
  if (goal.length === 0 || goal.length > EDIT_GOAL_MAX) errors.goal = `Mục tiêu cần 1–${EDIT_GOAL_MAX} ký tự.`
  input.needTargets.forEach((t, i) => {
    const need = current.needs.find((n) => n.needItemId === t.needItemId)
    if (!need) errors[`needTargets.${i}.targetQty`] = 'Hạng mục không còn tồn tại.'
    else if (!Number.isInteger(t.targetQty) || t.targetQty < Math.max(1, need.confirmedQty))
      errors[`needTargets.${i}.targetQty`] = `Không thấp hơn số đã xác nhận (${need.confirmedQty.toLocaleString('vi-VN')} ${need.unit}).`
    else if (need.kind === 'money' && t.targetQty > 10_000_000) errors[`needTargets.${i}.targetQty`] = 'Mỗi hạng mục tiền tối đa 10.000.000 VND.'
  })
  if (current.needs.some((n) => n.kind === 'money')) Object.assign(errors, validatePayout(input.payout))
  return errors
}

/** Có thay đổi gì so với bản công khai không — gửi đề nghị không đổi gì là vô ích. */
export function editRequestChanges(input: EditRequestInput, current: EditRequestSnapshot) {
  return {
    goal: input.goal.trim() !== current.goal,
    needs: new Set(input.needTargets.filter((t) => current.needs.find((n) => n.needItemId === t.needItemId)?.targetQty !== t.targetQty).map((t) => t.needItemId)),
    payout: JSON.stringify(input.payout) !== JSON.stringify(current.payout),
  }
}
