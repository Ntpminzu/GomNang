import type { FileMeta, UserRef } from './types.ts'

/**
 * Khoản tiền người góp tự chuyển khoản rồi khai báo kèm ảnh (TC-01 → TC-08, SCRUM-39…52).
 * Đề xuất contract của FE — An chốt khi làm BE 43/45/47/49/51, xem docs/api-contract.md mục "Đề xuất contract nhóm 1–4".
 */
export const MONEY_STATUSES = ['submitted', 'needs_info', 'confirmed', 'rejected', 'withdrawn'] as const
export type MoneyStatus = (typeof MONEY_STATUSES)[number]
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
export type MoneyProof = { attemptNo: number; submittedAt: string; transactionCode: string | null; transferredAt: string | null; image: FileMeta }

export type MoneyContribution = {
  id: string
  projectId: string
  projectName: string
  needItemId: string
  needLabel: string
  /** Số nguyên VND. */
  amount: number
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

/** POST /api/projects/{id}/money-contributions — proofFileId lấy từ POST /api/projects/{id}/money-proofs. */
export type MoneySubmitInput = {
  needItemId: string
  amount: number
  anonymous: boolean
  proofFileId: string
  transactionCode?: string
  /** ISO, tuỳ chọn. */
  transferredAt?: string
}

/** POST /api/money-contributions/{id}/proofs — nộp lại khi Cần bổ sung. */
export type MoneyResubmitInput = { proofFileId: string; transactionCode?: string }

/** PATCH /api/money-contributions/{id}. confirm cần publicImageFileId + redactionConfirmed nếu muốn công khai ảnh. */
export type MoneyActionInput =
  | { action: 'confirm'; publicImageFileId?: string; redactionConfirmed?: boolean }
  | { action: 'request_info' | 'reject'; reason: string }
  | { action: 'withdraw' }

/** GET /api/projects/{id}/money-history — chỉ khoản Đã xác nhận, mới nhất trước. */
export type MoneyHistoryItem = { id: string; donorName: string; amount: number; needLabel: string; confirmedAt: string; publicImage: FileMeta | null }

/** Khối hướng dẫn chuyển khoản trong chi tiết dự án (SCRUM-43). */
export type TransferInfo = { bankCode: string; bankName: string; accountName: string; accountNumber: string; note: string }

/** Nội dung chuyển gợi ý: mã dự án (+ mã người góp khi đăng nhập), ngắn để vừa ô nội dung của app ngân hàng. */
export function transferNote(projectId: string, userId?: string | null): string {
  const short = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase()
  return userId ? `GOMNANG ${short(projectId)} ${short(userId)}` : `GOMNANG ${short(projectId)}`
}

/** Người góp còn rút được khi khoản chưa có kết cục (C6). */
export const canWithdrawMoney = (status: MoneyStatus) => status === 'submitted' || status === 'needs_info'

/** Còn nộp lại được không: Cần bổ sung và chưa quá 3 lần nộp lại (lần đầu không tính). */
export const canResubmitMoney = (c: Pick<MoneyContribution, 'status' | 'proofs'>) => c.status === 'needs_info' && c.proofs.length - 1 < MAX_RESUBMITS
