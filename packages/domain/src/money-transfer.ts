import { ACCEPTING_STATUSES, type NeedItem, type ProjectStatus } from './types.ts'

export type { TransferInstructions, TransferUnavailableReason } from './money.ts'

export const HIDDEN_PARTICIPATION_NOTICE = 'Hiện tại dự án này chưa sẵn sàng.'

export function isMoneyNeedOpen(need: Pick<NeedItem, 'kind' | 'unit' | 'moneyUnitReviewRequired' | 'confirmedQty' | 'targetQty'>) {
  return need.kind === 'money' && need.unit === 'VND' && !need.moneyUnitReviewRequired && need.confirmedQty < need.targetQty
}

export function isProjectOpenForMoney(status: ProjectStatus, hidden: boolean) {
  return !hidden && ACCEPTING_STATUSES.includes(status)
}
