import type { FieldErrors } from './validate-project.ts'

/** PATCH /api/me/profile (TK-05) — chỉ tên hiển thị và giới thiệu, văn bản thuần. */
export type ProfileInput = { displayName: string; bio: string }

export const PROFILE_LIMITS = { nameMin: 2, nameMax: 100, bioMax: 500 } as const

const CONTROL_CHARS = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/

export function validateProfile(input: ProfileInput): FieldErrors {
  const errors: FieldErrors = {}
  const name = input.displayName.trim()
  if (name.length < PROFILE_LIMITS.nameMin || name.length > PROFILE_LIMITS.nameMax || CONTROL_CHARS.test(name))
    errors.displayName = `Tên hiển thị cần ${PROFILE_LIMITS.nameMin}–${PROFILE_LIMITS.nameMax} ký tự.`
  if (input.bio.trim().length > PROFILE_LIMITS.bioMax || CONTROL_CHARS.test(input.bio))
    errors.bio = `Giới thiệu tối đa ${PROFILE_LIMITS.bioMax} ký tự, không chứa ký tự điều khiển.`
  return errors
}
