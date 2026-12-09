import { sql } from 'drizzle-orm'
import { z } from 'zod'
import type { AdminAiActivityPage, AiActivityRow, AiGuardPhase, AiGuardRun, GuardMetadata } from '@gomnang/domain/ai-usage.ts'
import type { Db } from '../../infrastructure/database/client.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { agentContentCutoff, safeHistoryText } from '../chat/agent-history.repository.ts'
import { resolveAiUsageRange } from './admin.service.ts'
import type { adminAiActivityQuery } from './admin.schema.ts'

type Query = z.output<typeof adminAiActivityQuery>
const cursorSchema = z.tuple([z.iso.datetime(), z.iso.datetime(), z.string(), z.string()])
const phase = (state: AiGuardPhase['state']): AiGuardPhase => ({ state, label: null, durationMs: null })
export function summarizePhase(runs: AiGuardRun[] | null, key: 'classifier' | 'judge'): AiGuardPhase {
  if (!runs) return phase('unknown')
  const active = runs.map(run => run[key]).filter(value => value.state !== 'not_run')
  const latest = active.at(-1)
  return latest ? { ...latest, durationMs: active.some(value => value.durationMs === null)
    ? null : active.reduce((sum, value) => sum + (value.durationMs ?? 0), 0) } : phase('not_run')
}
function ragPhase(metrics: GuardMetadata | null, key: 'classifier' | 'judge', ms: number | null): AiGuardPhase {
  const value = metrics?.[key]
  return { state: value?.status ?? (ms === null ? 'unknown' : 'ok'),
    label: key === 'classifier' ? metrics?.classifier.label ?? null : metrics?.judge.decision ?? null,
    durationMs: ms ?? value?.durationMs ?? null }
}

