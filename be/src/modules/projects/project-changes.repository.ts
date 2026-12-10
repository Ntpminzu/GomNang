import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { ACCEPTING_STATUSES, type PayoutInput } from '@gomnang/domain/types.ts'
import type { ChangeRequestDetail, ChangeQueue, ProjectChangeStatus } from '@gomnang/domain/project-changes.ts'
import { userRef } from '@gomnang/domain/views.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { needItems, projectChangeRequests, projects } from '../../infrastructure/database/schema.ts'
import { usersById } from '../users/users.repository.ts'

const requests = projectChangeRequests
type ChangeRow = typeof requests.$inferSelect

export async function findChangeRequest(exec: Exec, projectId: string, id: string, lock = false) {
  const query = exec.select().from(requests).where(and(eq(requests.projectId, projectId), eq(requests.id, id)))
  const [row] = lock ? await query.for('update') : await query
  return row ?? null
}

export async function listChangeRequests(exec: Exec, projectId: string) {
  const rows = await exec.select().from(requests).where(eq(requests.projectId, projectId)).orderBy(desc(requests.createdAt), desc(requests.id))
  return { items: await mapDetails(exec, rows) }
}

export async function listChangeQueue(exec: Exec, verifierId: string): Promise<ChangeQueue> {
  const rows = await exec.select({ id: requests.id, projectId: requests.projectId, projectName: projects.name, createdAt: requests.createdAt })
    .from(requests).innerJoin(projects, eq(projects.id, requests.projectId))
    .where(and(eq(requests.status, 'pending'), ne(projects.coordinatorId, verifierId), isNull(projects.hiddenAt),
      isNull(projects.deletedAt), inArray(projects.status, [...ACCEPTING_STATUSES])))
    .orderBy(asc(requests.createdAt), asc(requests.id))
  return { items: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })) }
}

export async function insertChangeRequest(exec: Exec, value: typeof requests.$inferInsert) {
  const [row] = await exec.insert(requests).values(value).onConflictDoNothing().returning()
  return row ?? null
}

export async function decideChangeRequest(exec: Exec, id: string, status: Exclude<ProjectChangeStatus, 'pending'>,
  decidedBy: string, reason: string | null) {
  const [row] = await exec.update(requests).set({ status, decidedBy, decidedAt: sql`clock_timestamp()`, reason })
    .where(and(eq(requests.id, id), eq(requests.status, 'pending'))).returning()
  return row ?? null
}

export async function changeDetail(exec: Exec, row: ChangeRow) {
  const [detail] = await mapDetails(exec, [row])
  return detail
}

async function mapDetails(exec: Exec, rows: ChangeRow[]): Promise<ChangeRequestDetail[]> {
  const people = await usersById(exec, rows.flatMap((row) => row.decidedBy ? [row.requestedBy, row.decidedBy] : [row.requestedBy]))
  return rows.map((row) => ({
    ...row, createdAt: row.createdAt.toISOString(), decidedAt: row.decidedAt?.toISOString() ?? null,
    requestedBy: userRef(people, row.requestedBy), decidedBy: row.decidedBy ? userRef(people, row.decidedBy) : null,
  }))
}

export async function applyProjectFields(exec: Exec, id: string, fields: {
  goal?: string; payout?: PayoutInput; location?: string; wardCode?: string | null; addressDetail?: string | null
}) {
  await exec.update(projects).set({ ...fields, updatedAt: sql`clock_timestamp()` }).where(eq(projects.id, id))
}

export async function updateTarget(exec: Exec, projectId: string, id: string, targetQty: number) {
  await exec.update(needItems).set({ targetQty }).where(and(eq(needItems.projectId, projectId), eq(needItems.id, id)))
}
