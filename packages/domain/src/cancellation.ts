import type { Contribution, NeedItem } from './types.ts'

export const needsDispositionPlanFromTotals = (needs: Pick<NeedItem, 'kind' | 'confirmedQty'>[]) =>
  needs.some(({ kind, confirmedQty }) => (kind === 'money' || kind === 'goods') && confirmedQty > 0)

/** Phương án xử lý khi huỷ (DA-12, C5): 10–1000 ký tự sau trim, công khai cùng lý do huỷ. */
export const DISPOSITION_PLAN = { min: 10, max: 1000 } as const

/** Bắt buộc phương án khi dự án đã có ít nhất một khoản Đã xác nhận (tiền hoặc hiện vật). */
export const needsDispositionPlan = (contributions: Pick<Contribution, 'status'>[]) => contributions.some((c) => c.status === 'confirmed')

export function validateDispositionPlan(plan: string | undefined, required: boolean): string | null {
  const length = (plan ?? '').trim().length
  if (length === 0) return required ? 'Dự án đã nhận đóng góp được xác nhận: cần ghi phương án xử lý.' : null
  if (length < DISPOSITION_PLAN.min || length > DISPOSITION_PLAN.max) return `Phương án xử lý cần ${DISPOSITION_PLAN.min}–${DISPOSITION_PLAN.max} ký tự.`
  return null
}