export async function listAdminAiActivity(db: Db, input: Query, now = new Date()): Promise<AdminAiActivityPage> {
  const { period: preset, from, to, kind, role, status, limit, cursor } = input
  const filter = JSON.stringify([preset ?? null, from ?? null, to ?? null, kind ?? null, role ?? null, status ?? null])
  let anchor: z.output<typeof cursorSchema> | undefined
  if (cursor) {
    try {
      anchor = cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
      if (anchor[3] !== filter || new Date(anchor[0]) > now) throw new Error()
    } catch {
      throw new HttpError(400, 'BAD_REQUEST', 'Vị trí trang hoạt động không hợp lệ.')
    }
  }
  const asOf = anchor?.[0] ?? now.toISOString()
  const range = resolveAiUsageRange({ period: preset, from, to }, new Date(asOf))
  const lower = sql`${range.from}::timestamptz`, upper = sql`${range.to}::timestamptz`
  const current = sql`${asOf}::timestamptz`
  const cutoff = sql`${agentContentCutoff(now).toISOString()}::timestamptz`
  const waitingCutoff = sql`${agentContentCutoff(new Date(asOf)).toISOString()}::timestamptz`
  const hasChatMode = sql`exists (select 1 from agent_requests ar join agent_request_contents am on am.request_id=ar.id where ar.interaction_id=i.id and am.chat_mode is not null)`
  const isSupersededClarification = sql`exists (select 1 from agent_requests ar join agent_request_contents am on am.request_id=ar.id
    where am.conversation_id=i.conversation_id and am.chat_mode='chat' and ar.interaction_id is distinct from i.id
      and ar.started_at>=(select max(r2.started_at) from agent_requests r2 where r2.interaction_id=i.id))`
  const statusOf = sql`case
    when i.status in ('running','awaiting_input','awaiting_confirmation','failed') and (c.id is null or c.last_message_at <= ${waitingCutoff}) then 'expired'
    when i.status = 'awaiting_confirmation' and not exists (
      select 1 from agent_action_drafts d where d.interaction_id=i.id and d.status='pending' and d.expires_at>${current})
      then case when ${hasChatMode} then 'expired' else 'awaiting_input' end
    when i.status = 'awaiting_input' and ${hasChatMode} and ${isSupersededClarification} then 'expired'
    when i.status='completed' then coalesce(i.latest_terminal_kind,'completed') else i.status end`
  const stamp = (value: ReturnType<typeof sql>) => sql`to_char(${value} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
  return db.transaction(async tx => {
    type Row = Omit<AiActivityRow, 'latestRequest'> & {
      id: string; startedAt: string; durationMs: number | null; errorCode: string | null
      guardRuns: AiGuardRun[] | null; guardMetadata: GuardMetadata | null; classifierMs: number | null; judgeMs: number | null
    }
    const result = await tx.execute(sql`
      with activity as (
        select 'agent_interaction' as kind, 'agent_interaction:'||i.id as key, i.id::text as id, 'user' as role,
          i.updated_at as at, ${statusOf} as status
        from agent_interactions i left join agent_conversations c on c.id=i.conversation_id
        where i.updated_at>=${lower} and i.updated_at<${upper}
        union all
        select 'agent_request', 'agent_request:'||r.id, r.id::text, r.role, r.started_at,
          case r.result_kind when 'reply' then 'answered' when 'clarification' then 'awaiting_input'
            when 'action_draft' then 'awaiting_confirmation' when 'refused' then 'refused' when 'partial' then 'partial' else r.outcome end
        from agent_requests r where r.interaction_id is null and r.started_at>=${lower} and r.started_at<${upper}
        union all
        select 'rag', 'rag:'||r.request_id, r.request_id::text, null, r.started_at,
          case when r.status='clarification' then 'awaiting_input' else r.status end
        from chat_requests r where r.started_at>=${lower} and r.started_at<${upper}
        union all
        select 'assessment', 'assessment:'||q.id, q.id::text, 'verifier', q.created_at,
          case when q.outcome='ok' then 'completed' else 'failed' end
        from ai_requests q where q.feature='assessment' and q.created_at>=${lower} and q.created_at<${upper}
      ), page as (
        select * from activity where true
        ${kind ? sql`and (kind=${kind} or (${kind}='agent' and kind in ('agent_interaction','agent_request')))` : sql``}
        ${role ? sql`and coalesce(role,'unknown')=${role}` : sql``}
        ${status ? sql`and status=${status}` : sql``}
        ${anchor ? sql`and (at,key)<(${anchor[1]}::timestamptz,${anchor[2]})` : sql``}
        order by at desc,key desc limit ${limit + 1}
      )
      select p.kind,p.key as "rowKey",i.id::text as "interactionId",p.role,${stamp(sql`p.at`)} as "activityAt",p.status,
        case when ac.last_message_at>${cutoff} then first_message.user_message
             when m.expires_at>${now.toISOString()}::timestamptz then m.message
             when q.id is not null then coalesce(project.name,'Đánh giá hồ sơ') end as title,
        case when (i.id is not null and (ac.id is null or ac.last_message_at<=${cutoff}))
               or (ac.id is not null and ac.last_message_at<=${cutoff})
               or m.expires_at<=${now.toISOString()}::timestamptz then 'expired'
             when first_message.user_message is not null or m.message is not null or q.id is not null then 'available'
             when p.role in ('guest','admin') then 'not_stored' else 'unavailable' end as "contentState",
        coalesce(m.expires_at, ac.last_message_at + interval '2160 hours') as "expiresAt",
        case when i.id is null then 1 else counts.requests::int end as "requestCount",
        case when r.id is not null then coalesce(tools.count,0)::int end as "toolCount",
        coalesce(tools.names,'[]'::jsonb) as "toolNames",
        coalesce(r.id::text,p.id) as id, ${stamp(sql`coalesce(r.started_at,p.at)`)} as "startedAt",
        coalesce(r.duration_ms,cr.latency_ms,q.latency_ms) as "durationMs",
        coalesce(r.error_code,case when cr.status='failed' then cr.reason_code end,q.error_code) as "errorCode",
        r.guard_runs as "guardRuns", cr.guard_metadata as "guardMetadata",
        case when jsonb_typeof(cr.stage_timings_ms->'classifier')='number' then (cr.stage_timings_ms->>'classifier')::float8 end as "classifierMs",
        case when jsonb_typeof(cr.stage_timings_ms->'judge')='number' then (cr.stage_timings_ms->>'judge')::float8 end as "judgeMs"
      from page p
      left join agent_interactions i on p.kind='agent_interaction' and i.id=case when p.kind='agent_interaction' then p.id::uuid end
      left join lateral (
        select ar.* from agent_requests ar
        where ar.interaction_id=i.id or (p.kind='agent_request' and ar.id = case when p.kind='agent_request' then p.id::uuid end)
        order by ar.started_at desc, ar.id desc limit 1
      ) r on true
      left join agent_request_contents rc on rc.request_id=r.id
      left join agent_conversations ac on ac.id=coalesce(i.conversation_id,rc.conversation_id)
      left join lateral (
        select am.user_message from agent_request_contents am join agent_requests ar on ar.id=am.request_id
        where ac.last_message_at>${cutoff} and (ar.interaction_id=i.id or (i.id is null and ar.id=r.id))
          and am.conversation_id=ac.id
        order by ar.started_at, ar.id limit 1
      ) first_message on true
      left join lateral (
        select count(*) as requests from agent_requests ar where ar.interaction_id=i.id
      ) counts on i.id is not null
      left join lateral (
        select coalesce(sum(calls),0) as count,jsonb_agg(tool order by first_at,tool) as names from (
          select step.value->>'tool' as tool,count(*) as calls,min(step.value->>'startedAt') as first_at
          from agent_requests ar join agent_request_steps s on s.request_id=ar.id
          cross join lateral jsonb_array_elements(s.steps) step
          where ar.interaction_id=i.id or (i.id is null and ar.id=r.id)
          group by step.value->>'tool'
        ) by_tool
      ) tools on r.id is not null
      left join chat_requests cr on cr.request_id=case when p.kind='rag' then p.id::integer end
      left join chat_request_contents m on m.request_id=cr.request_id
      left join ai_requests q on q.id=case when p.kind='assessment' then p.id::uuid end
      left join projects project on project.id=q.project_id
      order by p.at desc,p.key desc
    `)
    const rows = (result as { rows: Row[] }).rows
    const items: AiActivityRow[] = rows.slice(0, limit).map(row => {
      const { id, startedAt, durationMs, errorCode, guardRuns, guardMetadata, classifierMs, judgeMs, ...fields } = row
      const stage = (key: 'classifier' | 'judge') => row.kind === 'assessment' ? phase('not_applicable')
        : row.kind === 'rag' ? ragPhase(guardMetadata, key, key === 'classifier' ? classifierMs : judgeMs)
        : summarizePhase(guardRuns, key)
      return { ...fields, title: row.title && safeHistoryText(row.title), expiresAt: row.expiresAt ? new Date(row.expiresAt).toISOString() : null,
        latestRequest: { id, startedAt, durationMs, errorCode, classifier: stage('classifier'), judge: stage('judge') } }
    })
    const last = items.at(-1)
    const nextCursor = last && rows.length > limit ? Buffer.from(JSON.stringify([asOf, last.activityAt, last.rowKey, filter])).toString('base64url') : null
    if (anchor) return { period: range, asOf, items, nextCursor, summary: null, technical: null }
    const totals = await tx.execute(sql`
      with states as (select i.*, ${statusOf} as display_status
        from agent_interactions i left join agent_conversations c on c.id=i.conversation_id)
      select count(*) filter (where started_at>=${lower} and started_at<${upper})::int as "newCount",
        count(*) filter (where display_status='awaiting_input')::int as "waitingInput",
        count(*) filter (where display_status='awaiting_confirmation')::int as "waitingConfirmation",
        count(*) filter (where latest_terminal_kind='answered' and latest_terminal_at>=${lower} and latest_terminal_at<${upper})::int as answered,
        count(*) filter (where latest_terminal_kind='committed' and latest_terminal_at>=${lower} and latest_terminal_at<${upper})::int as committed,
        count(*) filter (where latest_terminal_kind='failed' and latest_terminal_at>=${lower} and latest_terminal_at<${upper})::int as failed
      from states
    `)
    const tech = await tx.execute(sql`
      select count(duration_ms)::int as "sampleCount", percentile_cont(.5) within group (order by duration_ms) as "p50Ms",
        percentile_cont(.95) within group (order by duration_ms) as "p95Ms",0 as "measuredTokenRequests",null as "averageTokens"
      from agent_requests where started_at>=${lower} and started_at<${upper}
    `)
    return { period: range, asOf, items, nextCursor, summary: ((totals as { rows: AdminAiActivityPage['summary'][] }).rows[0]),
      technical: ((tech as { rows: AdminAiActivityPage['technical'][] }).rows[0]) }
  }, { isolationLevel: 'repeatable read' })
}

export async function getAssessmentActivity(db: Db, id: string) {
  const result = await db.execute(sql`select q.id, q.created_at as "createdAt", q.outcome, q.error_code as "errorCode",
    q.model, q.latency_ms as "latencyMs", q.input_tokens as "inputTokens", q.output_tokens as "outputTokens",
    p.name as "projectName" from ai_requests q left join projects p on p.id=q.project_id
    where q.id=${id}::uuid and q.feature='assessment'`)
  const row = (result as { rows: Record<string, unknown>[] }).rows[0]
  if (!row) throw new HttpError(404, 'ASSESSMENT_REQUEST_NOT_FOUND', 'Không tìm thấy lượt đánh giá hồ sơ.')
  return row
}
