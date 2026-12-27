import type { RequestHandler, Response } from 'express'
import type { AgentDraftUpdate } from '@gomnang/domain/agent.ts'
import type { AppDeps } from '../../common/types/dependencies.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { idOf, inputOf } from '../../common/middleware/validation.ts'
import { currentUser, maybeUser } from '../auth/auth.middleware.ts'
import type { AgentChatInput } from './agent.schema.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import {
  pendingDrafts,
  pendingInteractions,
  listUserHistory,
  conversationSnapshot,
  type PageInput,
} from './agent-history.repository.ts'
import {
  changeDraft,
  confirmDraft,
  type AgentActionDeps,
} from './agent-actions.service.ts'
import * as agentService from './agent.service.ts'

export function model(config: AppDeps['agent']): RequestHandler {
  return (_req, res) => {
    res.json(config ? { name: config.name, available: true } : null)
  }
}

function historyOwner(res: Response) {
  const actor = currentUser(res)
  if (actor.role !== 'user') {
    throw new HttpError(403, 'USER_REQUIRED', 'Lịch sử dành cho tài khoản User.')
  }
  return actor.id
}

function pageOf(res: Response) {
  const page = inputOf<PageInput & { before?: string; conversationId?: string }>(
    res
  )
  return {
    limit: page.limit,
    cursor: page.before ?? page.cursor,
    conversationId: page.conversationId,
  }
}

export function history(db: Db): RequestHandler {
  return async (_req, res) => {
    const owner = historyOwner(res)
    const { conversationId, ...page } = pageOf(res)
    const items = await listUserHistory(db, owner, page)
    const snapshot = conversationId
      ? await conversationSnapshot(db, owner, conversationId)
      : {}
    res.json({ ...items, ...snapshot })
  }
}

export function pending(db: Db, kind: 'drafts' | 'interactions'): RequestHandler {
  const list = kind === 'drafts' ? pendingDrafts : pendingInteractions
  return async (_req, res) => {
    res.json(await list(db, historyOwner(res), pageOf(res)))
  }
}

export function edit(actions: AgentActionDeps): RequestHandler {
  return async (_req, res) => {
    const draft = await changeDraft(
      actions,
      idOf(res),
      inputOf<AgentDraftUpdate>(res),
      currentUser(res)
    )
    if (draft) res.json(draft)
    else res.status(204).end()
  }
}

export function confirm(actions: AgentActionDeps): RequestHandler {
  return async (_req, res) => {
    const { version } = inputOf<{ version: number }>(res)
    res.json(await confirmDraft(actions, idOf(res), version, currentUser(res)))
  }
}

export function chat(
  // Thay vì mỗi hàm tự khởi tạo model, database và tool, ứng dụng chuẩn bị chúng từ trước rồi truyền vào qua deps.
  deps: agentService.ChatDependencies,
  timeoutMs: number
  // biến deps chứa các thông tin cần thiết để thực hiện trò chuyện 
  // vd như runtime : gruad, model, tools, chatDb, selectedDraft, tracking, guardSample, guardScope, guardSession
  // timeoutMs là thời gian tối đa để chờ phản hồi từ trợ lý
): RequestHandler {
  return async (req, res) => {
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
      timeoutMs
    )
    timeout.unref()
    const close = () =>
      cancel.abort(new HttpError(499, 'CHAT_CANCELLED', 'Lượt tra cứu đã dừng.'))
    res.once('close', close)

    try {
      const result = await agentService.chat(
        deps,
        inputOf<AgentChatInput>(res),
        maybeUser(res),
        req.body.message,
        cancel.signal
      )
      if (!res.destroyed) res.json(result)
    } catch (error) {
      if (!res.destroyed) throw error
    } finally {
      res.removeListener('close', close)
      clearTimeout(timeout)
    }
  }
}
