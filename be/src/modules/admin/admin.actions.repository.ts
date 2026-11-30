import { and, count, desc, eq, gte, lt } from 'drizzle-orm'
import type { AdminActionEntry, AdminPage } from '@gomnang/domain/admin.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { adminActions } from '../../infrastructure/database/schema.ts'
import type { AdminActionsQuery } from './admin.schema.ts'

export async function appendAdminAction(exec: Exec, input: Omit<typeof adminActions.$inferInsert, 'id' | 'at'>) {
  await exec.insert(adminActions).values(input)
}

export async function listAdminActions(exec: Exec, query: AdminActionsQuery): Promise<AdminPage<AdminActionEntry>> {
  const where = and(
    query.action ? eq(adminActions.action, query.action) : undefined,
    query.targetType ? eq(adminActions.targetType, query.targetType) : undefined,
    query.targetId ? eq(adminActions.targetId, query.targetId) : undefined,
    query.from ? gte(adminActions.at, new Date(query.from + 'T00:00:00+07:00')) : undefined,
    query.to ? lt(adminActions.at, new Date(Date.parse(query.to + 'T00:00:00+07:00') + 86_400_000)) : undefined,
  )
  const [{ total }] = await exec.select({ total: count() }).from(adminActions).where(where)
  const rows = await exec.select().from(adminActions).where(where).orderBy(desc(adminActions.at), desc(adminActions.id))
    .offset((query.page - 1) * query.pageSize).limit(query.pageSize)
  const items = rows.map((row): AdminActionEntry => ({ id: row.id, action: row.action,
    actor: { id: row.actorId, name: row.actorName }, target: { type: row.targetType, id: row.targetId, name: row.targetName },
    reason: row.reason, before: row.before, after: row.after, at: row.at.toISOString() }))
  return { items, total, page: query.page, pageSize: query.pageSize, totalPages: Math.ceil(total / query.pageSize) }
}
