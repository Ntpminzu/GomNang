import type { ProjectStatus, UserRef } from './types.ts'

/**
 * Quản trị nền tảng (QT-07 → QT-10): cờ ẩn dự án tách khỏi vòng đời, nhật ký thao tác chỉ ghi thêm.
 * Contract giữa BE và FE — xem docs/api-contract.md, mục SCRUM-69/70/71/72.
 */

export const MODERATION_REASON = { min: 10, max: 1000 } as const

/** Dự án đang bị ẩn: ai ẩn, khi nào, vì sao. Chỉ chủ dự án và admin thấy được (người khác nhận 404). */
export type ProjectModeration = { at: string; by: UserRef; reason: string }

export const ADMIN_ACTION_TYPES = ['create_verifier', 'lock_user', 'unlock_user', 'hide_project', 'restore_project'] as const
export type AdminActionType = (typeof ADMIN_ACTION_TYPES)[number]
export type AdminTargetType = 'user' | 'project'

export const ADMIN_ACTION_LABEL: Record<AdminActionType, string> = {
  create_verifier: 'Cấp tài khoản kiểm duyệt',
  lock_user: 'Khoá tài khoản',
  unlock_user: 'Mở khoá tài khoản',
  hide_project: 'Ẩn dự án',
  restore_project: 'Khôi phục dự án',
}
export const ADMIN_TARGET_LABEL: Record<AdminTargetType, string> = { user: 'Tài khoản', project: 'Dự án' }

export type AdminAction = {
  id: string
  actor: UserRef
  action: AdminActionType
  targetType: AdminTargetType
  targetId: string
  /** Tên dự án hoặc tên tài khoản tại thời điểm thao tác. */
  targetLabel: string
  reason: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  at: string
}

export type Paged<T> = { items: T[]; total: number; page: number; pageSize: number; totalPages: number }

export type AdminProjectRow = {
  id: string
  name: string
  status: ProjectStatus
  coordinator: UserRef
  hidden: ProjectModeration | null
  createdAt: string
}

/** GET /api/admin/projects — mọi trạng thái, kể cả nháp và đang ẩn. */
export type AdminProjectQuery = { q?: string; status?: ProjectStatus; hidden?: boolean; page?: number }

/** GET /api/admin/actions — mới nhất trước; from/to dạng YYYY-MM-DD, tính cả hai đầu. */
export type AdminActionQuery = { action?: AdminActionType; targetType?: AdminTargetType; targetId?: string; from?: string; to?: string; page?: number }

export type ModerationInput = { reason: string }

export function validateModerationReason(reason: string): string | null {
  const length = reason.trim().length
  if (length < MODERATION_REASON.min) return `Ghi lý do ít nhất ${MODERATION_REASON.min} ký tự.`
  if (length > MODERATION_REASON.max) return `Lý do tối đa ${MODERATION_REASON.max} ký tự.`
  return null
}
