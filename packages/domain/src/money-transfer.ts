import { ACCEPTING_STATUSES, type NeedItem, type ProjectDetail, type ProjectStatus } from './types.ts'

import type { TransferUnavailableReason } from './money.ts'
import type { Actor } from './rules.ts'

export type { TransferInstructions, TransferUnavailableReason } from './money.ts'

export const HIDDEN_PARTICIPATION_NOTICE = 'Hiện tại dự án này chưa sẵn sàng.'

export function isMoneyNeedOpen(need: Pick<NeedItem, 'kind' | 'unit' | 'moneyUnitReviewRequired' | 'confirmedQty' | 'targetQty'>) {
  return need.kind === 'money' && need.unit === 'VND' && !need.moneyUnitReviewRequired && need.confirmedQty < need.targetQty
}

export function isProjectOpenForMoney(status: ProjectStatus, hidden: boolean) {
  return !hidden && ACCEPTING_STATUSES.includes(status)
}

export function moneyTransferEligibility(project: Pick<ProjectDetail, 'status' | 'moderation' | 'coordinator' | 'needs'>,
  viewer: Actor | null): { reason: TransferUnavailableReason | null; needItemIds: string[] } {
  if (!isProjectOpenForMoney(project.status, !!project.moderation)) return { reason: 'PROJECT_NOT_ACCEPTING', needItemIds: [] }
  if (viewer && viewer.role !== 'user') return { reason: 'USER_ROLE_REQUIRED', needItemIds: [] }
  if (viewer?.id === project.coordinator.id) return { reason: 'OWNER_CANNOT_CONTRIBUTE', needItemIds: [] }
  if (!viewer) return { reason: 'LOGIN_REQUIRED', needItemIds: [] }
  const needItemIds = project.needs.filter(isMoneyNeedOpen).map((need) => need.id)
  return { reason: needItemIds.length ? null : 'NO_OPEN_MONEY_NEED', needItemIds }
}
