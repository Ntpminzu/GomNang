export const MONEY_CONTRIBUTION_STATUSES = ['submitted', 'needs_info', 'rejected', 'withdrawn', 'confirmed'] as const
export type MoneyContributionStatus = typeof MONEY_CONTRIBUTION_STATUSES[number]
export const OPEN_MONEY_CONTRIBUTION_STATUSES = ['submitted', 'needs_info'] as const satisfies readonly MoneyContributionStatus[]
export const MONEY_CONTRIBUTION_LABEL: Record<MoneyContributionStatus, string> = {
  submitted: 'Chờ xác nhận', needs_info: 'Cần bổ sung', rejected: 'Bị từ chối',
  withdrawn: 'Đã rút', confirmed: 'Đã xác nhận',
}

export type MoneyContributionInput = {
  needItemId: string
  amountVnd: number
  anonymous?: boolean
  transactionCode?: string
  transferTime?: string
}

export type MoneyContributionReceipt = {
  id: string
  needItemId: string
  amountVnd: number
  anonymous: boolean
  status: 'submitted'
  submissionNo: 1
  submittedAt: string
}

export type PrivateMoneyContribution = {
  id: string
  projectId: string
  needItemId: string
  amountVnd: number
  status: MoneyContributionStatus
  submittedAt: string
}
