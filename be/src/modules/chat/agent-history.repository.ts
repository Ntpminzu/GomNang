import { PUBLIC_PROJECT_STATUSES } from '@gomnang/domain/types.ts'
import { sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import type { AgentPage, HistoryEvent, PendingInteraction } from '@gomnang/domain/agent.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import type { Exec } from '../../infrastructure/database/client.ts'
import { inspectChatText } from './chat.guard.ts'
import { inputPrecheck } from './chat.input-guard.ts'

export const retentionDays = 90
export function agentContentCutoff(now: Date) { return new Date(+now - retentionDays * 86400000) }
export function safeHistoryText(text: string) {
  return inspectChatText(text) === 'SECRET_INPUT' || inputPrecheck({ message: text, history: [] }).issue
    ? '[Nội dung chứa thông tin xác thực đã được ẩn]' : text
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
  const cursor = cursorBoundary(page.cursor)
  const result = await db.execute(sql`
    select i.id as "interactionId", i.version,
      case when i.status='awaiting_confirmation' and d.payload is null then 'awaiting_input' else i.status end as status,
      coalesce(m.assistant_message,m.user_message,'Tiếp tục yêu cầu') as prompt,
      m.result->'choices' as choices,d.payload as draft,
      to_char(i.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
    from agent_interactions i join agent_conversations c on c.id=i.conversation_id
    left join lateral (select m.* from agent_requests r join agent_request_contents m on m.request_id=r.id
      join agent_conversations source on source.id=m.conversation_id
      where r.interaction_id=i.id and source.actor_id=c.actor_id and source.last_message_at>${agentContentCutoff(now).toISOString()}::timestamptz order by r.started_at desc,r.id desc limit 1) m on true
    left join lateral (select payload from agent_action_drafts where interaction_id=i.id and status='pending'
      and actor_id=c.actor_id and expires_at>${now.toISOString()}::timestamptz order by created_at desc limit 1) d on true
    where c.actor_id=${actorId} and c.last_message_at>${agentContentCutoff(now).toISOString()}::timestamptz
      and i.status in ('awaiting_confirmation','awaiting_input','failed')
      ${cursor ? sql`and (i.updated_at,i.id::text)<(${cursor[0]}::timestamptz,${cursor[1]})` : sql``}
    order by i.updated_at desc,i.id desc limit ${page.limit + 1}`)
  const rows = (result as { rows: (PendingInteraction & { at: string })[] }).rows
  const resultPage = paginate(rows, page.limit, row => [row.at, row.interactionId])
  return { ...resultPage, items: resultPage.items.map(({ at, draft, choices, ...item }) => ({ ...item, prompt: safeHistoryText(item.prompt), ...(draft ? { draft } : {}), ...(choices ? { choices } : {}) })) }
}
