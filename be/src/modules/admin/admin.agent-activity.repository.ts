import { and, eq, asc, sql } from 'drizzle-orm'
import type { ActivityRow, InteractionDetail } from '@gomnang/domain/agent.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import { agentInteractions, agentRequests, agentConversations } from '../../infrastructure/database/schema.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { cursorBoundary, paginate, historyEvents, agentContentCutoff, retentionDays, type PageInput } from '../chat/agent-history.repository.ts'
import { getAgentRequestDetail } from './admin.agent-requests.repository.ts'

export async function listActivity(db: Db, page: PageInput & { from?: string; to?: string }) {
  const cursor = cursorBoundary(page.cursor)
  const hasChatMode = sql`exists (select 1 from agent_requests ar join agent_request_contents am on am.request_id=ar.id where ar.interaction_id=i.id and am.chat_mode is not null)`
  const hasPendingDraft = sql`exists (select 1 from agent_action_drafts d where d.interaction_id=i.id and d.status='pending' and d.expires_at>now())`
  const isSupersededClarification = sql`exists (select 1 from agent_requests ar join agent_request_contents am on am.request_id=ar.id
    where am.conversation_id=i.conversation_id and am.chat_mode='chat' and ar.interaction_id is distinct from i.id
      and ar.started_at>=(select max(r2.started_at) from agent_requests r2 where r2.interaction_id=i.id))`
  const result = await db.execute(sql`
    with activity as (
      select i.id,'interaction' kind,'user' role,i.started_at,i.updated_at,case
        when i.status='awaiting_confirmation' and not (${hasPendingDraft}) then case when ${hasChatMode} then 'expired' else 'awaiting_input' end
        when i.status='awaiting_input' and ${hasChatMode} and ${isSupersededClarification} then 'expired'
        else i.status end as status,
        count(r.id)::int as "requestCount",coalesce(sum(r.tool_count),0)::int as "toolCount"
      from agent_interactions i left join agent_requests r on r.interaction_id=i.id group by i.id
      union all
      select id,'request',role,started_at,started_at,outcome,1,tool_count from agent_requests where interaction_id is null
    ) select id,kind,role,status,"requestCount","toolCount",
      to_char(started_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "startedAt",
      to_char(updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "updatedAt"
      from activity where true
      ${page.from ? sql`and updated_at>=${page.from}::timestamptz` : sql``}
      ${page.to ? sql`and updated_at<${page.to}::timestamptz` : sql``}
      ${cursor ? sql`and (updated_at,id::text)<(${cursor[0]}::timestamptz,${cursor[1]})` : sql``}
      order by updated_at desc,id desc limit ${page.limit + 1}`)
  return paginate((result as { rows: ActivityRow[] }).rows, page.limit, r => [r.updatedAt, r.id])
}
export async function interactionDetail(db: Db, id: string, now = new Date()): Promise<InteractionDetail> {
  return db.transaction(async tx => {
    const [row] = await tx.select({ status: agentInteractions.status, session: agentConversations.id, lastMessageAt: agentConversations.lastMessageAt }).from(agentInteractions)
      .leftJoin(agentConversations, and(eq(agentInteractions.conversationId, agentConversations.id), sql`${agentConversations.lastMessageAt}>${agentContentCutoff(now).toISOString()}::timestamptz`))
      .where(eq(agentInteractions.id, id))
    if (!row) throw new HttpError(404, 'AGENT_INTERACTION_NOT_FOUND', 'Không tìm thấy yêu cầu.')
    const runs = await tx.select({ id: agentRequests.id }).from(agentRequests).where(eq(agentRequests.interactionId, id)).orderBy(asc(agentRequests.startedAt), asc(agentRequests.id))
    const events = row.session ? await historyEvents(tx, sql`r.interaction_id=${id}`, now, undefined, sql`e.interaction_id=${id}`) : []
    const requests = await Promise.all(runs.map(run => getAgentRequestDetail(tx, run.id, now)))
    const timeline = events.reverse().map(event => ({ ...event, requestId: event.role === 'system' ? null : event.id.split(':')[0] }))
    return { interactionId: id, status: row.status, contentState: row.session ? 'available' : 'unavailable', expiresAt: row.lastMessageAt ? new Date(row.lastMessageAt.getTime() + retentionDays * 86_400_000).toISOString() : null, events: timeline, requests: row.session ? requests : requests.map(run => ({ ...run, contentState: 'unavailable' as const, userMessage: null, assistantMessage: null })) }
  }, { isolationLevel: 'repeatable read' })
}
