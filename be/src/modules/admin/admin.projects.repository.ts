import { and, count, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { fold } from '@gomnang/domain/catalog.ts'
import type { AdminPage, AdminProjectItem } from '@gomnang/domain/admin.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { contributions, needItems, projects, users } from '../../infrastructure/database/schema.ts'
import type { AdminProjectsQuery } from './admin.schema.ts'
import { pendingMoneyCounts } from '../contributions/money-contributions.repository.ts'

async function legacyPendingMoneyCount(exec: Exec, projectId: string) {
  const [{ total }] = await exec.select({ total: count() }).from(contributions)
    .innerJoin(needItems, eq(contributions.needItemId, needItems.id)).where(and(
      eq(contributions.projectId, projectId), eq(needItems.kind, 'money'), inArray(contributions.status, ['committed', 'delivered'])))
  return total
}

export async function pendingMoneyCount(exec: Exec, projectId: string) {
  const legacy = await legacyPendingMoneyCount(exec, projectId)
  return legacy + ((await pendingMoneyCounts(exec, [projectId])).get(projectId) ?? 0)
}

export async function listAdminProjects(exec: Exec, query: AdminProjectsQuery): Promise<AdminPage<AdminProjectItem>> {
  const accents = 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ'
  const q = query.q?.trim()
  const pattern = q ? '%' + fold(q).replace(/[\\%_]/g, '\\$&') + '%' : undefined
  const where = and(isNull(projects.deletedAt), query.status ? eq(projects.status, query.status) : undefined,
    query.hidden === undefined ? undefined : query.hidden ? isNotNull(projects.hiddenAt) : isNull(projects.hiddenAt),
    pattern ? or(sql`translate(lower(${projects.name}), ${accents}, ${fold(accents)}) LIKE ${pattern}`,
      sql`lower(${projects.id}::text) = ${q!.toLowerCase()}`) : undefined)
  const [{ total }] = await exec.select({ total: count() }).from(projects).where(where)
  const rows = await exec.select({ project: projects, ownerName: users.displayName }).from(projects)
    .innerJoin(users, eq(projects.coordinatorId, users.id)).where(where).orderBy(desc(projects.createdAt), desc(projects.id))
    .offset((query.page - 1) * query.pageSize).limit(query.pageSize)
  const items: AdminProjectItem[] = []
  const declared = await pendingMoneyCounts(exec, rows.map(({ project }) => project.id))
  for (const { project, ownerName } of rows) items.push({ id: project.id, name: project.name, status: project.status,
    coordinator: { id: project.coordinatorId, name: ownerName },
    moderation: project.hiddenAt ? { hiddenAt: project.hiddenAt.toISOString(), reason: project.hiddenReason! } : null,
    pendingMoneyCount: await legacyPendingMoneyCount(exec, project.id) + (declared.get(project.id) ?? 0) })
  return { items, total, page: query.page, pageSize: query.pageSize, totalPages: Math.ceil(total / query.pageSize) }
}
