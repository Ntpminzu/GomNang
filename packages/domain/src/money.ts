import type { FileMeta, ProjectStatus, UserRef } from './types.ts'

/**
 * Khoản tiền người góp tự chuyển khoản rồi khai báo kèm ảnh (TC-01 → TC-08, SCRUM-39…52).
 * SCRUM-47/49 dùng MoneyContribution cho hàng chờ chủ, lịch sử riêng và kết quả thao tác.
 * Xem docs/api-contract.md mục "Đề xuất contract nhóm 1–4".
 */
export const MONEY_STATUSES = ['submitted', 'needs_info', 'confirmed', 'rejected', 'withdrawn'] as const
export type MoneyStatus = (typeof MONEY_STATUSES)[number]

export function isMoneyReconciliationStatus(status: ProjectStatus): boolean {
  return status === 'published' || status === 'in_progress' || status === 'cancelled'
}
export const MONEY_STATUS_LABEL: Record<MoneyStatus, string> = {
  submitted: 'Chờ xác nhận',
  needs_info: 'Cần bổ sung',
  confirmed: 'Đã xác nhận',
  rejected: 'Bị từ chối',
  withdrawn: 'Đã rút',
}

/** Ảnh giao dịch: JPEG/PNG/WebP ≤ 3 MiB, kiểm theo byte đầu ở máy chủ. */
export const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const PROOF_MAX_BYTES = 3 * 1024 * 1024
/** C2: tối đa 3 lần nộp lại; lần thứ 4 khoản tự chuyển Bị từ chối. */
export const MAX_RESUBMITS = 3
export const OVER_RESUBMIT_REASON = 'Quá số lần nộp lại'
export const ANONYMOUS_DONOR = 'Nhà hảo tâm ẩn danh'

/** Một lần nộp ảnh. Ảnh gốc chỉ người góp và chủ dự án đọc được. */
export type MoneyProof = { submissionNo: number; submittedAt: string; transactionCode: string | null; transferTime: string | null; image: FileMeta }

export type MoneyContribution = {
  id: string
  projectId: string
  projectName: string
  needItemId: string
  needLabel: string
  /** Số nguyên VND. */
  amountVnd: number
  anonymous: boolean
  status: MoneyStatus
  /** Lý do của lần yêu cầu bổ sung / từ chối gần nhất. */
  reason: string | null
  contributor: UserRef
  /** Cũ nhất trước. */
  proofs: MoneyProof[]
  createdAt: string
  decidedAt: string | null
  /** Chỉ chủ dự án nhận: ảnh hoặc mã giao dịch trùng khoản khác của cùng dự án (C2). Người góp luôn nhận null. */
  duplicate: { image: boolean; transactionCode: boolean } | null
  /** Bản ảnh đã che do chủ dự án lưu khi xác nhận (C3); chưa có thì null — không bao giờ thay bằng ảnh gốc. */
  publicImage: FileMeta | null
}

/**
 * POST /api/projects/{id}/money-contributions (SCRUM-45): multipart gồm part `metadata` (JSON này) và part `image`,
 * header `Idempotency-Key` sinh một lần cho mỗi lần bấm gửi (giữ nguyên khi thử lại).
 */
export type MoneySubmitMetadata = {
  needItemId: string
  amountVnd: number
  anonymous?: boolean
  transactionCode?: string
  /** ISO 8601 có múi giờ, tuỳ chọn. */
  transferTime?: string
}

/** Response 201 của SCRUM-45: chỉ khoản của chính người góp. */
export type MoneyReceipt = { id: string; needItemId: string; amountVnd: number; status: MoneyStatus; submissionNo: number; submittedAt: string; anonymous: boolean }

/** POST /api/money-contributions/{id}/proofs — nộp lại khi Cần bổ sung, cùng dạng multipart (đề xuất FE). */
export type MoneyResubmitMetadata = { transactionCode?: string; transferTime?: string }

/** Request được BE hỗ trợ ở SCRUM-47. Số tiền xác nhận lấy từ khoản đã gửi. */
export type ConfirmMoneyInput = { action: 'confirm' }

/** PATCH /api/money-contributions/{id}. Các field ảnh đã che và thao tác khác thuộc các ticket sau. */
export type MoneyActionInput =
  | (ConfirmMoneyInput & { publicImageFileId?: string; redactionConfirmed?: boolean })
  | { action: 'request_info' | 'reject'; reason: string }
  | { action: 'withdraw' }

/** GET /api/projects/{id}/money-history — chỉ khoản Đã xác nhận, mới nhất trước. */
export type MoneyHistoryItem = { id: string; donorName: string; amountVnd: number; needLabel: string; confirmedAt: string;
  publicImage: FileMeta | null; source?: 'owner_declared' }

/** Khối hướng dẫn chuyển khoản trong chi tiết dự án (SCRUM-43, kế hoạch của An). */
export type TransferInstructions = {
  bankCode: string
  bankName: string
  accountName: string
  accountNumber: string
  /** Hạng mục tiền đang nhận được; FE chỉ hiện nút góp tiền ở các hạng mục này. */
  eligibleNeedItemIds: string[]
  suggestedContent: string
}

export const TRANSFER_UNAVAILABLE_REASONS = ['LOGIN_REQUIRED', 'USER_ROLE_REQUIRED', 'OWNER_CANNOT_CONTRIBUTE', 'PROJECT_NOT_ACCEPTING', 'NO_OPEN_MONEY_NEED', 'PAYOUT_NOT_VERIFIED'] as const
export type TransferUnavailableReason = (typeof TRANSFER_UNAVAILABLE_REASONS)[number]
export const TRANSFER_UNAVAILABLE_LABEL: Record<TransferUnavailableReason, string> = {
  LOGIN_REQUIRED: 'Đăng nhập để xem hướng dẫn chuyển khoản.',
  USER_ROLE_REQUIRED: 'Chỉ tài khoản User được thực hiện đóng góp.',
  OWNER_CANNOT_CONTRIBUTE: 'Hãy dùng chức năng Chủ dự án tự đóng góp.',
  PROJECT_NOT_ACCEPTING: 'Dự án hiện không nhận tiền.',
  NO_OPEN_MONEY_NEED: 'Các hạng mục tiền đã đủ hoặc đang tạm đóng.',
  PAYOUT_NOT_VERIFIED: 'Tài khoản nhận tiền chưa được xác minh.',
}

/** Nội dung chuyển gợi ý: mã dự án + mã người góp (An đề xuất mã P/U ổn định; mock rút từ UUID). */
export function suggestedContent(projectId: string, userId: string): string {
  const short = (id: string) => id.replace(/-/g, '').slice(-6).toUpperCase()
  return `GN P${short(projectId)} U${short(userId)}`
}

/** Người góp còn rút được khi khoản chưa có kết cục (C6). */
export const canWithdrawMoney = (status: MoneyStatus) => status === 'submitted' || status === 'needs_info'

/** Còn nộp lại được không: Cần bổ sung và chưa quá 3 lần nộp lại (lần đầu không tính). */
export const canResubmitMoney = (c: Pick<MoneyContribution, 'status' | 'proofs'>) => c.status === 'needs_info' && c.proofs.length - 1 < MAX_RESUBMITS
