import { eq } from 'drizzle-orm'
import type { UserRow } from '@gomnang/domain/types.ts'
import type { AdminProjectDetail, ModerationResult } from '@gomnang/domain/admin.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { projects } from '../../infrastructure/database/schema.ts'
import { appendAdminAction } from './admin.actions.repository.ts'
import { pendingMoneyCount } from './admin.projects.repository.ts'
import type { AdminDeps } from './admin.types.ts'

const notFound = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
export async function adminProjectDetail(deps: AdminDeps, id: string, actor: UserRow): Promise<AdminProjectDetail> {
  return deps.db.transaction(async (tx) => {
    const detail = await deps.projects.loadVisibleDetail(tx, id, actor, 'admin')
    if (!detail) throw notFound()
    return { ...detail, pendingMoneyCount: await pendingMoneyCount(tx, id) }
  }, { isolationLevel: 'repeatable read' })
}

export async function moderateProject(deps: AdminDeps, id: string, reason: string, hide: boolean, actor: UserRow): Promise<ModerationResult> {
  const result = await deps.db.transaction((tx) => writeProjectModeration(tx, deps, id, reason, hide, actor))
  deps.events?.publish(id, { kind: hide ? 'project-hidden' : 'changed' })
  return result
}

export async function writeProjectModeration(tx: Exec, deps: AdminDeps, id: string, reason: string, hide: boolean, actor: UserRow): Promise<ModerationResult> {
  const project = await deps.projects.findProject(tx, id, { lock: true })
  if (!project) throw notFound()
  if (!!project.hiddenAt === hide) throw new HttpError(409, hide ? 'PROJECT_ALREADY_HIDDEN' : 'PROJECT_NOT_HIDDEN',
    hide ? 'Dự án đã bị ẩn.' : 'Dự án hiện không bị ẩn.')
  const hiddenAt = hide ? new Date() : null
  const before = project.hiddenAt ? { hiddenAt: project.hiddenAt, reason: project.hiddenReason } : null
  const moderation = hiddenAt ? { hiddenAt: hiddenAt.toISOString(), reason } : null
  await tx.update(projects).set({ hiddenAt, hiddenBy: hide ? actor.id : null, hiddenReason: hide ? reason : null,
    updatedAt: new Date() }).where(eq(projects.id, id))
  await appendAdminAction(tx, { action: hide ? 'project_hidden' : 'project_restored', actorId: actor.id,
    actorName: actor.displayName, targetType: 'project', targetId: id, targetName: project.name, reason,
    before: { moderation: before }, after: { moderation } })
  return { id, status: project.status, moderation }
}
