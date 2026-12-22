import { PUBLIC_PROJECT_STATUSES } from '@gomnang/domain/types.ts'
import { sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import type { AgentActionDraft, AgentActiveClarification, AgentPage, HistoryEvent, PendingInteraction } from '@gomnang/domain/agent.ts'
import type { ChatTurn } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { inspectChatText } from './chat.guard.ts'
import { inputPrecheck } from './chat.input-guard.ts'
import { selectHistory } from './chat.rag.ts'
import { agentActionDraft } from './agent.schema.ts'

export const retentionDays = 90
export function agentContentCutoff(now: Date) { return new Date(+now - retentionDays * 86400000) }
export function safeHistoryText(text: string) {
  return inspectChatText(text) === 'SECRET_INPUT' ||
    inputPrecheck({ message: text, history: [] }).issue
    ? '[Nội dung chứa thông tin xác thực đã được ẩn]'
    : text
}
export type PageInput = { limit: number; cursor?: string }
export function cursorBoundary(cursor?: string) {
  if (!cursor) return null
  try {
    const bytes = Buffer.from(cursor, 'base64url')
    if (bytes.toString('base64url') !== cursor) throw new Error()
    return z.tuple([z.iso.datetime({ offset: true }), z.string().min(1).max(150)]).parse(JSON.parse(bytes.toString()))
  } catch { throw new HttpError(400, 'BAD_REQUEST', 'Vị trí trang không hợp lệ.') }
}
export function paginate<T>(rows: T[], limit: number, key: (row: T) => [string, string]): AgentPage<T> {
  const items = rows.slice(0, limit)
  return { items, nextCursor: rows.length > limit ? Buffer.from(JSON.stringify(key(items[items.length - 1]))).toString('base64url') : null }
}
export const pageQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), cursor: z.string().max(512).optional() })
export async function historyEvents(db: Exec, scope: SQL, now: Date, page?: PageInput, actionScope = scope) {
  const cursor = cursorBoundary(page?.cursor)
  const result = await db.execute(sql`
    with eligible as (
      select c.id from agent_conversations c where c.last_message_at > ${agentContentCutoff(now).toISOString()}::timestamptz
    ), events as (
      select r.id::text || v.suffix id, v.at, v.role, v.kind, v.body, r.interaction_id,c.last_message_at, case when v.role='assistant' and r.interaction_id is null and m.result ? 'interactionChoices' then jsonb_build_object('requestId',r.id,'message',m.user_message,'choices',coalesce((
          select jsonb_agg(option.value) from jsonb_array_elements(m.result->'interactionChoices') option
          join agent_interactions target on target.id::text=option.value->>'id'
          join eligible target_session on target_session.id=target.conversation_id
          where target.status in ('awaiting_input','awaiting_confirmation','failed')
        ),'[]'::jsonb)) end as resolution, case when v.role='assistant' then m.result->'sources' end as sources
      from agent_request_contents m join agent_requests r on r.id=m.request_id
      join eligible on eligible.id=m.conversation_id join agent_conversations c on c.id=eligible.id
      cross join lateral (values
        (':0',r.started_at,'user','message',m.user_message),
        (':1',coalesce(m.replied_at,r.started_at),'assistant',
         case when m.result->>'kind'='action_draft' then 'draft' else 'message' end,m.assistant_message)
      ) v(suffix,at,role,kind,body)
      where r.role='user' and v.body is not null and ${scope}
      union all
      select e.id::text,e.occurred_at,'system','action',e.text,e.interaction_id,c.last_message_at,null::jsonb,null::jsonb
      from agent_history_events e join eligible on eligible.id=e.conversation_id
      join agent_conversations c on c.id=eligible.id
      join agent_interactions r on r.id=e.interaction_id
      where ${actionScope}
    ) select id,to_char(at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "occurredAt",
        to_char((last_message_at + (${retentionDays}::int * interval '1 day')) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "expiresAt",
        role,kind,resolution,body as text,interaction_id as "interactionId",
        (
          select jsonb_agg(jsonb_build_object('id',source->>'id','url',source->>'url',
            'title',source->>'title','citation',source->>'citation') order by position)
          from jsonb_array_elements(case when jsonb_typeof(sources)='array' then sources else '[]'::jsonb end)
            with ordinality entries(source,position)
          where source->>'citation' ~ '^[[][0-9]+[]]$'
            and length(source->>'title') > 0 and length(source->>'id') > 0
            and (source->>'url' ~ '^/help#[a-zA-Z0-9_-]+$' or exists (
              select 1 from projects p
              where p.id::text = substring(source->>'url' from '^/projects/([0-9a-f-]{36})$')
                and p.status::text in (${sql.join(PUBLIC_PROJECT_STATUSES.map(status => sql`${status}`), sql`, `)})
                and p.hidden_at is null and p.deleted_at is null
            ))
        ) as sources from events
      ${cursor ? sql`where (at,id)<(${cursor[0]}::timestamptz,${cursor[1]})` : sql``}
      order by at desc,id desc ${page ? sql`limit ${page.limit + 1}` : sql``}`)
  return (result as { rows: (Omit<HistoryEvent, 'sources'> & { sources: HistoryEvent['sources'] | null })[] }).rows
    .map(({ sources, ...row }) => {
      const text = safeHistoryText(row.text)
      return { ...row, text, ...(text === row.text && sources?.length ? { sources } : {}) }
    })
}
export async function listUserHistory(db: Exec, actorId: string, page: PageInput, now = new Date()) {
  const rows = await historyEvents(db, sql`c.actor_id=${actorId}::uuid`, now, page)
  const result = paginate(rows, page.limit, row => [row.occurredAt, row.id])
  result.items.reverse()
  return result
}
export async function pendingInteractions(db: Exec, actorId: string, page: PageInput, now = new Date()) {
  // Endpoint tương thích: chỉ còn việc có nháp còn hạn. Việc chỉ chờ nhập và lượt lỗi đọc qua lịch sử.
  const cursor = cursorBoundary(page.cursor)
  const result = await db.execute(sql`
    select i.id as "interactionId", i.version, 'awaiting_confirmation' as status,
      coalesce(m.assistant_message,m.user_message,'Tiếp tục yêu cầu') as prompt, d.payload as draft,
      to_char(i.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
    from agent_interactions i join agent_conversations c on c.id=i.conversation_id
    join lateral (select payload from agent_action_drafts where interaction_id=i.id and status='pending'
      and actor_id=c.actor_id and expires_at>${now.toISOString()}::timestamptz order by created_at desc limit 1) d on true
    left join lateral (select m.* from agent_requests r join agent_request_contents m on m.request_id=r.id
      join agent_conversations source on source.id=m.conversation_id
      where r.interaction_id=i.id and source.actor_id=c.actor_id and source.last_message_at>${agentContentCutoff(now).toISOString()}::timestamptz order by r.started_at desc,r.id desc limit 1) m on true
    where c.actor_id=${actorId} and c.last_message_at>${agentContentCutoff(now).toISOString()}::timestamptz
      ${cursor ? sql`and (i.updated_at,i.id::text)<(${cursor[0]}::timestamptz,${cursor[1]})` : sql``}
    order by i.updated_at desc,i.id desc limit ${page.limit + 1}`)
  const rows = (result as { rows: (PendingInteraction & { at: string })[] }).rows
  const resultPage = paginate(rows, page.limit, row => [row.at, row.interactionId])
  return { ...resultPage, items: resultPage.items.map(({ at, draft, ...item }) => ({ ...item, prompt: safeHistoryText(item.prompt), ...(draft ? { draft } : {}) })) }
}

