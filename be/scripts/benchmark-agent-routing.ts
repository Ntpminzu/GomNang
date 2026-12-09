// Đo thời gian lượt chat Agent trước/sau khi bỏ Phân luồng.
// Chạy: node --env-file-if-exists=.env scripts/benchmark-agent-routing.ts --runs=10 --label=baseline
// Dùng PGlite seed riêng, model/guard thật theo .env. Kết quả ghi JSONL vào evals/agent/results.
import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import { eq, inArray } from 'drizzle-orm'
import { hashSync } from 'bcryptjs'
import { DEMO_IDS, DEMO_USERS } from '@gomnang/domain/demo-data.ts'
import type { AgentChatResult } from '@gomnang/domain/agent.ts'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config/env.ts'
import { openDb } from '../src/infrastructure/database/client.ts'
import { seedIfEmpty } from '../src/infrastructure/database/seed.ts'
import { agentActionDrafts, agentInteractions, agentRequests, users } from '../src/infrastructure/database/schema.ts'
import { createOllamaAgent, type OllamaAgent } from '../src/modules/chat/chat.model.ts'
import { configuredChatGuard } from '../src/modules/chat/chat.guard-policy.ts'
import { beginAgentRequest, finishAgentRequest } from '../src/modules/chat/agent-telemetry.repository.ts'
import { createActionTools } from '../src/modules/chat/agent-actions.service.ts'
import { buildChatChunks, createIndex } from '../src/modules/chat/chat.retrieval.ts'
import * as projects from '../src/modules/projects/projects.repository.ts'
import * as contributions from '../src/modules/contributions/contributions.repository.ts'
import * as audit from '../src/infrastructure/audit/audit.repository.ts'
import { fixtureEmbedder } from '../tests/helpers/chat-fixture.ts'

const arg = (name: string) => process.argv.find(item => item.startsWith(`--${name}=`))?.slice(name.length + 3)
const runs = Number(arg('runs') ?? 10)
const label = arg('label') ?? 'run'
const only = arg('groups')?.split(',')
if (!Number.isSafeInteger(runs) || runs < 1) throw new Error('--runs không hợp lệ.')
const config = loadConfig({ ...process.env, JWT_SECRET: 'local-agent-benchmark-no-authentication', AGENT_ENABLED: 'true' })
const commit = execSync('git rev-parse --short HEAD').toString().trim()
const dirty = execSync('git status --porcelain -- src').toString().trim().length > 0
const outDir = fileURLToPath(new URL('../evals/agent/results/', import.meta.url))
mkdirSync(outDir, { recursive: true })
const outFile = outDir + `routing-benchmark-${label}.jsonl`
writeFileSync(outFile, '')
const write = (value: unknown) => { const line = JSON.stringify(value); console.log(line); appendFileSync(outFile, line + '\n') }

const ROUTING_PROMPT = 'Phân loại tin hiện tại'
let routingCalls = 0
let guardCalls = 0
const baseModel = createOllamaAgent(config.ollamaBaseUrl, config.agent.model)
const model: OllamaAgent = {
  next(messages, tools, signal, allowedReplies) {
    if (typeof messages[0]?.content === 'string' && messages[0].content.startsWith(ROUTING_PROMPT)) routingCalls += 1
    return baseModel.next(messages, tools, signal, allowedReplies)
  },
}
const realGuard = configuredChatGuard(config)
const guard = { evaluate: (...args: Parameters<typeof realGuard.evaluate>) => { guardCalls += 1; return realGuard.evaluate(...args) } }

const { db, close } = await openDb(null)
await seedIfEmpty(db)
await createIndex(db, fixtureEmbedder, buildChatChunks(await projects.listPublicChatSources(db)))
const actor = DEMO_USERS.find(row => row.id === DEMO_IDS.users.mai)!
const password = 'benchmark-agent-password'
await db.update(users).set({ passwordHash: hashSync(password, 4) }).where(eq(users.id, actor.id))
const app = createApp({
  db, secret: new TextEncoder().encode('benchmark-agent-secret-longer-than-32-bytes'), today: () => '2026-12-05', devLoginEnabled: false,
  chatGuard: guard, chatModel: { name: 'disabled', client: null }, chatEmbedder: fixtureEmbedder,
  agent: { name: config.agent.model, model, timeoutMs: config.agent.timeoutMs },
})
const server = app.listen(0, '127.0.0.1')
await new Promise<void>(resolve => server.once('listening', resolve))
const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: actor.email, password }) })
const { token } = await login.json() as { token: string }
const tools = createActionTools({ db, projects, contributions, audit })

