import type { ProjectDetail, ProjectStatus, Role, UserRef } from './types.ts'

export const ADMIN_ACTIONS = ['project_hidden', 'project_restored', 'verifier_created', 'user_locked', 'user_unlocked'] as const
export type AdminAction = (typeof ADMIN_ACTIONS)[number]
export type Moderation = { hiddenAt: string; reason: string }
export type AdminActionEntry = {
  id: string
  action: AdminAction
  actor: UserRef
  target: { type: 'project' | 'user'; id: string; name: string }
  reason: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  at: string
}
export type AdminPage<T> = { items: T[]; total: number; page: number; pageSize: number; totalPages: number }
export type AdminProjectItem = {
  id: string; name: string; status: ProjectStatus; coordinator: UserRef
  moderation: Moderation | null; pendingMoneyCount: number
}
export type AdminProjectDetail = ProjectDetail & { pendingMoneyCount: number }
export type ModerationResult = { id: string; status: ProjectStatus; moderation: Moderation | null }

export type AdminAccountStatus = 'active' | 'locked'
export type AdminUserSummary = { id: string; displayName: string; email: string; role: Role; status: AdminAccountStatus; createdAt: string }
export type AdminUserDetail = AdminUserSummary & { activeProjectCount: number; pendingMoneyCount: number; lockHistory: Pick<AdminActionEntry, 'id' | 'action' | 'at' | 'reason'>[] }
