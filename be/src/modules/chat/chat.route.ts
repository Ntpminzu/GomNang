import { Router, type RequestHandler } from 'express'
import { idOf, inputOf, validateBody, validateId } from '../../common/middleware/validation.ts'
import { chatBody } from './chat.schema.ts'
import type { ChatDeps } from './chat.service.ts'
import * as controller from './chat.controller.ts'
import { beginChatRequest, chatRequestError } from './chat.telemetry.ts'
import { agentChatRequest, agentDraftUpdate, agentDraftVersion, type AgentChatInput } from './agent.schema.ts'
import { runAgent, type AgentRunDeps } from './chat.agent.ts'
import type { AppDeps } from '../../common/types/dependencies.ts'
import { currentUser, maybeUser } from '../auth/auth.middleware.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { changeDraft, confirmDraft, readSelectedDraft, type AgentActionDeps } from './agent-actions.service.ts'
import type { AgentDraftUpdate } from '@gomnang/domain/agent.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import { beginAgentRequest, finishAgentRequest, type AgentTraceStep } from './agent-telemetry.repository.ts'

export function chatRoutes(deps: ChatDeps, optionalAuth: RequestHandler) {
  const router = Router()
  // lấy thông tin model chat
  router.get('/api/chat/model', controller.model(deps))
  // gửi câu hỏi chat và nhận câu trả lời       
  router.post('/api/chat', beginChatRequest(deps), optionalAuth, validateBody(chatBody), controller.answer(deps))
  router.use('/api/chat', chatRequestError)
  return router
}

export function agentRoutes(
  config: AppDeps['agent'], deps: Omit<AgentRunDeps, 'model'>, optionalAuth: RequestHandler,
  auth: RequestHandler, actions: AgentActionDeps,
) {
  const router = Router()
  router.use('/api/agent', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
  router.get('/api/agent/model', (_req, res) => {
    res.json(config ? { name: config.name, available: true } : null)
  })
  const draftId = validateId('AGENT_DRAFT_NOT_FOUND', 'Không tìm thấy bản nháp.')
  router.patch('/api/agent/drafts/:id', auth, draftId, validateBody(agentDraftUpdate), async (_req, res) => {
    const draft = await changeDraft(actions, idOf(res), inputOf<AgentDraftUpdate>(res), currentUser(res))
    if (draft) res.json(draft)
    else res.status(204).end()
  })
  router.post('/api/agent/drafts/:id/confirm', auth, draftId, validateBody(agentDraftVersion), async (_req, res) => {
    const { version } = inputOf<{ version: number }>(res)
    res.json(await confirmDraft(actions, idOf(res), version, currentUser(res)))
  })
  if (config) router.post('/api/agent/chat', optionalAuth, validateBody(agentChatRequest), async (req, res) => {
    const cancel = new AbortController()
    const timeout = setTimeout(() => cancel.abort(new HttpError(504, 'AGENT_TIMEOUT', 'Trợ lý phản hồi quá lâu. Vui lòng thử lại.')), config.timeoutMs)
    timeout.unref()
    const close = () => cancel.abort(new HttpError(499, 'CHAT_CANCELLED', 'Lượt tra cứu đã dừng.'))
    res.once('close', close)
    const steps: AgentTraceStep[] = []
    const db = deps.chatDb ?? actions.db
    let tracked: Awaited<ReturnType<typeof beginAgentRequest>> | undefined
    try {
      const input = inputOf<AgentChatInput>(res)
      const actor = maybeUser(res)
      tracked = await beginAgentRequest(db, { actor, rawMessage: req.body.message, conversationId: input.conversationId })
      const result = await runAgent({
        ...deps, model: config.model,
        tracking: { runId: tracked.requestId, conversationId: tracked.conversationId, steps },
        selectedDraft: (id, version, actor) => readSelectedDraft(actions, id, version, actor),
      }, input, actor, cancel.signal)
      cancel.signal.throwIfAborted()
      const completed = tracked
      res.once('finish', () => {
        void finishAgentRequest(db, completed, 'completed', result.message, steps).catch(() => {
          log('error', 'agent telemetry write failed', { runId: completed.requestId })
        })
      })
      res.once('close', () => {
        if (!res.writableFinished) void finishAgentRequest(db, completed, 'cancelled', null, steps).catch(() => {
          log('error', 'agent telemetry write failed', { runId: completed.requestId })
        })
      })
      res.json(result)
    } catch (err) {
      if (tracked) await finishAgentRequest(db, tracked, res.destroyed ? 'cancelled' : 'failed', null, steps).catch(() => {
        log('error', 'agent telemetry write failed', { runId: tracked?.requestId })
      })
      if (!res.destroyed) throw err
    } finally {
      res.removeListener('close', close)
      clearTimeout(timeout)
    }
  })
  return router
}
