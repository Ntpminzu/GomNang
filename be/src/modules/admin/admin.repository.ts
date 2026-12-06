import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import type { Db, Exec } from '../../infrastructure/database/client.ts'
import { aiRequests as q, chatRequestContents, chatRequests as r, projects, users } from '../../infrastructure/database/schema.ts'
import type { AgentUsage, AiUsage, AiUsagePeriod, AssessmentUsage, GuardUsage } from '@gomnang/domain/ai-usage.ts'
import { availableChatContent, getChatStageLatency } from './admin.chat-requests.repository.ts'
export async function listVerifiers(exec: Exec) {
  const rows = await exec.select({ id: users.id, name: users.displayName, email: users.email, createdAt: users.createdAt })
    .from(users).where(eq(users.role, 'verifier')).orderBy(desc(users.createdAt))
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
}

export async function getAiUsage(db: Db, period: AiUsagePeriod, includeChatMessages = false): Promise<AiUsage> {
  // One database snapshot keeps totals, reasons and recent consistent while chat logs arrive.
  return db.transaction(async (tx) => {
    const where = and(gte(r.startedAt, new Date(period.from)), lt(r.startedAt, new Date(period.to)))
    const [row] = await tx.select({
      requests: sql<number>`count(*)::int`,
      answered: sql<number>`(count(*) filter (where ${r.status} = 'answered'))::int`,
      refused: sql<number>`(count(*) filter (where ${r.status} = 'refused'))::int`,
      clarification: sql<number>`(count(*) filter (where ${r.status} = 'clarification'))::int`,
      failed: sql<number>`(count(*) filter (where ${r.status} = 'failed'))::int`,
      modelOrigin: sql<number>`(count(*) filter (where ${r.origin} = 'model'))::int`,
      ruleOrigin: sql<number>`(count(*) filter (where ${r.origin} = 'rule'))::int`,
      unknownOrigin: sql<number>`(count(*) filter (where ${r.origin} is null))::int`,
      llmCalls: sql<number | null>`sum(${r.modelCalls})::float8`,
      embeddingCalls: sql<number | null>`sum(${r.embeddingCalls})::float8`,
      avgMs: sql<number | null>`avg(${r.latencyMs})::float8`,
      total: sql<number | null>`sum(${r.totalTokens})::float8`,
      totalDenominator: sql<number>`count(${r.totalTokens})::int`,
      avgTotalPerMeasuredRequest: sql<number | null>`avg(${r.totalTokens})::float8`,
      embedding: sql<number | null>`sum(${r.embeddingTokens})::float8`,
      embeddingDenominator: sql<number>`count(${r.embeddingTokens})::int`,
      avgEmbeddingPerMeasuredRequest: sql<number | null>`avg(${r.embeddingTokens})::float8`,
    }).from(r).where(where)
    const byReason = await tx.select({ status: r.status, reasonCode: r.reasonCode, httpStatus: r.httpStatus,
      count: sql<number>`count(*)::int` }).from(r).where(where)
      .groupBy(r.status, r.reasonCode, r.httpStatus).orderBy(r.status, r.reasonCode, r.httpStatus)
    const recent = await tx.select({ requestId: r.requestId, startedAt: r.startedAt, status: r.status,
      correlationId: r.correlationId, guardVersion: r.guardVersion, guardMetadata: r.guardMetadata,
      reasonCode: r.reasonCode, httpStatus: r.httpStatus, origin: r.origin, requestedModel: r.requestedModel,
      actualModel: r.actualModel, embeddingModel: r.embeddingModel, promptVersion: r.promptVersion,
      queryPromptVersion: r.queryPromptVersion, modelCalls: r.modelCalls, embeddingCalls: r.embeddingCalls,
      inputTokens: r.inputTokens, outputTokens: r.outputTokens, thinkingTokens: r.thinkingTokens,
      totalTokens: r.totalTokens, embeddingTokens: r.embeddingTokens, latencyMs: r.latencyMs,
      ...(includeChatMessages ? { message: chatRequestContents.message } : {}),
    }).from(r).leftJoin(chatRequestContents, includeChatMessages ? availableChatContent : sql`false`)
      .where(where).orderBy(desc(r.startedAt), desc(r.requestId)).limit(50)
    const assessment = await assessmentUsage(tx, period)
    const agent = await agentUsage(tx, period)
    const guard = await guardUsage(tx, period)
    const chatStageLatency = await getChatStageLatency(tx, where)
    return {
      period,
      totals: { requests: row.requests, answered: row.answered, refused: row.refused, clarification: row.clarification, failed: row.failed,
        modelOrigin: row.modelOrigin, ruleOrigin: row.ruleOrigin, unknownOrigin: row.unknownOrigin,
        llmCalls: row.llmCalls ?? 0, embeddingCalls: row.embeddingCalls ?? 0 },
      latency: { avgMs: row.avgMs, denominator: row.requests },
      tokens: { total: row.requests === 0 ? 0 : row.total, totalDenominator: row.totalDenominator,
        avgTotalPerMeasuredRequest: row.avgTotalPerMeasuredRequest,
        embedding: row.requests === 0 ? 0 : row.embedding, embeddingDenominator: row.embeddingDenominator,
        avgEmbeddingPerMeasuredRequest: row.avgEmbeddingPerMeasuredRequest },
      cost: { kind: 'local-no-api-bill' }, tools: { tracked: false }, byReason,
      recent: recent.map((item) => ({ ...item, startedAt: item.startedAt.toISOString() })),
      assessment, agent,
      guard,
      chatStageLatency,
    }
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}

async function guardUsage(tx: Exec, period: AiUsagePeriod): Promise<GuardUsage> {
  const where = and(gte(r.startedAt, new Date(period.from)), lt(r.startedAt, new Date(period.to)))
  const tracked = sql`${r.guardVersion} is not null and ${r.guardMetadata} is not null`
  // JSON paths below are internal constants, never user-provided SQL identifiers.
  const field = (path: string) => sql`${r.guardMetadata} #>> ${sql.raw("'{"+path+"}'")}`
  const count = (predicate: ReturnType<typeof sql>) => sql<number>`(count(*) filter (where ${tracked} and ${predicate}))::int`
  const [row] = await tx.select({
    trackedRequests: count(sql`true`),
    legacyRequests: sql<number>`(count(*) filter (where not (${tracked})))::int`,
    classifierCalls: sql<number>`coalesce(sum((${field('classifier,calls')})::int) filter (where ${tracked}),0)::int`,
    judgeCalls: sql<number>`coalesce(sum((${field('judge,calls')})::int) filter (where ${tracked}),0)::int`,
    disagreements: count(sql`${field('disagreement')} = 'true'`),
    allow: count(sql`${field('judge,decision')} = 'ALLOW'`),
    block: count(sql`${field('judge,decision')} = 'BLOCK'`),
    clarify: count(sql`${field('judge,decision')} = 'CLARIFY'`),
    precheckFailed: count(sql`${field('precheck,status')} = 'failed'`),
    classifierFailed: count(sql`${field('classifier,status')} = 'failed'`),
    judgeFailed: count(sql`${field('judge,status')} = 'failed'`),
  }).from(r).where(where)
  async function latency(path: string, stage?: string) {
    const measured = and(where, tracked, sql`${field(path)} is not null`, stage ? sql`${field(stage + ',status')} in ('ok','failed')` : undefined)
    const value = sql`(${field(path)})::float8`
    const [result] = await tx.select({
      meanMs: sql<number | null>`avg(${value})::float8`,
      p50Ms: sql<number | null>`percentile_cont(0.5) within group (order by ${value})::float8`,
      p95Ms: sql<number | null>`percentile_cont(0.95) within group (order by ${value})::float8`,
      denominator: sql<number>`count(*)::int`,
    }).from(r).where(measured)
    return result
  }
  // A measured token triple has one denominator; partially unknown calls are excluded.
  const tokenWhere = and(where, tracked, sql`${field('judge,inputTokens')} is not null and ${field('judge,outputTokens')} is not null and ${field('judge,totalTokens')} is not null`)
  const [judgeTokens] = await tx.select({
    input: sql<number | null>`sum((${field('judge,inputTokens')})::float8)::float8`,
    output: sql<number | null>`sum((${field('judge,outputTokens')})::float8)::float8`,
    total: sql<number | null>`sum((${field('judge,totalTokens')})::float8)::float8`,
    denominator: sql<number>`count(*)::int`,
  }).from(r).where(tokenWhere)
  return {
    trackedRequests: row.trackedRequests, legacyRequests: row.legacyRequests, classifierCalls: row.classifierCalls, judgeCalls: row.judgeCalls, disagreements: row.disagreements,
    decisions: { allow: row.allow, block: row.block, clarify: row.clarify },
    stageFailures: { precheck: row.precheckFailed, classifier: row.classifierFailed, judge: row.judgeFailed },
    latency: { queue: await latency('queueMs'), total: await latency('durationMs'), precheck: await latency('precheck,durationMs', 'precheck'), classifier: await latency('classifier,durationMs', 'classifier'), judge: await latency('judge,durationMs', 'judge') },
    judgeTokens,
  }
}

/** Người gác cổng (US-8): mỗi lần đánh giá là một dòng ai_requests; lần chạy eval tách riêng, không tính vào sử dụng thật. */
async function assessmentUsage(tx: Exec, period: AiUsagePeriod): Promise<AssessmentUsage> {
  const inPeriod = and(gte(q.createdAt, new Date(period.from)), lt(q.createdAt, new Date(period.to)))
  const where = and(inPeriod, eq(q.feature, 'assessment'))
  const [row] = await tx.select({
    requests: sql<number>`count(*)::int`,
    ok: sql<number>`(count(*) filter (where ${q.outcome} = 'ok'))::int`,
    invalidOutput: sql<number>`(count(*) filter (where ${q.outcome} = 'invalid_output'))::int`,
    failed: sql<number>`(count(*) filter (where ${q.outcome} = 'error'))::int`,
    modelCalls: sql<number>`coalesce(sum(${q.attempts}), 0)::int`,
    avgMs: sql<number | null>`avg(${q.latencyMs})::float8`,
    p95Ms: sql<number | null>`percentile_cont(0.95) within group (order by ${q.latencyMs})::float8`,
    input: sql<number>`coalesce(sum(${q.inputTokens}), 0)::int`,
    output: sql<number>`coalesce(sum(${q.outputTokens}), 0)::int`,
    avgPerRequest: sql<number | null>`avg(${q.inputTokens} + ${q.outputTokens})::float8`,
  }).from(q).where(where)
  const [evals] = await tx.select({ n: sql<number>`count(*)::int` }).from(q).where(and(inPeriod, eq(q.feature, 'assessment_eval')))
  const byVersion = await tx.select({ model: q.model, promptVersion: q.promptVersion, requests: sql<number>`count(*)::int`,
    avgMs: sql<number | null>`avg(${q.latencyMs})::float8` }).from(q).where(where)
    .groupBy(q.model, q.promptVersion).orderBy(q.model, q.promptVersion)
  const byOutcome = await tx.select({ outcome: q.outcome, errorCode: q.errorCode, count: sql<number>`count(*)::int` })
    .from(q).where(where).groupBy(q.outcome, q.errorCode).orderBy(q.outcome, q.errorCode)
  const recent = await tx.select({ id: q.id, createdAt: q.createdAt, outcome: q.outcome, errorCode: q.errorCode, model: q.model,
    promptVersion: q.promptVersion, attempts: q.attempts, inputTokens: q.inputTokens, outputTokens: q.outputTokens,
    latencyMs: q.latencyMs, projectId: q.projectId, projectName: projects.name })
    .from(q).leftJoin(projects, eq(q.projectId, projects.id)).where(where).orderBy(desc(q.createdAt)).limit(50)
  return {
    totals: { requests: row.requests, ok: row.ok, invalidOutput: row.invalidOutput, failed: row.failed, modelCalls: row.modelCalls, evalRuns: evals.n },
    latency: { avgMs: row.avgMs, p95Ms: row.p95Ms },
    tokens: { input: row.input, output: row.output, avgPerRequest: row.avgPerRequest },
    byVersion, byOutcome,
    recent: recent.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })),
  }
}

