import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import {
  validateBody,
  validateId,
  validateQuery,
} from '../../common/middleware/validation.ts'
import type { AppDeps } from '../../common/types/dependencies.ts'
import type { AgentRunDeps } from './chat.agent.ts'
import type { AgentActionDeps } from './agent-actions.service.ts'
import { pageQuery } from './agent-history.repository.ts'
import {
  agentChatRequest,
  agentDraftUpdate,
  agentDraftVersion,
} from './agent.schema.ts'
import * as controller from './agent.controller.ts'

export function agentRoutes(
  config: AppDeps['agent'],
  deps: Omit<AgentRunDeps, 'model'>,
  optionalAuth: RequestHandler,
  auth: RequestHandler,
  actions: AgentActionDeps
) {
  const router = Router()
  router.use('/api/agent', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  const db = deps.chatDb ?? actions.db
  const page = pageQuery.extend({ before: pageQuery.shape.cursor })
  const draftId = validateId('AGENT_DRAFT_NOT_FOUND', 'Không tìm thấy bản nháp.')

  router.get('/api/agent/model', controller.model(config))

  // bắt đầu ở đây
  if (config) {
    router.post(
      '/api/agent/chat',
      optionalAuth,
      validateBody(agentChatRequest),
      // lúc này dữ liệu đã đc kiểm tra và chuẩn hóa 
      //lwuu thành res.locals.input = {
      //message: 'Tôi muốn tạo dự án thì làm thế nào?',
      //history: [],
      //clientMessageId: '75fa1157-...'
      //}
      controller.chat(
        { runtime: { ...deps, model: config.model }, actions },
        config.timeoutMs
      )
    )
  }

  router.get(
    '/api/agent/history',
    auth,
    validateQuery(page.extend({ conversationId: z.uuid().optional() })),
    controller.history(db)
  )
  for (const kind of ['interactions', 'drafts'] as const) {
    router.get(
      '/api/agent/' + kind + '/pending',
      auth,
      validateQuery(page),
      controller.pending(db, kind)
    )
  }
  router.patch(
    '/api/agent/drafts/:id',
    auth,
    draftId,
    validateBody(agentDraftUpdate),
    controller.edit(actions)
  )
  router.post(
    '/api/agent/drafts/:id/confirm',
    auth,
    draftId,
    validateBody(agentDraftVersion),
    controller.confirm(actions)
  )
  return router
}
