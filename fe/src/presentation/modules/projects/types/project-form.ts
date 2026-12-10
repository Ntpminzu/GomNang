import { SHIFT_KINDS, type NeedKind, type PayoutInput, type ProjectDetail, type ProjectInput, type Shift } from '@gomnang/domain/types.ts'
import { parseVndInput } from '../../../../libs/utils/vnd-input.ts'
/** Trong form, số lượng giữ dạng chuỗi đúng như người dùng gõ; chỉ đổi sang số lúc gửi. */
export type NeedDraft = { label: string; unit: string; kind: NeedKind; targetQty: string; shift: Shift | null }
export type FormState = Omit<ProjectInput, 'treasurerId' | 'payout' | 'needItems'> & { payout: PayoutInput; needItems: NeedDraft[] }

export const emptyNeed = (): NeedDraft => ({ label: '', unit: '', kind: 'goods', targetQty: '', shift: null })
const emptyPayout = (): PayoutInput => ({ bankCode: '', accountName: '', accountNumber: '' })

export function toFormState(input?: ProjectInput): FormState {
  if (!input) {
    return { name: '', goal: '', beneficiaryGroup: '', location: '', startDate: '', endDate: '', payout: emptyPayout(), needItems: [emptyNeed()] }
  }
  const { treasurerId: _legacy, ...rest } = input
  return {
    ...rest,
    payout: input.payout ?? emptyPayout(),
    needItems: input.needItems.map((n) => ({ ...n, targetQty: String(n.targetQty), shift: n.shift ?? null })),
  }
}

/** Ô số để trống thành NaN, để quy tắc báo "phải là số nguyên lớn hơn 0" thay vì lặng lẽ thành 0. */
export function toInput(form: FormState): ProjectInput {
  const hasMoney = form.needItems.some((n) => n.kind === 'money')
  return {
    ...form,
    // Không còn nhu cầu tiền thì không gửi tài khoản nhận tiền (máy chủ cũng xoá).
    payout: hasMoney ? form.payout : null,
    needItems: form.needItems.map((n) => ({
      ...n,
      unit: n.kind === 'money' ? 'VND' : n.unit,
      targetQty: n.kind === 'money' ? (parseVndInput(n.targetQty) ?? Number.NaN) : Number(n.targetQty.trim() || 'NaN'),
      // Đổi loại nhu cầu sang loại không có ca thì bỏ ca đi, khỏi báo lỗi thừa.
      shift: SHIFT_KINDS.includes(n.kind) && n.shift ? { ...n.shift, place: n.shift.place.trim() } : null,
    })),
  }
}

export function detailToInput(project: ProjectDetail): ProjectInput {
  return {
    name: project.name,
    goal: project.goal,
    beneficiaryGroup: project.beneficiaryGroup,
    location: project.location,
    startDate: project.startDate,
    endDate: project.endDate,
    payout: project.payout,
    needItems: project.needs.map(({ label, unit, kind, targetQty, shift }) => ({ label, unit, kind, targetQty, shift })),
  }
}
