import { and, eq, sql } from 'drizzle-orm'
import {
  CHAT_STAGES, type AdminChatRequestDetail, type ChatStage,
  type ChatStageLatency, type ChatStageTimingsMs,
} from '@gomnang/domain/ai-usage.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Db, Exec } from '../../infrastructure/database/client.ts'
import { chatRequestContents as content, chatRequests as requests } from '../../infrastructure/database/schema.ts'

export const availableChatContent = and(eq(content.requestId, requests.requestId), sql`${content.expiresAt} > statement_timestamp()`)!

const legacyPaths: Partial<Record<ChatStage, string[]>> = {
  queue: ['queueMs'], precheck: ['precheck', 'durationMs'],
  classifier: ['classifier', 'durationMs'], judge: ['judge', 'durationMs'],
}

function timing(stage: ChatStage) {
  const path = legacyPaths[stage]
  const oldValue = path
    ? sql`jsonb_extract_path(${requests.guardMetadata}, ${sql.join(path.map(key => sql`${key}::text`), sql`, `)})`
    : sql`null::jsonb`
  const value = sql`case when ${requests.stageTimingsMs} is null then ${oldValue} else ${requests.stageTimingsMs} -> ${stage}::text end`
  return sql<number | null>`case when jsonb_typeof((${value})) = 'number' then ((${value}) #>> '{}')::float8 end`
}

export async function getChatStageLatency(tx: Exec, where: ReturnType<typeof and>): Promise<ChatStageLatency> {
  const projection = Object.fromEntries(CHAT_STAGES.map(stage => {
    const value = timing(stage)
    return [stage, sql<ChatStageLatency[ChatStage]>`jsonb_build_object(
      'sampleCount', count(${value})::int,
      'p50Ms', percentile_cont(0.5) within group (order by ${value}),
      'p95Ms', percentile_cont(0.95) within group (order by ${value})
    )`]
  }))
  const [summary] = await tx.select(projection).from(requests).where(where)
  return summary as ChatStageLatency
}

export async function getChatRequestDetail(db: Db, requestId: number): Promise<AdminChatRequestDetail> {
  const timings = sql.join(CHAT_STAGES.map(stage => sql`${stage}::text, ${timing(stage)}`), sql`, `)
  const [row] = await db.select({
    requestId: requests.requestId, startedAt: requests.startedAt, status: requests.status,
    reasonCode: requests.reasonCode, httpStatus: requests.httpStatus, latencyMs: requests.latencyMs,
    guardMetadata: requests.guardMetadata,
    stageTimingsMs: sql<ChatStageTimingsMs>`jsonb_build_object(${timings})`,
    content: { message: content.message, reply: content.reply, expiresAt: content.expiresAt },
  }).from(requests).leftJoin(content, availableChatContent).where(eq(requests.requestId, requestId))
  if (!row) throw new HttpError(404, 'CHAT_REQUEST_NOT_FOUND', 'Không tìm thấy lượt chat.')
  return {
    ...row,
    startedAt: row.startedAt.toISOString(),
    content: row.content && { ...row.content, expiresAt: row.content.expiresAt.toISOString() },
  }
}
