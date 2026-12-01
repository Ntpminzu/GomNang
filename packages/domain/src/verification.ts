import type { NeedItemInput, PayoutInput, ProjectDetail, ProjectInput, Shift, UserRef } from './types.ts'

export const MAX_SUBMISSION_NO = 2_147_483_647

/** claimId: lượt giữ hồ sơ đang dùng (SCRUM-38), gửi kèm duyệt/trả và gọi AI. */
export type VerificationRoundInput = { expectedSubmissionNo?: number | null; claimId?: string }

export type VerificationSubmissionSnapshot = Omit<ProjectInput, 'treasurerId' | 'payout' | 'needItems'> & {
  treasurerId: string | null
  payout: PayoutInput | null
  bankName: string | null
  needItems: (NeedItemInput & { id: string; position: number; shift: Shift | null })[]
}

export const VERIFICATION_DECISIONS = ['approve', 'reject'] as const

export type VerificationDecision = {
  decision: typeof VERIFICATION_DECISIONS[number]
  reason: string | null
  reviewedBy: UserRef
  reviewedAt: string
}

export type VerificationSubmissionItem = {
  id: string
  submissionNo: number
  submittedAt: string
  submittedBy: UserRef
  schemaVersion: number
  snapshot: VerificationSubmissionSnapshot
  status: 'pending' | 'approved' | 'rejected' | 'unknown'
  decision: VerificationDecision | null
}

export type VerificationSubmissionHistory = {
  items: VerificationSubmissionItem[]
  activeSubmissionNo: number | null
  legacyRejectionReason: string | null
  legacyDecision: VerificationDecision | null
}

export type VerificationProjectDetail = ProjectDetail & {
  payoutBankName: string | null
  submissionHistory: VerificationSubmissionHistory
}
