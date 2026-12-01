import type { UpdateProfileInput } from './types.ts'
import type { FieldErrors } from './validate-project.ts'

/** Giới hạn của PATCH /api/me/profile (SCRUM-79) — khớp be/src/modules/users/users.schema.ts. */
export const PROFILE_LIMITS = { nameMin: 2, nameMax: 100, bioMax: 500 } as const

/** Giống máy chủ: CRLF/CR → LF, bỏ ký tự điều khiển trừ xuống dòng. */
export const normalizeBio = (bio: string) => bio.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '')

/** Kiểm sớm ở trình duyệt; máy chủ vẫn kiểm lại và trả 400 kèm details. */
export function validateProfile(input: Required<UpdateProfileInput>): FieldErrors {
  const errors: FieldErrors = {}
  const name = input.displayName.trim()
  if (name.length < PROFILE_LIMITS.nameMin || name.length > PROFILE_LIMITS.nameMax || /[\x00-\x1f\x7f-\x9f]/.test(name))
    errors.displayName = `Tên hiển thị cần ${PROFILE_LIMITS.nameMin}–${PROFILE_LIMITS.nameMax} ký tự, không chứa ký tự điều khiển.`
  if (normalizeBio(input.bio).length > PROFILE_LIMITS.bioMax) errors.bio = `Giới thiệu tối đa ${PROFILE_LIMITS.bioMax} ký tự.`
  return errors
}
