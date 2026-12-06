import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { AdminPage, AdminUserDetail, AdminUserSummary } from '@gomnang/domain/admin.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { adminActions, moneyContributions, projects, users } from '../../infrastructure/database/schema.ts'
import { appendAdminAction } from './admin.actions.repository.ts'
import type { AdminUsersQuery } from './admin.schema.ts'
import type { AdminDeps } from './admin.types.ts'

const columns = { id: users.id, displayName: users.displayName, email: users.email, role: users.role, lockedAt: users.lockedAt, createdAt: users.createdAt }
const summary = ({ lockedAt, createdAt, ...row }: Pick<typeof users.$inferSelect, keyof typeof columns>): AdminUserSummary => ({
  ...row, createdAt: createdAt.toISOString(), status: lockedAt ? 'locked' : 'active',
})
const notFound = () => new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.')

export async function listAdminUsers(exec: Exec, query: AdminUsersQuery): Promise<AdminPage<AdminUserSummary>> {
  const q = query.q ? `%${query.q.replace(/[\\%_]/g, '\\$&')}%` : undefined
  const where = and(query.role ? eq(users.role, query.role) : undefined,
    query.status === 'locked' ? isNotNull(users.lockedAt) : query.status === 'active' ? isNull(users.lockedAt) : undefined,
    q ? or(sql`${users.displayName} ILIKE ${q}`, sql`${users.email} ILIKE ${q}`) : undefined)
  const [{ total }] = await exec.select({ total: count() }).from(users).where(where)
  const rows = await exec.select(columns).from(users).where(where).orderBy(asc(users.displayName), asc(users.id))
    .limit(query.pageSize).offset((query.page - 1) * query.pageSize)
  return { items: rows.map(summary), total, page: query.page, pageSize: query.pageSize, totalPages: Math.ceil(total / query.pageSize) }
}

export async function adminUserDetail(exec: Exec, id: string): Promise<AdminUserDetail> {
  const [row] = await exec.select(columns).from(users).where(eq(users.id, id))
  if (!row) throw notFound()
  const owned = and(eq(projects.coordinatorId, id), isNull(projects.deletedAt))
  const [{ activeProjectCount }] = await exec.select({ activeProjectCount: count() }).from(projects)
    .where(and(owned, inArray(projects.status, ['published', 'in_progress'])))
  const [{ pendingMoneyCount }] = await exec.select({ pendingMoneyCount: count() }).from(moneyContributions)
    .innerJoin(projects, eq(projects.id, moneyContributions.projectId)).where(and(owned, inArray(moneyContributions.status, ['submitted', 'needs_info'])))
  const history = await exec.select({ id: adminActions.id, action: adminActions.action, at: adminActions.at, reason: adminActions.reason })
    .from(adminActions).where(and(eq(adminActions.targetType, 'user'), eq(adminActions.targetId, id), inArray(adminActions.action, ['user_locked', 'user_unlocked'])))
    .orderBy(desc(adminActions.at), desc(adminActions.id)).limit(20)
  return { ...summary(row), activeProjectCount, pendingMoneyCount, lockHistory: history.map((entry) => ({ ...entry, at: entry.at.toISOString() })) }
}

export async function setAccountLock(deps: AdminDeps, id: string, lock: boolean, reason: string, actor: UserRow) {
  if (actor.id === id) throw new HttpError(403, 'CANNOT_LOCK_SELF', 'Không thể khóa hoặc mở khóa tài khoản của chính mình.')
  return deps.db.transaction(async (tx) => {
    const target = await deps.auth.findAccount(tx, id, true)
    if (!target) throw notFound()
    if (target.role === 'admin') throw new HttpError(403, 'ADMIN_TARGET_FORBIDDEN', 'Không thể đổi trạng thái tài khoản quản trị viên.')
    if (!!target.lockedAt === lock) throw new HttpError(409, lock ? 'ACCOUNT_ALREADY_LOCKED' : 'ACCOUNT_NOT_LOCKED',
      lock ? 'Tài khoản đã bị khóa. Hãy tải lại.' : 'Tài khoản không bị khóa. Hãy tải lại.')
    await tx.update(users).set({ lockedAt: lock ? new Date() : null }).where(eq(users.id, id))
    if (lock) await deps.auth.revokeUserSessions(tx, id)
    const status = lock ? 'locked' : 'active'
    await appendAdminAction(tx, { action: lock ? 'user_locked' : 'user_unlocked', actorId: actor.id, actorName: actor.displayName,
      targetType: 'user', targetId: id, targetName: target.displayName, reason, before: { status: lock ? 'active' : 'locked' }, after: { status } })
    return { id, status }
  })
}
