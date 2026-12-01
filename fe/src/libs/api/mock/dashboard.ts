import { buildDashboard, toProfile, type Dashboard, type Profile } from '@gomnang/domain/dashboard.ts'
import { normalizeBio, validateProfile } from '@gomnang/domain/profile.ts'
import type { UpdateProfileInput } from '@gomnang/domain/types.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { network, readStore, requireUser, today, writeStore } from './store.ts'

export async function getMyDashboard(mode: DemoMode = 'normal'): Promise<Dashboard> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  if (mode === 'empty') return { tasks: [], projects: [], contributions: [] }
  return buildDashboard(user, store, today())
}

export async function getProfile(id: string, mode: DemoMode = 'normal'): Promise<Profile> {
  await network(mode)
  const store = readStore()
  const user = store.users.find((u) => u.id === id)
  if (!user || mode === 'empty') throw new ApiError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.')
  return toProfile(user, store)
}

/** Giống PATCH /api/me/profile (SCRUM-79): field không gửi giữ nguyên, sai thì 400 kèm details. */
export async function updateMyProfile(input: UpdateProfileInput, mode: DemoMode = 'normal'): Promise<Profile> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  const next = { displayName: input.displayName ?? user.displayName, bio: input.bio ?? user.bio ?? '' }
  const errors = validateProfile(next)
  if (Object.keys(errors).length > 0) throw new ApiError(400, 'BAD_REQUEST', 'Request không đúng định dạng.', errors)
  user.displayName = next.displayName.trim()
  user.bio = normalizeBio(next.bio)
  writeStore(store)
  return toProfile(user, store)
}