/** Nháp còn hạn của tài khoản, đọc trực tiếp từ bảng draft nên gồm cả nháp legacy thiếu interactionId. */
export async function pendingDrafts(db: Exec, actorId: string, page: PageInput, now = new Date()): Promise<AgentPage<AgentActionDraft>> {
  const cursor = cursorBoundary(page.cursor)
  const result = await db.execute(sql`
    select d.id::text as id, d.payload,
      to_char(d.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
    from agent_action_drafts d
    where d.actor_id=${actorId}::uuid and d.status='pending' and d.payload is not null
      and d.expires_at>${now.toISOString()}::timestamptz
      ${cursor ? sql`and (d.created_at,d.id::text)<(${cursor[0]}::timestamptz,${cursor[1]})` : sql``}
    order by d.created_at desc,d.id::text desc limit ${page.limit + 1}`)
  const rows = (result as { rows: { id: string; payload: unknown; at: string }[] }).rows
  const resultPage = paginate(rows, page.limit, row => [row.at, row.id])
  return { nextCursor: resultPage.nextCursor, items: resultPage.items.flatMap(row => {
    const parsed = agentActionDraft.safeParse(row.payload)
    return parsed.success && parsed.data.id === row.id ? [parsed.data] : []
  }) }
}

export const SESSION_CONTEXT_PAIRS = 3
export type SessionRow = {
  requestId: string; interactionId: string | null; question: string; answer: string | null
  kind: string | null; choices: unknown; contextMode: 'standalone' | 'follow_up' | null
}
/** Các lượt chat thường mới nhất của đúng phiên và đúng chủ, xếp mới trước. Lượt sửa nháp và legacy (chat_mode NULL) bị loại. */
export async function sessionRows(db: Exec, actorId: string, conversationId: string, now: Date, limit = 12): Promise<SessionRow[]> {
  const result = await db.execute(sql`
    select r.id::text as "requestId", r.interaction_id::text as "interactionId", m.user_message as question,
      m.assistant_message as answer, m.result->>'kind' as kind, m.result->'choices' as choices, m.context_mode as "contextMode"
    from agent_request_contents m join agent_requests r on r.id=m.request_id
    join agent_conversations c on c.id=m.conversation_id
    where m.conversation_id=${conversationId}::uuid and c.actor_id=${actorId}::uuid and m.chat_mode='chat'
      and c.last_message_at>${agentContentCutoff(now).toISOString()}::timestamptz
    order by r.started_at desc,r.id desc limit ${limit}`)
  return (result as { rows: SessionRow[] }).rows
}

