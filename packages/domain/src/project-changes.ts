import type { ChangeBeforeSnapshot, ChangeRequestDetail, ChangeRequestQueueItem, ChangeSet, ProposedChangeSnapshot } from './change-request.ts'
export type { ChangeRequestDetail }

export type NeedTargetChange = { id: string; targetQty: number }
export type ChangeProjectInput = ChangeSet
export type ChangeRequestSnapshot = ChangeBeforeSnapshot
export type StoredProjectChange = ProposedChangeSnapshot
export const PROJECT_CHANGE_STATUSES = ['pending', 'approved', 'rejected', 'withdrawn'] as const
export type ProjectChangeStatus = typeof PROJECT_CHANGE_STATUSES[number]
export type ReviewChangeInput = { decision: 'approve' | 'reject'; reason?: string }
export type ChangeRequestList = { items: ChangeRequestDetail[] }
export type ChangeQueue = { items: ChangeRequestQueueItem[] }
