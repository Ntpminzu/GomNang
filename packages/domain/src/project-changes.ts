import type { PayoutInput, UserRef } from './types.ts'

export type NeedTargetChange = { id: string; targetQty: number }
export type ChangeProjectInput = { goal?: string; needItems?: NeedTargetChange[]; payout?: PayoutInput }
export type ChangeRequestSnapshot = Omit<ChangeProjectInput, 'payout'> & { payout?: PayoutInput | null }
export const PROJECT_CHANGE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const
export type ProjectChangeStatus = typeof PROJECT_CHANGE_STATUSES[number]
export type ReviewChangeInput = { decision: 'approve' | 'reject'; reason?: string }
export type ChangeRequestDetail = {
  id: string
  projectId: string
  status: ProjectChangeStatus
  requestedBy: UserRef
  createdAt: string
  before: ChangeRequestSnapshot
  proposed: ChangeProjectInput
  decidedBy: UserRef | null
  decidedAt: string | null
  reason: string | null
}
export type ChangeRequestList = { items: ChangeRequestDetail[] }
export type ChangeQueue = { items: { id: string; projectId: string; projectName: string; createdAt: string }[] }
