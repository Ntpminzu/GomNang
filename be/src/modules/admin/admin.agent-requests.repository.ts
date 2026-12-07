import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { AdminAgentRequestDetail, AdminAgentRequestSummary } from '@gomnang/domain/agent.ts'
import type { AdminAgentToolCall } from '@gomnang/domain/ai-usage.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import { agentConversations as conversations, agentRequestContents as contents, agentRequestSteps as steps, agentRequests as requests } from '../../infrastructure/database/schema.ts'
import { agentContentCutoff } from '../chat/agent-telemetry.repository.ts'
import { retentionDays, safeHistoryText } from '../chat/agent-history.repository.ts'
import { adminAgentRequestDetail } from '../chat/agent.schema.ts'

const cursorShape = z.tuple([z.iso.datetime(), z.uuid()])
function parseCursor(cursor: string) {
  try {
    const value = Buffer.from(cursor, 'base64url')
    if (value.toString('base64url') !== cursor) throw new Error()
    return cursorShape.parse(JSON.parse(value.toString('utf8')))
  } catch {
    throw new HttpError(400, 'BAD_REQUEST', 'Vị trí trang Agent không hợp lệ.')
  }
}

export async function listAgentRequests(db: Db, input: { limit: number; cursor?: string }): Promise<{
  items: AdminAgentRequestSummary[]; nextCursor: string | null;
}> {
  const cursor = input.cursor ? parseCursor(input.cursor) : null
  const rows = await db.select({
    requestId: requests.id, role: requests.role, startedAt: requests.startedAt, outcome: requests.outcome, toolCount: requests.toolCount,
  }).from(requests)
    .where(cursor ? sql`(${requests.startedAt}, ${requests.id}) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid)` : undefined)
    .orderBy(desc(requests.startedAt), desc(requests.id)).limit(input.limit + 1)
  const items = rows.slice(0, input.limit).map(row => ({ ...row, startedAt: row.startedAt.toISOString() }))
  const last = items.at(-1)
  const nextCursor = last && rows.length > input.limit
    ? Buffer.from(JSON.stringify([last.startedAt, last.requestId])).toString('base64url') : null
  return { items, nextCursor }
}

export async function getAgentRequestDetail(db: Db, requestId: string, now = new Date()): Promise<AdminAgentRequestDetail> {
  const [row] = await db.select({
    requestId: requests.id, role: requests.role, startedAt: requests.startedAt, outcome: requests.outcome,
    steps: steps.steps, userMessage: contents.userMessage, assistantMessage: contents.assistantMessage,
    lastMessageAt: conversations.lastMessageAt, durationMs: requests.durationMs, errorCode: requests.errorCode, guardRuns: requests.guardRuns,
  }).from(requests).leftJoin(steps, eq(steps.requestId, requests.id))
    .leftJoin(contents, eq(contents.requestId, requests.id))
    .leftJoin(conversations, and(eq(conversations.id, contents.conversationId),
      sql`${conversations.lastMessageAt} > ${agentContentCutoff(now).toISOString()}::timestamptz`))
    .where(eq(requests.id, requestId))
  if (!row) throw new HttpError(404, 'AGENT_REQUEST_NOT_FOUND', 'Không tìm thấy lượt Agent.')
  const base = { requestId, role: row.role, startedAt: row.startedAt.toISOString(), outcome: row.outcome, steps: row.steps ?? [] }
  const telemetry = { durationMs: row.durationMs, errorCode: row.errorCode, guardRuns: row.guardRuns }
  if ((row.role === 'user' || row.role === 'verifier') && row.lastMessageAt && row.userMessage !== null) {
    return { ...adminAgentRequestDetail.parse({ ...base, contentState: 'available', userMessage: safeHistoryText(row.userMessage), assistantMessage: row.assistantMessage && safeHistoryText(row.assistantMessage) }), telemetry, expiresAt: new Date(row.lastMessageAt.getTime() + retentionDays * 86_400_000).toISOString() }
  }
  return { ...adminAgentRequestDetail.parse({ ...base, contentState: 'unavailable', userMessage: null, assistantMessage: null }), telemetry, expiresAt: null }
}

const toolCursor = z.tuple([z.iso.datetime(), z.uuid(), z.number().int().min(1)])
export type ToolCallQuery = { limit: number; cursor?: string; tool?: string; status?: 'ok' | 'denied' | 'error'; role?: AdminAgentToolCall['role']; from?: string; to?: string }

/** SCRUM-76/77: mỗi dòng là một lần gọi tool (thứ tự `step` trong lượt), mới nhất trước; chỉ metadata đã lưu ở agent_request_steps. */
export async function listAgentToolCalls(db: Db, input: ToolCallQuery): Promise<{ items: AdminAgentToolCall[]; nextCursor: string | null }> {
  let cursor: z.output<typeof toolCursor> | null = null
  if (input.cursor) {
    try { cursor = toolCursor.parse(JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8'))) }
    catch { throw new HttpError(400, 'BAD_REQUEST', 'Vị trí trang nhật ký tool không hợp lệ.') }
  }
  const at = sql`(e.value->>'startedAt')::timestamptz`
  const filters = [
    input.tool ? sql`e.value->>'tool' = ${input.tool}` : undefined,
    input.status ? sql`e.value->>'status' = ${input.status}` : undefined,
    input.role ? sql`r.role = ${input.role}` : undefined,
    input.from ? sql`${at} >= ${input.from}::timestamptz` : undefined,
    input.to ? sql`${at} < ${input.to}::timestamptz` : undefined,
    cursor ? sql`(${at}, r.id, e.ordinality) < (${cursor[0]}::timestamptz, ${cursor[1]}::uuid, ${cursor[2]})` : undefined,
  ].filter(Boolean)
  const result = await db.execute(sql`
    select r.id as "requestId", e.ordinality::int as step, r.role, e.value->>'tool' as tool, ${at} as "startedAt",
      (e.value->>'durationMs')::float8 as "durationMs", e.value->>'status' as status, e.value->>'errorCode' as "errorCode", r.interaction_id as "interactionId"
    from agent_requests r join agent_request_steps s on s.request_id = r.id
    cross join lateral jsonb_array_elements(s.steps) with ordinality e
    ${filters.length ? sql`where ${sql.join(filters as ReturnType<typeof sql>[], sql` and `)}` : sql``}
    order by ${at} desc, r.id desc, e.ordinality desc limit ${input.limit + 1}`)
  const rows = (result as { rows: (Omit<AdminAgentToolCall, 'startedAt'> & { startedAt: Date | string })[] }).rows
  const items = rows.slice(0, input.limit).map((row) => ({ ...row, startedAt: new Date(row.startedAt).toISOString() }))
  const last = items.at(-1)
  return { items, nextCursor: last && rows.length > input.limit ? Buffer.from(JSON.stringify([last.startedAt, last.requestId, last.step])).toString('base64url') : null }
}
