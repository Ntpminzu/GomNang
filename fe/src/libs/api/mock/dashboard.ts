import { buildDashboard, toProfile, type Dashboard, type Profile } from '@gomnang/domain/dashboard.ts'
import { normalizeBio, validateProfile } from '@gomnang/domain/profile.ts'
import type { UpdateProfileInput } from '@gomnang/domain/types.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { mockPendingMoneyCounts, network, readStore, requireUser, today, writeStore } from './store.ts'

export async function getMyDashboard(mode: DemoMode = 'normal'): Promise<Dashboard> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  if (mode === 'empty') return { tasks: [], projects: [], contributions: [] }
  const dashboard = buildDashboard(user, store, today())
  // SCRUM-16: việc đối soát khoản tiền trên dự án mình điều phối, mở thẳng tab Đối soát.
  for (const project of store.projects.filter((p) => p.coordinatorId === user.id && !p.hiddenAt)) {
    const count = (store.money ?? []).filter((m) => m.projectId === project.id && m.status === 'submitted').length
    if (count > 0) dashboard.tasks.unshift({ kind: 'reconcile_money', projectId: project.id, projectName: project.name, count, detail: `${count} khoản tiền chờ bạn đối soát với sao kê.` })
  }
  return dashboard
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
