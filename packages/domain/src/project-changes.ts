import type { PayoutInput } from './types.ts'
import type { ChangeRequestDetail, ChangeRequestQueueItem } from './change-request.ts'
export type { ChangeRequestDetail }

export type NeedTargetChange = { id: string; targetQty: number }
export type ChangeProjectInput = { goal?: string; needItems?: NeedTargetChange[]; payout?: PayoutInput }
export type ChangeRequestSnapshot = Omit<ChangeProjectInput, 'payout'> & { payout?: PayoutInput | null }
export const PROJECT_CHANGE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const
export type ProjectChangeStatus = typeof PROJECT_CHANGE_STATUSES[number]
export type ReviewChangeInput = { decision: 'approve' | 'reject'; reason?: string }
export type ChangeRequestList = { items: ChangeRequestDetail[] }
export type ChangeQueue = { items: ChangeRequestQueueItem[] }