/** SCRUM-74: đếm lượt Agent theo kết quả và lần gọi tool theo trạng thái từ agent_request_steps. */
async function agentUsage(tx: Exec, period: AiUsagePeriod): Promise<AgentUsage> {
  const result = await tx.execute(sql`
    select count(*)::int as requests,
      (count(*) filter (where r.outcome = 'completed'))::int as completed,
      (count(*) filter (where r.outcome = 'failed'))::int as failed,
      (count(*) filter (where r.outcome = 'cancelled'))::int as cancelled,
      (count(*) filter (where r.outcome = 'running'))::int as running,
      coalesce(sum(t.calls), 0)::int as "toolCalls", coalesce(sum(t.ok), 0)::int as "toolOk",
      coalesce(sum(t.denied), 0)::int as "toolDenied", coalesce(sum(t.error), 0)::int as "toolError"
    from agent_requests r
    left join lateral (
      select count(*) as calls, count(*) filter (where e->>'status' = 'ok') as ok,
        count(*) filter (where e->>'status' = 'denied') as denied, count(*) filter (where e->>'status' = 'error') as error
      from agent_request_steps s, jsonb_array_elements(s.steps) e where s.request_id = r.id
    ) t on true
    where r.started_at >= ${new Date(period.from).toISOString()}::timestamptz and r.started_at < ${new Date(period.to).toISOString()}::timestamptz`)
  return (result as { rows: AgentUsage[] }).rows[0]
}
