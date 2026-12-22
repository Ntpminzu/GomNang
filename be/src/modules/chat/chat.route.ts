import { summarizeGuardRun } from './chat.guard-metadata.ts'
import type { GuardMetrics } from './chat.guard-types.ts'
import { Router, type RequestHandler } from 'express'
import { idOf, inputOf, validateBody, validateId } from '../../common/middleware/validation.ts'
import { pendingDrafts, pendingInteractions, listUserHistory, pageQuery, conversationSnapshot, type PageInput } from './agent-history.repository.ts'
import { activeInteractionDraft, checkExplicitTarget, draftHistory, resultStatus, resumeContext } from './agent-interactions.repository.ts'
import type { AgentChatResult } from '@gomnang/domain/agent.ts'
import { validateQuery } from '../../common/middleware/validation.ts'
import { z } from 'zod'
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
  const userOnly = (actor: ReturnType<typeof currentUser>) => {
    if (actor.role !== 'user') throw new HttpError(403, 'USER_REQUIRED', 'Lịch sử dành cho tài khoản User.')
  }
  router.get('/api/agent/history', auth, validateQuery(pageQuery.extend({ before: pageQuery.shape.cursor, conversationId: z.uuid().optional() })), async (_req, res) => {
    const actor = currentUser(res)
    userOnly(actor)
    const page = inputOf<PageInput & { before?: string; conversationId?: string }>(res)
    const history = await listUserHistory(db, actor.id, { limit: page.limit, cursor: page.before ?? page.cursor })
    if (!page.conversationId) { res.json(history); return }
    res.json({ ...history, ...await conversationSnapshot(db, actor.id, page.conversationId) })
  })
  for (const [path, list] of [['interactions/pending', pendingInteractions], ['drafts/pending', pendingDrafts]] as const) {
    router.get('/api/agent/' + path, auth, validateQuery(pageQuery.extend({ before: pageQuery.shape.cursor })), async (_req, res) => {
      const actor = currentUser(res)
      userOnly(actor)
      const page = inputOf<PageInput & { before?: string }>(res)
      res.json(await list(db, actor.id, { limit: page.limit, cursor: page.before ?? page.cursor }))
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
  // bắt đầu ở đây
  if (config)
    router.post(
      '/api/agent/chat',
      optionalAuth,
      validateBody(agentChatRequest),
      async (req, res) => {
        const cancel = new AbortController()
        const timeout = setTimeout(
          () =>
            cancel.abort(
              new HttpError(
                504,
                'AGENT_TIMEOUT',
                'Trợ lý phản hồi quá lâu. Vui lòng thử lại.'
              )
            ),
          config.timeoutMs
        )
        timeout.unref()
        const close = () =>
          cancel.abort(
            new HttpError(499, 'CHAT_CANCELLED', 'Lượt tra cứu đã dừng.')
          )
        res.once('close', close)
        const steps: AgentTraceStep[] = []
        const started = performance.now()
        const guardSamples: { purpose: 'execution'; metrics: GuardMetrics }[] = []
        const telemetry = (errorCode: string | null = null) => ({
          durationMs: Math.round(performance.now() - started),
          errorCode,
          guardRuns: guardSamples.map(({ purpose, metrics }) =>
            summarizeGuardRun(purpose, metrics)
          ),
        })
        let tracked: Awaited<ReturnType<typeof beginAgentRequest>> | undefined
        try {
          const input = inputOf<AgentChatInput>(res)
          const actor = maybeUser(res)
          const runtime: AgentRunDeps = {
            ...deps,
            model: config.model,
            guardSample: (purpose, metrics) =>
              guardSamples.push({ purpose, metrics }),
          }
          const user = actor?.role === 'user'
          if (!user && (input.interactionId || input.projectChoice))
            throw new HttpError(
              404,
              'AGENT_CONVERSATION_NOT_FOUND',
              'Yêu cầu không khả dụng.'
            )
          if (user) {
            const existing = await replayAgentMessage(db, actor.id, input)
            if (existing) {
              res.json(existing.replay)
              return
            }
            await checkExplicitTarget(db, actor, input)
          }
          // Chế độ xác định từ dữ liệu khai báo: có selectedDraft là sửa nháp, còn lại là chat thường (kể cả nút chọn dự án).
          const mode = input.selectedDraft
            ? ('draft_edit' as const)
            : ('chat' as const)
          tracked = await beginAgentRequest(db, {
            actor,
            rawMessage: req.body.message,
            conversationId: input.conversationId,
            chat: input,
            mode,
            fingerprint: input,
            group: user && (mode === 'chat' || !!input.interactionId),
          })
          if (tracked.replay) {
            res.json(tracked.replay)
            return
          }
          const routed: AgentChatInput = {
            ...input,
            history: user ? (tracked.history ?? []) : input.history,
            interactionId: tracked.interactionId,
            conversationId: tracked.conversationId,
            runId: tracked.requestId,
          }
          if (tracked.choiceContext) routed.context = tracked.choiceContext
          if (user && input.interactionId) {
            // Caller cũ gửi đích tường minh: giữ cách đọc ngữ cảnh theo việc.
            if (
              tracked.previous === 'awaiting_confirmation' &&
              !routed.selectedDraft
            ) {
              const pending = await activeInteractionDraft(
                db,
                actor.id,
                input.interactionId
              )
              if (pending)
                routed.selectedDraft = { id: pending.id, version: pending.version }
            }
            const previous = await resumeContext(db, input.interactionId, actor.id)
            routed.history = previous.history
            routed.context ??= previous.context
          } else if (user && mode === 'draft_edit' && input.selectedDraft) {
            routed.history = await draftHistory(
              db,
              actor.id,
              input.selectedDraft.id
            )
          }
          const result: AgentChatResult = await runAgent(
            {
              ...runtime,
              tracking: {
                runId: tracked.requestId,
                conversationId: tracked.conversationId,
                steps,
              },
              guardSession: {
                projectSelected: tracked.choiceContext ? true : undefined,
                hasActiveClarification: routed.selectedDraft
                  ? undefined
                  : tracked.hasActiveClarification,
              },
              selectedDraft: (id, version, owner) =>
                readSelectedDraft(actions, id, version, owner),
            },
            routed,
            actor,
            cancel.signal
          )
          cancel.signal.throwIfAborted()
          if (tracked.interactionId) {
            result.interactionId = tracked.interactionId
            result.interactionStatus = resultStatus(result)
          }
          const judge = guardSamples[0]?.metrics.judge
          const contextMode =
            user &&
            mode === 'chat' &&
            !routed.selectedDraft &&
            result.kind !== 'refused' &&
            (judge?.decision === 'ALLOW' || judge?.decision === 'CLARIFY')
              ? tracked.choiceContext
                ? 'follow_up'
                : (judge.contextMode ?? undefined)
              : undefined
          await finishAgentRequest(
            db,
            tracked,
            'completed',
            result.message,
            steps,
            new Date(),
            result,
            telemetry(),
            contextMode
          )
          res.json(result)
        } catch (err) {
          if (tracked)
            await finishAgentRequest(
              db,
              tracked,
              res.destroyed ? 'cancelled' : 'failed',
              null,
              steps,
              new Date(),
              undefined,
              telemetry(
                err instanceof HttpError ? err.code : 'AGENT_INTERNAL_ERROR'
              )
            ).catch(() => {
              log('error', 'agent telemetry write failed', {
                runId: tracked?.requestId,
              })
            })
          if (!res.destroyed) throw err
        } finally {
          res.removeListener('close', close)
          clearTimeout(timeout)
        }
      }
    )
  return router
}
