import type { UserRef } from './types.ts'

/**
 * Nhận hồ sơ xác minh (XM-08, SCRUM-38/80): một verifier giữ hồ sơ để xử lý độc quyền, tự nhả sau 24 giờ.
 * Đề xuất của FE — An chốt khi làm BE 38, xem docs/api-contract.md mục "Đề xuất contract nhóm 1–4".
 */
export const CLAIM_TTL_MS = 24 * 60 * 60 * 1000

export type VerificationClaim = { by: UserRef; at: string; expiresAt: string }

/** Body POST /api/admin/projects/{id}/assign. */
export type AssignInput = { verifierId: string; reason: string }

/** Hết hạn thì coi như chưa ai nhận (BE kiểm khi đọc, không cần job nền). */
export function activeClaim(claim: VerificationClaim | null | undefined, now: number): VerificationClaim | null {
  return claim && Date.parse(claim.expiresAt) > now ? claim : null
}

/** "còn 3 giờ 20 phút" — thời gian còn lại trước khi tự nhả. */
export function claimRemaining(claim: VerificationClaim, now: number): string {
  const minutes = Math.max(0, Math.round((Date.parse(claim.expiresAt) - now) / 60_000))
  const h = Math.floor(minutes / 60)
  return h > 0 ? `còn ${h} giờ ${minutes % 60} phút` : `còn ${minutes} phút`
}
