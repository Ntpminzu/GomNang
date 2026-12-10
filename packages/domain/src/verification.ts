import type { NeedItemInput, PayoutInput, ProjectDetail, ProjectInput, Shift, UserRef } from './types.ts'

export const MAX_SUBMISSION_NO = 2_147_483_647
export const VERIFICATION_ADDRESS_SCHEMA_VERSION = 2

export const REVIEW_CHECKLIST = [
  'Mục tiêu nói rõ làm gì, cho ai, bao nhiêu',
  'Người thụ hưởng có thật và đã được xác nhận',
  'Địa điểm và thời gian cụ thể, làm được',
  'Nhu cầu và số lượng khớp với mục tiêu',
  'Không lộ dữ liệu cá nhân, không có dấu hiệu lừa đảo',
] as const

/** null biểu thị hồ sơ đang chờ nhưng thiếu bản chụp lịch sử. */
export type VerificationRoundInput = { expectedSubmissionNo: number | null }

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
