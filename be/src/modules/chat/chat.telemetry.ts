import type { ErrorRequestHandler, RequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import type { ChatStatus } from '@gomnang/domain/types.ts'
import type { ChatStageTimingsMs } from '@gomnang/domain/ai-usage.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import { PROMPT_VERSION, QUERY_PROMPT_VERSION } from './chat.config.ts'
import type { ChatDeps } from './chat.service.ts'
import * as repository from './chat.telemetry.repository.ts'
import { createChatTimeout, normalizeChatFailure } from './chat.runtime.ts'
import { GUARD_VERSION, newGuardMetrics } from './chat.guard-types.ts'
import { serializeGuardMetrics } from './chat.guard-metadata.ts'
import { chatContentExpiry } from './chat.retention.ts'
// tạo dữ liệu ban đầu 
export function newChatRun(deps: ChatDeps) {
  return {
    correlationId: randomUUID(), guardVersion: GUARD_VERSION, guardMetadata: newGuardMetrics(),
    requestedProvider: 'ollama' as const,
    requestedModel: deps.model.name,
    actualModel: null as string | null,
    embeddingModel: deps.embedder.model,
    promptVersion: PROMPT_VERSION, queryPromptVersion: QUERY_PROMPT_VERSION,
    origin: null as 'rule' | 'model' | null,
    modelCalls: 0, embeddingCalls: 0,
    inputTokens: null as number | null, outputTokens: null as number | null,
    thinkingTokens: null as number | null, totalTokens: null as number | null,
    embeddingTokens: null as number | null,
    stageTimingsMs: { embedding: null, sourceLookup: null, generation: null, outputValidation: null } as
      Pick<ChatStageTimingsMs, 'embedding' | 'sourceLookup' | 'generation' | 'outputValidation'>,
    startedAt: new Date(),
  }
}
//định nghĩa chatrun type, là kiểu dữ liệu trả về của newChatRun
export type ChatRun = ReturnType<typeof newChatRun>
// bắt đầu ở đây 
/** Chuẩn bị trong RAM; chỉ ghi một bản tổng kết khi response kết thúc. */
export const beginChatRequest = (deps: ChatDeps): RequestHandler => (_req, res, next) => {
  //tạo timeout bằng cách gọi hàm createChatTimeout, lưu signal vào res.locals.chatSignal để dùng sau này
  const timeout = createChatTimeout()
  res.locals.chatSignal = timeout.signal
  //bắt đầu tạo đối tượng để theo dõi thông tin chat, lưu vào res.locals.chatRun để dùng sau này
  const run = newChatRun(deps)
  res.setHeader('X-Chat-Run-Id', run.correlationId)
  // res.locals là nơi gắn dữ liệu vào res  để dùng
  res.locals.chatRun = run
  //đăng ký xử lý khi response đóng ( khi res hoàn tất hoặc bị đóng sớm)
  res.once('close', () => {
    // xác định kết quả cuối cùng
    timeout.dispose()
    const outcome = res.locals.chatOutcome as { status: ChatStatus; reasonCode: string } | undefined
    const content = res.locals.chatContent as ChatContent | undefined
    const save = () => saveChatRequest(deps, run,
      res.writableFinished && outcome ? outcome.status : 'failed',
      res.writableFinished && outcome ? outcome.reasonCode : 'CHAT_CANCELLED',
      res.writableFinished ? res.statusCode : 499,
      content && { message: content.message, reply: res.writableFinished && outcome?.status !== 'failed' ? content.reply : null })
    // Abort settles pending stages before taking the allowlisted metadata snapshot.
    const work = res.locals.chatWork as Promise<unknown> | undefined
    if (work) void work.catch(() => {}).then(save)
    else void save()
      // 3 biến qtrong 
      //status: 'failed'
      //reasonCode: 'CHAT_CANCELLED'
      //httpStatus: 499
      // có 3 TH
      //1. res.writableFinished = true và outcome có giá trị => ghi log với status và reasonCode từ outcome
      //2. res.writableFinished = true và outcome không có giá trị => ghi log với status = failed và reasonCode = CHAT_CANCELLED
      //3. res.writableFinished = false => ghi log với status = failed và reasonCode = CHAT_CANCELLED và httpStatus = 499
  })
  next()
}
// hàm tạo bảng kết quả và lưu vào db
/** Best effort: lỗi log không đổi kết quả chat; không ghi message/stack lỗi DB. */
type ChatContent = { message: string; reply: string | null }

export async function saveChatRequest(deps: ChatDeps, run: ChatRun, status: ChatStatus, reasonCode: string, httpStatus: number, content?: ChatContent) {
  //Hàm nhận thông tin đang theo dõi và kết quả cuối cùng.
  const finishedAt = new Date()
  // sao chép các thuộc tính của run và thêm các thuộc tính khác 
  const row = {
    correlationId: run.correlationId, guardVersion: run.guardVersion, guardMetadata: serializeGuardMetrics(run.guardMetadata),
    stageTimingsMs: {
      queue: run.guardMetadata.queueMs,
      precheck: run.guardMetadata.precheck.durationMs,
      classifier: run.guardMetadata.classifier.durationMs,
      judge: run.guardMetadata.judge.durationMs,
      ...run.stageTimingsMs,
    },
    requestedProvider: run.requestedProvider, requestedModel: run.requestedModel, actualModel: run.actualModel,
    embeddingModel: run.embeddingModel, promptVersion: run.promptVersion, queryPromptVersion: run.queryPromptVersion,
    origin: run.origin, modelCalls: run.modelCalls, embeddingCalls: run.embeddingCalls,
    inputTokens: run.inputTokens, outputTokens: run.outputTokens, thinkingTokens: run.thinkingTokens, totalTokens: run.totalTokens,
    embeddingTokens: run.embeddingTokens, startedAt: run.startedAt,
    status, reasonCode, httpStatus, finishedAt,
    latencyMs: Math.max(0, finishedAt.getTime() - run.startedAt.getTime()),
  }
  try {
    await repository.saveRequest(deps.db, row, content && { ...content, expiresAt: chatContentExpiry(run.startedAt) })
  } catch {
    log('error', 'chat metadata unavailable', { ...row, code: 'CHAT_LOG_UNAVAILABLE' })
  }
}
// hàm này được gọi khi có lỗi xảy ra trong quá trình xử lý chat, đặc biệt là khi có lỗi trong controller.answer
// đầu tiên là kiểm tra có dữ liệu run chưa 
// tiếp theo kiểm tra role có bị cấm hay ko (trong history có role là system, developer, admin) => nếu có thì reasonCode = HISTORY_ROLE_FORBIDDEN và status = refused
// chuẩn hóa lỗi bằng hàm normalizeChatFailure => trả về HttpError
// chuẩn lỗi thành //failure.code
                  //failure.status
                  //failure.message
                  //failure.details
//History có role bị cấm.
//Lỗi đã chuẩn hóa có code BAD_REQUEST.
// lưu kết quả vào res.locals.chatOutcome để controller.answer có thể dùng để trả về cho client
export const chatRequestError: ErrorRequestHandler = (error, req, res, next) => {
  const run = res.locals.chatRun as ChatRun | undefined
  if (!run) { next(error); return }
  const forbiddenRole = Array.isArray(req.body?.history) && req.body.history.some((turn: unknown) => {
    if (!turn || typeof turn !== 'object' || !('role' in turn)) return false
    return typeof turn.role === 'string' && ['system', 'developer', 'admin'].includes(turn.role)
  })
  const failure = normalizeChatFailure(error)
  const status: ChatStatus = forbiddenRole && failure.code === 'BAD_REQUEST' ? 'refused' : 'failed'
  const reasonCode = status === 'refused' ? 'HISTORY_ROLE_FORBIDDEN' : failure.code
  res.locals.chatOutcome = { status, reasonCode }
  if (res.destroyed || res.writableEnded) return
  res.status(failure.status).json({ error: {
    code: failure.code, message: failure.message, details: failure.details,
    promptVersion: run.promptVersion, status, reasonCode,
  } })
}