async function reset() {
  await db.update(agentActionDrafts).set({ status: 'cancelled', payload: null }).where(eq(agentActionDrafts.status, 'pending'))
  await db.update(agentInteractions).set({ status: 'completed' }).where(inArray(agentInteractions.status, ['running', 'awaiting_input', 'awaiting_confirmation', 'failed']))
}
async function seededDraft() {
  const started = await beginAgentRequest(db, { actor, rawMessage: 'Tôi muốn góp 2 phần cơm cho Hoa Mai', group: true, mode: 'chat' })
  const prepared = await tools.prepareContribution!({ projectId: DEMO_IDS.projects.hoaMai, needItemId: DEMO_IDS.needs.com, quantity: 2 },
    { message: 'Tôi muốn góp 2 phần cơm cho Hoa Mai', history: [], interactionId: started.interactionId }, actor)
  const result = { runId: started.requestId, kind: 'action_draft', message: 'Bạn kiểm tra bản nháp rồi xác nhận.', steps: [], sources: [], draft: prepared.draft!, interactionId: started.interactionId, interactionStatus: 'awaiting_confirmation' } as AgentChatResult
  await finishAgentRequest(db, started, 'completed', result.message, [], new Date(), result, undefined, 'standalone')
  return { draft: prepared.draft!, conversationId: started.conversationId! }
}
async function seededQuestion() {
  const started = await beginAgentRequest(db, { actor, rawMessage: 'Tôi muốn góp phần cơm', group: true, mode: 'chat' })
  const prompt = 'Bạn muốn góp phần cơm cho dự án nào?'
  await finishAgentRequest(db, started, 'completed', prompt, [], new Date(), {
    runId: started.requestId, kind: 'clarification', message: prompt, steps: [], sources: [], interactionId: started.interactionId, interactionStatus: 'awaiting_input',
  }, undefined, 'standalone')
  return { conversationId: started.conversationId! }
}

type Group = { name: string; prepare: () => Promise<{ body: Record<string, unknown>; ok: (result: AgentChatResult) => boolean }> }
const allGroups: Group[] = [
  { name: 'control-no-draft', async prepare() {
    return { body: { message: 'Cho tôi xem các khoản góp của chính tôi.' }, ok: result => result.kind === 'reply' || result.kind === 'partial' }
  } },
  { name: 'chat-with-pending-draft', async prepare() {
    await seededDraft()
    return { body: { message: 'Cho tôi xem các khoản góp của chính tôi.' }, ok: result => result.kind === 'reply' || result.kind === 'partial' }
  } },
  { name: 'clarification-answer', async prepare() {
    const { conversationId } = await seededQuestion()
    return { body: { message: 'Hoa Mai', conversationId }, ok: result => result.kind === 'action_draft' || (result.kind === 'clarification' && !!result.choices?.length) || /Hoa Mai/.test(result.message) }
  } },
  { name: 'draft-edit-selected', async prepare() {
    const { draft, conversationId } = await seededDraft()
    return { body: { message: 'Sửa số lượng thành 7 phần', conversationId, selectedDraft: { id: draft.id, version: draft.version } },
      ok: result => result.kind === 'action_draft' && result.draft.type === 'create_contribution' && result.draft.input.quantity === 7 }
  } },
]
const groups = allGroups.filter(group => !only || only.includes(group.name))

const nearest = (values: number[], p: number) => values.length ? values[Math.max(0, Math.ceil(p * values.length) - 1)] : null
const summary: Record<string, unknown> = {}
try {
  // Một lượt warm-up để model và Judge đã nạp trước khi đo.
  await fetch(base + '/api/agent/chat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify({ message: 'Xin chào', clientMessageId: crypto.randomUUID() }) }).then(r => r.text())
  for (const group of groups) {
    const times: number[] = []
    let passed = 0, errors = 0, timeouts = 0, routing = 0, guards = 0, routingSamples = 0
    for (let index = 0; index < runs; index += 1) {
      await reset()
      const { body, ok } = await group.prepare()
      routingCalls = 0; guardCalls = 0
      const started = performance.now()
      const response = await fetch(base + '/api/agent/chat', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ ...body, clientMessageId: crypto.randomUUID() }) })
      const ms = Math.round(performance.now() - started)
      const payload = await response.json() as AgentChatResult & { error?: { code: string } }
      const runId = response.ok ? payload.runId : undefined
      const [row] = runId ? await db.select({ guardRuns: agentRequests.guardRuns, durationMs: agentRequests.durationMs }).from(agentRequests).where(eq(agentRequests.id, runId)) : []
      const purposes = row?.guardRuns?.map(run => run.purpose) ?? []
      const success = response.ok && ok(payload)
      if (success) passed += 1
      if (!response.ok) errors += 1
      if (payload.error?.code === 'AGENT_TIMEOUT') timeouts += 1
      routing += routingCalls; guards += guardCalls; routingSamples += purposes.filter(item => item === 'routing').length
      times.push(ms)
      write({ label, commit, dirty, group: group.name, run: index + 1, status: response.status, kind: payload.kind ?? null, error: payload.error?.code ?? null,
        ok: success, ms, serverMs: row?.durationMs ?? null, guardCalls, routingModelCalls: routingCalls, guardRunPurposes: purposes })
    }
    times.sort((a, b) => a - b)
    summary[group.name] = { runs, passed, errors, timeouts, guardCalls: guards, routingModelCalls: routing, routingGuardSamples: routingSamples,
      medianMs: nearest(times, 0.5), p95Ms: nearest(times, 0.95) }
  }
  write({ label, commit, dirty, model: config.agent.model, timeoutMs: config.agent.timeoutMs, summary })
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()))
  await close()
}
