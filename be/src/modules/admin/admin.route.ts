import { Router, type RequestHandler } from 'express'
import { requireAdmin } from '../auth/auth.middleware.ts'
import { idOf, inputOf, validateBody, validateId, validateQuery } from '../../common/middleware/validation.ts'
import { currentUser } from '../auth/auth.middleware.ts'
import { adminActionsQuery, adminProjectsQuery, createVerifierBody, moderationBody, type AdminActionsQuery, type AdminProjectsQuery } from './admin.schema.ts'
import { listAdminActions } from './admin.actions.repository.ts'
import { listAdminProjects } from './admin.projects.repository.ts'
import { adminProjectDetail, moderateProject } from './admin.moderation.service.ts'
import { aiUsageController, createVerifierController, listVerifiersController } from './admin.controller.ts'
import { accountReasonBody, adminUsersQuery, type AdminUsersQuery } from './admin.schema.ts'
import { adminUserDetail, listAdminUsers, setAccountLock } from './admin.users.ts'
import type { AdminDeps } from './admin.types.ts'
import { adminChatRequestId } from './admin.schema.ts'
import { getChatRequestDetail } from './admin.chat-requests.repository.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { z } from 'zod'
import { getAgentRequestDetail, listAgentRequests, listAgentToolCalls } from './admin.agent-requests.repository.ts'
import { AGENT_TOOLS } from '@gomnang/domain/agent.ts'

import { adminAiActivityQuery } from './admin.schema.ts'
import { getAssessmentActivity, listAdminAiActivity } from './admin.ai-activity.repository.ts'
import { listActivity, interactionDetail } from './admin.agent-activity.repository.ts'

const agentRequestsQuery = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(256).optional(),
})

const validateChatRequestId: RequestHandler = (req, res, next) => {
  const id = adminChatRequestId.safeParse(req.params.requestId)
  if (!id.success) throw new HttpError(400, 'BAD_REQUEST', 'Mã lượt chat không hợp lệ.')
  res.locals.chatRequestId = id.data
  next()
}

export function adminRoutes(deps: AdminDeps, auth: RequestHandler) {
  const router = Router()
  router.use('/api/admin', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() }, auth, requireAdmin)
  router.get('/api/admin/verifiers', listVerifiersController(deps))
  const userId = validateId('USER_NOT_FOUND', 'Không tìm thấy tài khoản.')
  router.get('/api/admin/users', validateQuery(adminUsersQuery), async (_req, res) => {
    res.json(await deps.db.transaction((tx) => listAdminUsers(tx, inputOf<AdminUsersQuery>(res)), { isolationLevel: 'repeatable read' }))
  })
  router.get('/api/admin/users/:id', userId, async (_req, res) => {
    res.json(await deps.db.transaction((tx) => adminUserDetail(tx, idOf(res)), { isolationLevel: 'repeatable read' }))
  })
  for (const operation of ['lock', 'unlock'] as const) {
    router.post(`/api/admin/users/:id/${operation}`, userId, validateBody(accountReasonBody), async (_req, res) => {
      res.json(await setAccountLock(deps, idOf(res), operation === 'lock', inputOf<{ reason: string }>(res).reason, currentUser(res)))
    })
  }
  router.get('/api/admin/actions', validateQuery(adminActionsQuery), async (_req, res) => {
    res.json(await deps.db.transaction((tx) => listAdminActions(tx, inputOf<AdminActionsQuery>(res)), { isolationLevel: 'repeatable read' }))
  })
  router.get('/api/admin/projects', validateQuery(adminProjectsQuery), async (_req, res) => {
    res.json(await deps.db.transaction((tx) => listAdminProjects(tx, inputOf<AdminProjectsQuery>(res)), { isolationLevel: 'repeatable read' }))
  })
  const projectId = validateId('PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
  router.get('/api/admin/projects/:id', projectId, async (_req, res) => { res.json(await adminProjectDetail(deps, idOf(res), currentUser(res))) })
  for (const operation of ['hide', 'restore'] as const) {
    router.post(`/api/admin/projects/:id/${operation}`, projectId, validateBody(moderationBody), async (_req, res) => {
      res.json(await moderateProject(deps, idOf(res), inputOf<{ reason: string }>(res).reason, operation === 'hide', currentUser(res)))
    })
  }
  router.get('/api/admin/ai-usage', aiUsageController(deps))
  router.get('/api/admin/ai-usage/activity', validateQuery(adminAiActivityQuery), async (_req, res) => {
    res.json(await listAdminAiActivity(deps.db, inputOf<z.output<typeof adminAiActivityQuery>>(res)))
  })
  router.get('/api/admin/ai-usage/assessment/requests/:id', async (req, res) => {
    const id = z.uuid().safeParse(req.params.id)
    if (!id.success) throw new HttpError(400, 'BAD_REQUEST', 'Mã lượt đánh giá không hợp lệ.')
    res.json(await getAssessmentActivity(deps.db, id.data))
  })
  const chatRequestPath = '/api/admin/ai-usage/chat/requests/:requestId'
  router.get(chatRequestPath, validateChatRequestId, async (_req, res) => {
    res.json(await getChatRequestDetail(deps.db, res.locals.chatRequestId))
  })
  const activityQuery = agentRequestsQuery.extend({ from: z.iso.datetime({ offset: true }).optional(), to: z.iso.datetime({ offset: true }).optional() })
  router.get('/api/admin/ai-usage/agent/activity', validateQuery(activityQuery), async (_req, res) => {
    res.json(await listActivity(deps.db, inputOf<z.output<typeof activityQuery>>(res)))
  })
  router.get('/api/admin/ai-usage/agent/interactions/:id', validateId('AGENT_INTERACTION_NOT_FOUND', 'Không tìm thấy yêu cầu.'), async (_req, res) => {
    res.json(await interactionDetail(deps.db, idOf(res)))
  })
  const toolCallsQuery = agentRequestsQuery.extend({ tool: z.enum(AGENT_TOOLS).optional(), status: z.enum(['ok', 'denied', 'error']).optional(),
    role: z.enum(['guest', 'user', 'verifier', 'admin']).optional(), from: z.iso.datetime({ offset: true }).optional(), to: z.iso.datetime({ offset: true }).optional() })
  router.get('/api/admin/ai-usage/agent/tool-calls', validateQuery(toolCallsQuery), async (_req, res) => {
    res.json(await listAgentToolCalls(deps.db, inputOf<z.output<typeof toolCallsQuery>>(res)))
  })
  const agentRequestsPath = '/api/admin/ai-usage/agent/requests'
  router.get(agentRequestsPath, validateQuery(agentRequestsQuery), async (_req, res) => {
    res.json(await listAgentRequests(deps.db, inputOf<z.output<typeof agentRequestsQuery>>(res)))
  })
  router.get(`${agentRequestsPath}/:requestId`, async (req, res) => {
    const id = z.uuid().safeParse(req.params.requestId)
    if (!id.success) throw new HttpError(400, 'BAD_REQUEST', 'Mã lượt Agent không hợp lệ.')
    res.json(await getAgentRequestDetail(deps.db, id.data))
  })
  router.post('/api/admin/verifiers', validateBody(createVerifierBody), createVerifierController(deps))
  return router
}
