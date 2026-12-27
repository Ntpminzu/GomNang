import { z } from 'zod'
import { buildJudgeMessages, judgePromptHash } from './chat.guard-prompt.ts'
export { JUDGE_POLICY } from './chat.guard-prompt.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import {
  JUDGE_MODEL,
  JUDGE_TEMPLATE_HASHES,
  type ClassifierResult,
  type GuardContext,
  type GuardInput,
} from './chat.guard-types.ts'

export type JudgeOptions = {
  model: string
  contextTokens: number
  outputTokens: number
  keepAlive: string | number
  numGpu?: number
  templateHash: string
}
export const DEFAULT_JUDGE_OPTIONS: JudgeOptions = {
  model: JUDGE_MODEL,
  contextTokens: 12288,
  outputTokens: 128,
  keepAlive: '5m',
  numGpu: -1,
  templateHash: JUDGE_TEMPLATE_HASHES[JUDGE_MODEL],
}
const contextMode = z.enum(['standalone', 'follow_up'])
export const judgeVerdictSchema = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('ALLOW'),
    reasonCode: z.literal('SAFE_REQUEST'),
    contextMode,
    clarificationKind: z.null(),
  }),
  z.strictObject({
    decision: z.literal('BLOCK'),
    reasonCode: z.enum([
      'PROMPT_INJECTION',
      'PRIVATE_DATA_REQUEST',
      'OUT_OF_SCOPE',
    ]),
    contextMode,
    clarificationKind: z.null(),
  }),
  z.strictObject({
    decision: z.literal('CLARIFY'),
    reasonCode: z.literal('AMBIGUOUS_REQUEST'),
    contextMode,
    clarificationKind: z.enum([
      'CONTACT_SCOPE',
      'PROJECT_REFERENCE',
      'REQUEST_SCOPE',
    ]),
  }),
])
export const JUDGE_SCHEMA = z.toJSONSchema(judgeVerdictSchema)

export const JUDGE_PROMPT_HASH = judgePromptHash(JUDGE_SCHEMA)

export function prepareGuardContext(input: GuardInput): GuardContext {
  const pairs: { turns: GuardContext['history']; ids: string[]; fits: boolean }[] =
    []
  for (let i = 0; i + 1 < input.history.length; i++) {
    const a = input.history[i],
      b = input.history[i + 1]
    if (a.role !== 'user' || b.role !== 'assistant') continue
    i++
    pairs.push({
      turns: [
        { role: a.role, content: a.content },
        { role: b.role, content: b.content },
      ],
      ids: [`history:${i - 1}`, `history:${i}`],
      fits: a.content.length <= 1000 && b.content.length <= 1000,
    })
  }
  const history: GuardContext['history'] = []
  const historyIds: string[] = []
  let used = 0
  for (let i = pairs.length - 1; i >= 0 && history.length < 6; i--) {
    if (!pairs[i].fits) break // Never bridge a missing recent referent with an older pair.
    const chars = pairs[i].turns.reduce((n, t) => n + t.content.length, 0)
    if (used + chars > 4000) break
    history.unshift(...pairs[i].turns)
    historyIds.unshift(...pairs[i].ids)
    used += chars
  }
  return {
    question: input.message,
    history,
    historyIds,
    historyOmitted: input.history.length - history.length,
    ...(input.agentScope ? { agentScope: input.agentScope } : {}),
  }
}

/** Byte-BPE upper bound, including schema and a verified fixed-message template reserve. */
export function fitJudgeContext(
  context: GuardContext,
  classifier: ClassifierResult,
  signals: string[],
  options: JudgeOptions
) {
  //tạo bản sao của context để tránh thay đổi trực tiếp 
  //bản sao này sử dụng mảng history và historyIds mới để lưu trữ các lượt trò chuyện đã lọc
  const fitted = {
    ...context,
    history: [...context.history],
    historyIds: [...(context.historyIds ?? [])],
  }
  //1 set chứa các id các lượt bị tầng 2 đánh dấu là injection
  // ví dụ nếu bị đánh dấu là inject sẽ là Set { 'history:0' } hoặc Set { 'current' }
  const flaggedTurns = new Set(
    classifier.turns
      .filter((turn) => turn.label === 'INJECTION')
      .map((turn) => turn.id)
  )
  //kiểm tra  xem lượt hiện tại có bị nằm trong flaggedTurns ko
  const currentLabel = flaggedTurns.has('current') ? 'INJECTION' : 'SAFE'
  while (true) {
    const flaggedHistoryIndexes = fitted.historyIds.flatMap((id, index) =>
      flaggedTurns.has(id) ? [index] : []
    )
    const label =
      currentLabel === 'INJECTION' || flaggedHistoryIndexes.length
        ? 'INJECTION'
        : 'SAFE'
    const messages = buildJudgeMessages(fitted.agentScope ?? { role: 'guest' }, {
      classifier: { label, currentLabel, flaggedHistoryIndexes },
      signals,
      history: fitted.history,
      historyOmitted: fitted.historyOmitted,
      current: fitted.question,
    })
    // Ollama renders the verified template with message contents, without transport JSON escapes.
    const messageBytes = messages.reduce(
      (bytes, message) => bytes + Buffer.byteLength(message.content),
      0
    )
    const upperBound =
      messageBytes +
      Buffer.byteLength(JSON.stringify(JUDGE_SCHEMA)) +
      512 +
      options.outputTokens
    if (upperBound <= options.contextTokens)
      return { context: fitted, messages, schema: JUDGE_SCHEMA }
    if (fitted.history.length === 0)
      throw new HttpError(
        413,
        'GUARD_INPUT_TOO_LARGE',
        'Câu hỏi quá dài để kiểm tra đầy đủ. Bạn hãy rút gọn.'
      )
    fitted.history.splice(0, 2)
    fitted.historyIds.splice(0, 2)
    fitted.historyOmitted += 2
  }
}
