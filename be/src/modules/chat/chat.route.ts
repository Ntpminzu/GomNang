import { summarizeGuardRun } from './chat.guard-metadata.ts'
import type { GuardMetrics } from './chat.guard-types.ts'
import { Router, type RequestHandler } from 'express'
import { idOf, inputOf, validateBody, validateId } from '../../common/middleware/validation.ts'
import { pendingInteractions, listUserHistory, pageQuery, type PageInput } from './agent-history.repository.ts'
import { activeInteractionDraft, resolveInteraction, resultStatus, resumeContext } from './agent-interactions.repository.ts'
import type { AgentChatResult } from '@gomnang/domain/agent.ts'
import { validateQuery } from '../../common/middleware/validation.ts'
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
import { beginAgentRequest, replayAgentMessage, finishAgentRequest, type AgentTraceStep } from './agent-telemetry.repository.ts'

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
  const db = deps.chatDb ?? actions.db
  for (const [path, list] of [['history', listUserHistory], ['interactions/pending', pendingInteractions]] as const) {
    router.get('/api/agent/' + path, auth, validateQuery(pageQuery.extend({ before: pageQuery.shape.cursor })), async (_req, res) => {
      const actor = currentUser(res)
      if (actor.role !== 'user') throw new HttpError(403, 'USER_REQUIRED', 'Lịch sử dành cho tài khoản User.')
      const page = inputOf<PageInput & { before?: string }>(res)
      res.json(await list(db, actor.id, { ...page, cursor: page.before ?? page.cursor }))
    })
  }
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
    const started = performance.now()
    const guardSamples: { purpose: 'routing' | 'execution'; metrics: GuardMetrics }[] = []
    const telemetry = (errorCode: string | null = null) => ({
      durationMs: Math.round(performance.now() - started), errorCode,
      guardRuns: guardSamples.map(({ purpose, metrics }) => summarizeGuardRun(purpose, metrics)),
    })
    let tracked: Awaited<ReturnType<typeof beginAgentRequest>> | undefined
    try {
      const input = inputOf<AgentChatInput>(res)
      const actor = maybeUser(res)
      const runtime: AgentRunDeps = { ...deps, model: config.model, guardSample: (purpose, metrics) => guardSamples.push({ purpose, metrics }) }
      const group = actor?.role === 'user'
      if (!group && input.interactionId) throw new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Yêu cầu không khả dụng.')
      if (group) {
        const existing = await replayAgentMessage(db, actor.id, input)
        if (existing) { res.json(existing.replay); return }
      }
      const choice = group ? await resolveInteraction(db, actor, input, runtime, cancel.signal).catch(async error => {
        if (!input.interactionId && !input.selectedDraft) {
          tracked = await beginAgentRequest(db, { actor, rawMessage: input.message, conversationId: input.conversationId, chat: input, group: true })
        }
        throw error
      }) : {}
      const routed = { ...input, interactionId: choice.id, expectedInteractionVersion:input.expectedInteractionVersion??choice.version, history: group ? [] : input.history }
      tracked = await beginAgentRequest(db, { actor, rawMessage: req.body.message, conversationId: input.conversationId, chat: routed, group: group && !choice.choices, fingerprint: input })
      if (tracked.replay) { res.json(tracked.replay); return }
      if (choice.id && actor && tracked.previous === 'awaiting_confirmation' && !routed.selectedDraft) {
        const pending = await activeInteractionDraft(db, actor.id, choice.id)
        if (pending) routed.selectedDraft = { id: pending.id, version: pending.version }
      }
      if (choice.id && actor) {
        const previous = await resumeContext(db, choice.id, actor.id)
        routed.history = previous.history
        routed.context ??= previous.context
      }
      routed.interactionId = tracked.interactionId
      const result: AgentChatResult = choice.guardReply ? {
        ...choice.guardReply, runId: tracked.requestId, conversationId: tracked.conversationId, steps: [], sources: []
      } : choice.choices ? {
        kind: 'clarification', message: 'Bạn muốn tiếp tục yêu cầu nào?', runId: tracked.requestId, conversationId: tracked.conversationId,
        interactionChoices: choice.choices, sources: [], steps: []
      } : await runAgent({
        ...runtime, tracking: { runId: tracked.requestId, conversationId: tracked.conversationId, steps },
        selectedDraft: (id, version, owner) => readSelectedDraft(actions, id, version, owner),
      }, routed, actor, cancel.signal)
      cancel.signal.throwIfAborted()
      if (tracked.interactionId) { result.interactionId = tracked.interactionId; result.interactionStatus = resultStatus(result) }
      await finishAgentRequest(db, tracked, 'completed', result.message, steps, new Date(), result, telemetry())
      res.json(result)
    } catch (err) {
      if (tracked) await finishAgentRequest(db, tracked, res.destroyed ? 'cancelled' : 'failed', null, steps, new Date(), undefined, telemetry(err instanceof HttpError ? err.code : 'AGENT_INTERNAL_ERROR')).catch(() => {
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
