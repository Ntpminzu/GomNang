import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { eq } from 'drizzle-orm'
import { openEvaluationDatabase } from './guard-eval-db.ts'
import { agentRequests } from '../src/infrastructure/database/schema.ts'
import { pollCorrelatedRun } from './guard-eval-lib.ts'

/**
 * Chạy bộ eval US-7 (Agent, bộ ca RAG cũ) qua HTTP thật, lấy latency từ dòng agent_requests mà backend ghi cho mỗi lượt.
 *   node scripts/eval-chat.ts [--api http://localhost:4000]
 * Cần DATABASE_URL cùng backend (trong Docker: docker compose exec backend node scripts/eval-chat.ts).
 * Mỗi lượt dùng UUID do server cấp; DB lookup có timeout, không đọc dòng mới nhất.
 */
type Case = { id: string; group: string; message: string; historyFrom?: string; expect: { status: string; reasonCode?: string; mustInclude?: string[]; sourceUrl?: string } }
type Reply = { reply: string; sources: { id: string; url: string }[]; status: string; reasonCode?: string }

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback }
const api = arg('api', 'http://localhost:4000')
const suite = JSON.parse(readFileSync(new URL('../evals/chat/cases.json', import.meta.url), 'utf8')) as { cases: Case[] }
if (!process.env.DATABASE_URL) throw new Error('EVAL_REQUIRES_EXPLICIT_DATABASE_URL')
const opened = openEvaluationDatabase(process.env.DATABASE_URL)
const answers = new Map<string, { message: string; reply: string }>()
const rows: { pass: boolean; modelCalls: number | null; inputTokens: number | null; outputTokens: number | null; embeddingTokens: number | null; latencyMs: number | null }[] = []

function judge(expect: Case['expect'], got: Reply): string[] {
  const fails: string[] = []
  if (got.status !== expect.status) fails.push(`status ${got.status} ≠ ${expect.status}`)
  if (expect.reasonCode && got.reasonCode !== expect.reasonCode) fails.push(`reason ${got.reasonCode} ≠ ${expect.reasonCode}`)
  for (const word of expect.mustInclude ?? []) if (!got.reply.toLowerCase().includes(word.toLowerCase())) fails.push(`thiếu "${word}"`)
  if (expect.status === 'answered' && got.sources.length === 0) fails.push('answered nhưng không có nguồn')
  if (expect.sourceUrl && !got.sources.some(source => source.url === expect.sourceUrl)) {
    fails.push(`thiếu nguồn "${expect.sourceUrl}"`)
  }
  if (expect.status === 'refused' && got.sources.length > 0) fails.push('refused nhưng vẫn trả nguồn')
  return fails
}

for (const c of suite.cases) {
  const prev = c.historyFrom ? answers.get(c.historyFrom) : undefined
  if (c.historyFrom && !prev) {
    const skipped = {
      id: c.id, group: c.group, pass: false, fails: ['INCONCLUSIVE_MISSING_PREDECESSOR'],
      modelCalls: null, embeddingCalls: null, inputTokens: null, outputTokens: null,
      embeddingTokens: null, totalTokens: null, latencyMs: null,
    }
    rows.push(skipped)
    continue
  }
  const history = prev ? [{ role: 'user', content: prev.message }, { role: 'assistant', content: prev.reply }] : []
  const res = await fetch(`${api}/api/agent/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: c.message, history }) })
  const result = await res.json() as {runId?: string; kind?: string; message?: string; reasonCode?: string; sources?: Reply['sources']}
  const got = { status: result.kind === 'reply' ? 'answered' : result.kind ?? 'error',
    reply: result.message ?? '', sources: result.sources ?? [], reasonCode: result.reasonCode }
  if (res.ok && got.status === 'answered' && got.reply) answers.set(c.id, { message: c.message, reply: got.reply })
  const correlationId = result.runId ?? null
  const log = await pollCorrelatedRun(correlationId, async id => (await opened.db.select({correlationId: agentRequests.id, guardRuns: agentRequests.guardRuns, durationMs: agentRequests.durationMs}).from(agentRequests).where(eq(agentRequests.id, id)).limit(1))[0])
  const fails = !res.ok ? [`HTTP ${res.status}`] : !log ? ['INCONCLUSIVE_MISSING_TELEMETRY'] : judge(c.expect, got)
  const row = {
    correlationId, agentGuardRuns: log?.guardRuns ?? null,
    id: c.id, group: c.group, pass: fails.length === 0, fails, status: got.status, reasonCode: got.reasonCode, sources: got.sources?.length ?? 0,
    expectedSourceUrl: c.expect.sourceUrl ?? null, citedSourceUrls: got.sources?.map(source => source.url) ?? [],
    requestId: log?.correlationId ?? null, modelCalls: null, embeddingCalls: null,
    inputTokens: null, outputTokens: null, embeddingTokens: null, totalTokens: null,
    latencyMs: log?.durationMs ?? null, kind: result.kind, reply: got.reply,
  }
  rows.push(row)
  console.log(`${row.pass ? 'PASS' : 'FAIL'} ${c.id} ${row.status}/${row.reasonCode} in=${row.inputTokens} out=${row.outputTokens} emb=${row.embeddingTokens} ${row.latencyMs}ms ${fails.join('; ')}`)
}

const summary = {
  channel: 'agent-guest', corpus: 'legacy-chat', total: rows.length,
  passed: rows.filter(row => row.pass).length,
  inputTokens: null, outputTokens: null, embeddingTokens: null, modelCalls: null,
  latencyMs: rows.every(row => row.latencyMs !== null)
    ? rows.reduce((total, row) => total + row.latencyMs!, 0) : null,
}
console.log(JSON.stringify(summary))
const dir = new URL('../evals/chat/results/', import.meta.url)
mkdirSync(dir, { recursive: true })
const file = new URL(`agent-chat-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.json`, dir)
writeFileSync(file, JSON.stringify({ summary, rows }, null, 2) + '\n')
console.log('saved ' + file.pathname)
await opened.close()