const choiceList = z.array(z.object({ id: z.uuid(), label: z.string().min(1) }))
/**
 * Câu hỏi còn hiệu lực: request chat thường mới nhất của phiên đã trả đáp `clarification`.
 * Bất kỳ request chat thường nào được nhận sau đó (kể cả đang chạy hoặc lỗi) đóng câu hỏi.
 */
export function activeClarificationOf(rows: SessionRow[]): (AgentActiveClarification & { interactionId: string | null }) | null {
  const latest = rows[0]
  if (!latest || latest.answer === null || latest.contextMode === null || latest.kind !== 'clarification') return null
  const choices = choiceList.safeParse(latest.choices ?? [])
  return { requestId: latest.requestId, interactionId: latest.interactionId, choices: choices.success ? choices.data.map(({ id, label }) => ({ id, label })) : [] }
}
/**
 * Tối đa 3 cặp hỏi–đáp gần nhất gửi Agent. Bỏ lượt chưa có đáp và lượt bị từ chối.
 * Dừng tại đầu mạch hiện tại. Lượt bị từ chối hoặc lỗi làm mất hiệu lực câu hỏi cũ.
 */
export function sessionHistory(rows: SessionRow[]): ChatTurn[] {
  const picked: SessionRow[] = []
  let clarificationOpen = true
  for (const row of rows) {
    if (row.answer === null || row.kind === 'refused') {
      clarificationOpen = false
      continue
    }
    if (row.contextMode === null) break
    if (row.kind !== 'clarification' || clarificationOpen) picked.push(row)
    if (row.contextMode === 'standalone' || picked.length === SESSION_CONTEXT_PAIRS)
      break
  }
  return selectHistory(
    picked.reverse().flatMap((row) => [
      { role: 'user' as const, content: safeHistoryText(row.question) },
      { role: 'assistant' as const, content: safeHistoryText(row.answer!) },
    ])
  )
}
/** Kiểm phiên thuộc chủ và còn hạn trước khi trả snapshot cho GET history. */
export async function conversationSnapshot(db: Exec, actorId: string, conversationId: string, now = new Date()) {
  const owned = await db.execute(sql`select to_char((last_message_at + (${retentionDays}::int * interval '24 hours')) at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "conversationExpiresAt"
    from agent_conversations where id=${conversationId}::uuid and actor_id=${actorId}::uuid
    and last_message_at>${agentContentCutoff(now).toISOString()}::timestamptz`)
  const [session] = (owned as { rows: { conversationExpiresAt: string }[] }).rows
  if (!session) throw new HttpError(404, 'AGENT_CONVERSATION_NOT_FOUND', 'Hội thoại không khả dụng. Hãy bắt đầu một lượt mới.')
  const active = activeClarificationOf(await sessionRows(db, actorId, conversationId, now, 1))
  return { ...session, activeClarification: active ? { requestId: active.requestId, choices: active.choices } : null }
}
