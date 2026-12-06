import { and, count, desc, eq, gte } from 'drizzle-orm'
import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { isPublicProject } from '@gomnang/domain/public-projects.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { idOf, inputOf, validateBody, validateId, validateQuery } from '../../common/middleware/validation.ts'
import { projectReports, projects } from '../../infrastructure/database/schema.ts'
import { currentUser, requireAdmin } from '../auth/auth.middleware.ts'
import { writeProjectModeration } from './admin.moderation.service.ts'
import type { AdminDeps } from './admin.types.ts'

const statuses = ['pending', 'dismissed', 'resolved'] as const
const paging = { page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(20) }
const ownQuery = z.strictObject(paging)
const categories = ['lua_dao', 'thong_tin_sai', 'khong_phu_hop', 'khac'] as const
const adminQuery = ownQuery.extend({ status: z.enum(statuses).optional(), category: z.enum(categories).optional() })
const boundedText = z.string().trim().refine((value) => !value.includes('\u0000') && [...value].length >= 10 && [...value].length <= 1000)
const reportBody = z.strictObject({ category: z.enum(categories), description: boundedText })
const resolveBody = z.strictObject({ action: z.enum(['dismiss', 'hide_project']), reason: boundedText })

export function reportRoutes(deps: AdminDeps, auth: RequestHandler) {
  const router = Router()
  // Contract: mọi API riêng tư trả no-store (kể cả POST/PATCH).
  router.use(['/api/projects/:id/reports', '/api/me/reports', '/api/admin/reports'], (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.post('/api/projects/:id/reports', auth, validateId('PROJECT_NOT_FOUND', 'Không tìm thấy dự án.'), validateBody(reportBody), async (_req, res) => {
    const actor = currentUser(res), id = idOf(res), input = inputOf<z.output<typeof reportBody>>(res)
    if (actor.role !== 'user') throw new HttpError(403, 'USER_ROLE_REQUIRED', 'Chỉ người dùng được gửi báo cáo.')
    const report = await deps.db.transaction(async (tx) => {
      const account = await deps.auth.findAccount(tx, actor.id, true)
      if (!account || account.lockedAt) throw new HttpError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khóa.')
      const project = await deps.projects.findProject(tx, id, { lock: true })
      if (!project || !isPublicProject(project)) throw new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
      if (project.coordinatorId === actor.id) throw new HttpError(403, 'SELF_REPORT', 'Không thể báo cáo dự án của chính mình.')
      const owner = eq(projectReports.reporterId, actor.id)
      const [open] = await tx.select({ id: projectReports.id }).from(projectReports)
        .where(and(owner, eq(projectReports.projectId, id), eq(projectReports.status, 'pending'))).limit(1)
      if (open) throw new HttpError(409, 'OPEN_REPORT_EXISTS', 'Bạn đã có báo cáo đang chờ cho dự án này.')
      const now = new Date()
      const start = new Date(Math.floor((+now + 25_200_000) / 86_400_000) * 86_400_000 - 25_200_000)
      const [{ total }] = await tx.select({ total: count() }).from(projectReports).where(and(owner, gte(projectReports.createdAt, start)))
      if (total >= 5) throw new HttpError(429, 'REPORT_DAILY_LIMIT', 'Đã gửi 5 báo cáo hôm nay. Vui lòng thử lại ngày mai.')
      const [row] = await tx.insert(projectReports).values({ ...input, projectId: id, reporterId: actor.id, createdAt: now })
        .returning({ id: projectReports.id, status: projectReports.status, createdAt: projectReports.createdAt })
      return row
    })
    res.status(201).json(report)
  })
  for (const admin of [false, true]) {
    router.get(admin ? '/api/admin/reports' : '/api/me/reports', auth, ...(admin ? [requireAdmin] : []), validateQuery(admin ? adminQuery : ownQuery), async (_req, res) => {
      const { page, pageSize, status, category } = inputOf<z.output<typeof adminQuery>>(res)
      const actor = currentUser(res)
      const where = admin
        ? and(status ? eq(projectReports.status, status) : undefined, category ? eq(projectReports.category, category) : undefined)
        : eq(projectReports.reporterId, actor.id)
      const result = await deps.db.transaction(async (tx) => {
        const [{ total }] = await tx.select({ total: count() }).from(projectReports).where(where)
        const items = await tx.select({ id: projectReports.id, projectId: projects.id, projectName: projects.name,
          category: projectReports.category, description: projectReports.description, status: projectReports.status, createdAt: projectReports.createdAt })
          .from(projectReports).innerJoin(projects, eq(projects.id, projectReports.projectId)).where(where)
          .orderBy(desc(projectReports.createdAt), desc(projectReports.id)).limit(pageSize).offset((page - 1) * pageSize)
        return { items, page, pageSize, total, totalPages: Math.ceil(total / pageSize) }
      }, { isolationLevel: 'repeatable read' })
      res.json(result)
    })
  }
  router.patch('/api/admin/reports/:id', auth, requireAdmin, validateId('REPORT_NOT_FOUND', 'Không tìm thấy báo cáo.'), validateBody(resolveBody), async (_req, res) => {
    const id = idOf(res), actor = currentUser(res), { action, reason } = inputOf<z.output<typeof resolveBody>>(res)
    const result = await deps.db.transaction(async (tx) => {
      const [report] = await tx.select().from(projectReports).where(eq(projectReports.id, id)).for('update')
      if (!report) throw new HttpError(404, 'REPORT_NOT_FOUND', 'Không tìm thấy báo cáo.')
      if (report.status !== 'pending') throw new HttpError(409, 'REPORT_ALREADY_RESOLVED', 'Báo cáo đã được xử lý.')
      let hidden = false
      if (action === 'hide_project') {
        const project = await deps.projects.findProject(tx, report.projectId, { lock: true })
        if (!project) throw new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
        if (!project.hiddenAt) {
          await writeProjectModeration(tx, deps, report.projectId, reason, true, actor)
          hidden = true
        }
      }
      const status = action === 'dismiss' ? 'dismissed' : 'resolved'
      await tx.update(projectReports).set({ status, resolutionReason: reason, resolvedAt: new Date(), resolvedBy: actor.id }).where(eq(projectReports.id, id))
      return { id, projectId: report.projectId, status, hidden }
    })
    const { hidden, ...response } = result
    if (hidden) deps.events?.publish(result.projectId, { kind: 'project-hidden' })
    res.json(response)
  })
  return router
}
