import type { UserRow } from '@gomnang/domain/types.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import type { AgentChatInput } from './agent.schema.ts'
import {
  activeInteractionDraft,
  checkExplicitTarget,
  draftHistory,
  resultStatus,
  resumeContext,
} from './agent-interactions.repository.ts'
import {
  beginAgentRequest,
  replayAgentMessage,
  finishAgentRequest,
  type AgentTraceStep,
} from './agent-telemetry.repository.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { summarizeGuardRun } from './chat.guard-metadata.ts'
import type { GuardMetrics } from './chat.guard-types.ts'
import type { AgentChatResult } from '@gomnang/domain/agent.ts'
import { runAgent, type AgentRunDeps } from './chat.agent.ts'
import { readSelectedDraft, type AgentActionDeps } from './agent-actions.service.ts'

type TrackedRequest = Awaited<ReturnType<typeof beginAgentRequest>>

/** Chọn lịch sử cho Guard từ snapshot đã khóa, chỉ đọc riêng khi tiếp tục việc hoặc sửa nháp. */
export async function resolveChatHistory(
  db: Db,
  input: AgentChatInput,
  actor: UserRow | null,
  tracked: TrackedRequest
): Promise<AgentChatInput> {
  const user = actor?.role === 'user'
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
    if (tracked.previous === 'awaiting_confirmation' && !routed.selectedDraft) {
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
  } else if (user && input.selectedDraft) {
    routed.history = await draftHistory(db, actor.id, input.selectedDraft.id)
  }
  return routed
}

export type ChatDependencies = {
  runtime: AgentRunDeps
  actions: AgentActionDeps
}

export async function chat(
  { runtime, actions }: ChatDependencies,
  input: AgentChatInput,
  actor: UserRow | null,
  rawMessage: string,
  signal: AbortSignal
): Promise<AgentChatResult> {
  const db = runtime.chatDb ?? actions.db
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
  let tracked: TrackedRequest | undefined
  try {
    const user = actor?.role === 'user'
    if (!user && (input.interactionId || input.projectChoice))
      throw new HttpError(
        404,
        'AGENT_CONVERSATION_NOT_FOUND',
        'Yêu cầu không khả dụng.'
      )
    if (user) {
      const existing = await replayAgentMessage(db, actor.id, input)
      if (existing) return existing.replay
      await checkExplicitTarget(db, actor, input)
    }
    // Chế độ xác định từ dữ liệu khai báo: có selectedDraft là sửa nháp, còn lại là chat thường (kể cả nút chọn dự án).
    const mode = input.selectedDraft ? ('draft_edit' as const) : ('chat' as const)
    tracked = await beginAgentRequest(db, {
      actor,
      rawMessage,
      conversationId: input.conversationId,
      chat: input,
      mode,
      fingerprint: input,
      group: user && (mode === 'chat' || !!input.interactionId),
    })
    if (tracked.replay) return tracked.replay
    const routed = await resolveChatHistory(db, input, actor, tracked)
    const result: AgentChatResult = await runAgent(
      {
        ...runtime,
        guardSample: (purpose, metrics) => guardSamples.push({ purpose, metrics }),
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
      signal
    )
    signal.throwIfAborted()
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
    return result
  } catch (err) {
    if (tracked)
      await finishAgentRequest(
        db,
        tracked,
        signal.aborted &&
          signal.reason instanceof HttpError &&
          signal.reason.code === 'CHAT_CANCELLED'
          ? 'cancelled'
          : 'failed',
        null,
        steps,
        new Date(),
        undefined,
        telemetry(err instanceof HttpError ? err.code : 'AGENT_INTERNAL_ERROR')
      ).catch(() => {
        log('error', 'agent telemetry write failed', {
          runId: tracked?.requestId,
        })
      })
    throw err
  }
}
