import { SHIFT_KINDS, type NeedKind, type ProjectInput, type PayoutInput } from './types.ts'
import { findBank } from './banks.ts'

/**
 * Quy tắc hợp lệ của một dự án (US-1) — dùng chung cho trình duyệt và máy chủ.
 *
 * Hàm thuần: không đụng DOM, database hay đồng hồ hệ thống. Mọi thứ phụ thuộc bên ngoài
 * (ngày hôm nay, ai đang thao tác) đều được
 * truyền vào qua `ctx`, nên test cho kết quả giống nhau ở mọi thời điểm chạy.
 *
 * Ở trình duyệt hàm này chỉ để báo lỗi sớm. Máy chủ gọi lại đúng hàm này trước khi ghi
 * dữ liệu — client không bao giờ là chốt chặn.
 */

export type FieldErrors = Record<string, string>

export function validatePayout(payout: PayoutInput | null | undefined): FieldErrors {
  const errors: FieldErrors = {}
  if (!payout || !findBank(payout.bankCode))
    errors['payout.bankCode'] = 'Chọn ngân hàng trong danh mục.'
  if (!payout?.accountName.trim() || payout.accountName.trim().length > 100 || /[\x00-\x1f\x7f]/.test(payout.accountName))
    errors['payout.accountName'] = 'Tên chủ tài khoản cần 1–100 ký tự và không chứa ký tự điều khiển.'
  if (!payout?.accountNumber.trim() || payout.accountNumber.trim().length > 50 || /[\x00-\x1f\x7f]/.test(payout.accountNumber))
    errors['payout.accountNumber'] = 'Số tài khoản cần 1–50 ký tự và không chứa ký tự điều khiển.'
  return errors
}

export type ValidationContext = {
  /** Ngày hôm nay dạng YYYY-MM-DD. */
  today: string
  /** Người điều phối, cũng là người đang tạo hoặc sửa dự án. */
  coordinatorId: string
  /** `false` khi người phụ trách tài chính không tồn tại hoặc chưa xác minh. Bỏ trống khi chưa tra cứu. */
  treasurerIdentityVerified?: boolean
}

/** Ngày hôm nay theo giờ Việt Nam dạng YYYY-MM-DD, không phụ thuộc múi giờ của máy đang chạy. */
export function todayInVietnam(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now)
}

export const MIN_NAME_LENGTH = 8
export const MAX_GOAL_LENGTH = 2_000
export const MAX_MONEY_TARGET_QTY = 10_000_000
export const MAX_NON_MONEY_TARGET_QTY = Number.MAX_SAFE_INTEGER
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

export function validateProjectGoal(goal: string): string | null {
  const length = goal.trim().length
  if (length === 0) return 'Mục tiêu là bắt buộc.'
  if (length > MAX_GOAL_LENGTH) return 'Mục tiêu tối đa 2.000 ký tự.'
  return null
}

export function validateNeedTargetQty(kind: NeedKind, targetQty: number): string | null {
  if (!Number.isInteger(targetQty) || targetQty < 1) return 'Số lượng phải là số nguyên lớn hơn 0.'
  if (kind === 'money' && targetQty > MAX_MONEY_TARGET_QTY) return 'Mỗi hạng mục tiền tối đa 10.000.000 VND.'
  if (!Number.isSafeInteger(targetQty)) return 'Chỉ tiêu tối đa 9.007.199.254.740.991.'
  return null
}

export function validateProject(input: ProjectInput, ctx: ValidationContext): FieldErrors {
  const errors: FieldErrors = {}

  const name = input.name.trim()
  if (!name) errors.name = 'Tên dự án là bắt buộc.'
  else if (name.length < MIN_NAME_LENGTH)
    errors.name = `Tên dự án cần ít nhất ${MIN_NAME_LENGTH} ký tự để người đọc biết dự án làm gì.`

  const goalError = validateProjectGoal(input.goal)
  if (goalError) errors.goal = goalError

  if (!input.beneficiaryGroup.trim()) errors.beneficiaryGroup = 'Cần nêu nhóm thụ hưởng.'

  if (!input.location.trim())
    errors.location = 'Cần nêu địa điểm cụ thể — chỉ ghi tên quận là chưa đủ để người đóng góp tới nơi.'

  if (!input.startDate) errors.startDate = 'Chọn ngày bắt đầu.'
  else if (input.startDate < ctx.today) errors.startDate = 'Ngày bắt đầu không được ở quá khứ.'

  if (!input.endDate) errors.endDate = 'Chọn ngày kết thúc.'
  else if (input.startDate && input.endDate < input.startDate)
    errors.endDate = 'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.'

  if (input.needItems.length === 0) {
    errors.needItems = 'Cần ít nhất một hạng mục nhu cầu — người đóng góp phải biết dự án đang thiếu gì.'
  }

  input.needItems.forEach((item, i) => {
    if (!item.label.trim()) errors[`needItems.${i}.label`] = 'Nhập tên hạng mục.'
    if (item.kind !== 'money' && !item.unit.trim()) errors[`needItems.${i}.unit`] = 'Nhập đơn vị: phần, hộp, người...'
    const targetError = validateNeedTargetQty(item.kind, item.targetQty)
    if (targetError) errors[`needItems.${i}.targetQty`] = targetError

    const shift = item.shift
    if (!shift) return
    if (!SHIFT_KINDS.includes(item.kind)) {
      errors[`needItems.${i}.shift`] = 'Chỉ nhu cầu công sức hoặc kỹ năng mới có ca làm việc.'
      return
    }
    if (!DATE.test(shift.date)) errors[`needItems.${i}.shiftDate`] = 'Chọn ngày của ca.'
    else if ((input.startDate && shift.date < input.startDate) || (input.endDate && shift.date > input.endDate))
      errors[`needItems.${i}.shiftDate`] = 'Ngày của ca phải nằm trong thời gian dự án.'
    if (!TIME.test(shift.start) || !TIME.test(shift.end)) errors[`needItems.${i}.shiftTime`] = 'Nhập giờ bắt đầu và kết thúc.'
    else if (shift.end <= shift.start) errors[`needItems.${i}.shiftTime`] = 'Giờ kết thúc phải sau giờ bắt đầu.'
    if (shift.place.trim().length < 3)
      errors[`needItems.${i}.shiftPlace`] = 'Ghi điểm tập kết cụ thể để tình nguyện viên tìm tới.'
  })

  const hasMoneyItem = input.needItems.some((item) => item.kind === 'money')
  if (hasMoneyItem) {
    Object.assign(errors, validatePayout(input.payout))
  }

  return errors
}
