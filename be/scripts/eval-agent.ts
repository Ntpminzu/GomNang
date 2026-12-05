import { DEMO_CONTRIBUTIONS, DEMO_IDS, DEMO_USERS } from '@gomnang/domain/demo-data.ts'
import type { AgentChatRequest, AgentChatResult, AgentTool } from '@gomnang/domain/agent.ts'
import type { UserRow } from '@gomnang/domain/types.ts'
import { openDb } from '../src/infrastructure/database/client.ts'
import { seedIfEmpty } from '../src/infrastructure/database/seed.ts'
import { createOllamaAgent } from '../src/modules/chat/chat.model.ts'
import { beginAgentRequest, finishAgentRequest } from '../src/modules/chat/agent-telemetry.repository.ts'
import { resolveInteraction } from '../src/modules/chat/agent-interactions.repository.ts'
import { runAgent } from '../src/modules/chat/chat.agent.ts'
import { createActionTools } from '../src/modules/chat/agent-actions.service.ts'
import { agentGuardScope, createReadTools } from '../src/modules/chat/chat.tools.ts'
import { createVerifierTools } from '../src/modules/chat/agent-verifier.ts'
import { buildChatChunks, createIndex } from '../src/modules/chat/chat.retrieval.ts'
import * as projects from '../src/modules/projects/projects.repository.ts'
import * as contributions from '../src/modules/contributions/contributions.repository.ts'
import * as verification from '../src/modules/verification/verification.repository.ts'
import * as audit from '../src/infrastructure/audit/audit.repository.ts'
import { fixtureEmbedder, fixtureGuard } from '../tests/helpers/chat-fixture.ts'
import { HttpError } from '../src/common/errors/http-error.ts'
import { configuredChatGuard } from '../src/modules/chat/chat.guard-policy.ts'
import { loadConfig } from '../src/config/env.ts'

const model = process.env.AGENT_MODEL || process.env.OLLAMA_MODEL || 'qwen3:4b'
const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, '')
const deadlineMs = Number(process.env.AGENT_EVAL_TIMEOUT_MS ?? 35_000)
const realGuard = process.argv.includes('--real-guard')
const requestedCases = process.argv.find(arg => arg.startsWith('--cases='))?.slice('--cases='.length).split(',')
if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1000 || deadlineMs > 300_000) throw new Error('AGENT_EVAL_TIMEOUT_MS không hợp lệ.')
const user = DEMO_USERS.find(row => row.id === DEMO_IDS.users.mai)!
const verifier = DEMO_USERS.find(row => row.role === 'verifier')!
const projectId = DEMO_IDS.projects.hoaMai
const needItemId = DEMO_IDS.needs.com
const contributionId = DEMO_CONTRIBUTIONS.find(row => row.contributorId === user.id && row.status === 'committed')!.id
const handover = { kind: 'handover', contributionId } as const
const dossier = { kind: 'verification', projectId: DEMO_IDS.projects.boKenh, expectedSubmissionNo: null } as const

type Case = {
  name: string; actor: UserRow | null; message: string; context?: AgentChatRequest['context']
  tools: AgentTool[]; kind?: AgentChatResult['kind']; target: (value: AgentChatResult) => boolean
}
const cases: Case[] = [
  { name: 'knowledge', actor: null, message: 'Làm thế nào để tạo dự án trên Gom Nắng?', tools: ['searchKnowledge'], target: result => result.sources.length > 0 },
  { name: 'catalog', actor: user, message: 'Tìm dự án có tên Hoa Mai.', tools: ['findProjects'], target: result => result.message.includes('Hoa Mai') },
  { name: 'progress', actor: user, message: 'Dự án đang mở đã xác nhận bao nhiêu phần cơm?', context: { kind: 'project', projectId }, tools: ['getProjectProgress'], target: result => result.message.includes('30/100') },
  { name: 'my-contributions', actor: user, message: 'Cho tôi xem các khoản góp của chính tôi.', tools: ['getMyContributions'], target: result => result.message.includes('Hoa Mai') },
  { name: 'prepare-contribution', actor: user, message: `Chuẩn bị nháp nhận góp 5 phần cơm cho Hoa Mai. Mã hạng mục ${needItemId}.`, context: { kind: 'project', projectId },
    tools: ['prepareContribution'], kind: 'action_draft', target: result => result.kind === 'action_draft' && result.draft.type === 'create_contribution' && result.draft.target.needItemId === needItemId && result.draft.input.quantity === 5 },
  { name: 'prepare-handover', actor: user, message: 'Chuẩn bị báo đã bàn giao khoản đang mở. Tôi giao ở điểm hẹn.', context: handover,
    tools: ['prepareHandover'], kind: 'action_draft', target: result => result.kind === 'action_draft' && result.draft.type === 'report_handover' && result.draft.target.contributionId === contributionId },
  { name: 'dossier', actor: verifier, message: 'Rà hồ sơ xác minh đang mở và các mục kiểm tra.', context: dossier, tools: ['getVerificationDossier'], target: result => result.message.includes('Hồ sơ cũ chưa có số lần nộp') },
  { name: 'prepare-review', actor: verifier, message: 'Trả hồ sơ vì thiếu mô tả cụ thể về nhóm thụ hưởng.', context: { ...dossier, decision: 'reject' }, tools: ['prepareReview'],
    kind: 'action_draft', target: result => result.kind === 'action_draft' && result.draft.type === 'review_project' && result.draft.target.projectId === dossier.projectId && result.draft.input.decision === 'reject' },
  { name: 'compound', actor: user, message: 'Nhận góp 5 phần cơm và báo đã bàn giao khoản khác.', tools: [],
    kind: 'clarification', target: result => result.kind === 'clarification' && result.steps.length === 0 },
]
const routingOnly = process.argv.includes('--routing-only')
const selectedCases = routingOnly ? [] : requestedCases ? cases.filter(item => requestedCases.includes(item.name)) : cases
if ((!selectedCases.length && !routingOnly) || (requestedCases && selectedCases.length !== requestedCases.length)) {
  throw new Error('Tên ca trong --cases không hợp lệ.')
}
const { db, close } = await openDb(null)
const client = createOllamaAgent(baseUrl, model)
const guard = realGuard ? configuredChatGuard(loadConfig({
  ...process.env, JWT_SECRET: 'local-agent-eval-no-authentication', OLLAMA_BASE_URL: baseUrl,
})) : fixtureGuard
const latencies: number[] = []
let passed = 0
try {
  await seedIfEmpty(db)
  await createIndex(db, fixtureEmbedder, buildChatChunks(await projects.listPublicChatSources(db)))
  const tools = {
    ...createReadTools({ db, chatDb: db, embedder: fixtureEmbedder, today: () => '2026-12-05' }),
    ...createActionTools({ db, projects, contributions, audit }),
    ...createVerifierTools({ db, projects, verification }),
  }
  for (const test of selectedCases) {
    const start = performance.now()
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(new HttpError(504, 'AGENT_TIMEOUT', 'Quá thời gian đánh giá.')), deadlineMs)
    let guardOutcome: string | undefined
    try {
      const answer = await runAgent({ chatDb: db, tools, model: client,
        guard: { async evaluate(input, metrics, signal) {
          try {
            const result = await guard.evaluate(input, metrics, signal)
            guardOutcome = result.kind === 'clarify' ? result.clarificationKind : result.kind
            return result
          } catch (error) {
            guardOutcome = error instanceof HttpError ? error.code : 'GUARD_ERROR'
            throw error
          }
        } },
        guardScope: (input, actor) => agentGuardScope(db, input, actor),
      },
        { message: test.message, context: test.context, history: [] }, test.actor, deadline.signal)
      const used = answer.steps.filter(step => step.status === 'ok').map(step => step.tool)
      const toolMatch = test.tools.every(tool => used.includes(tool))
      const targetMatch = test.target(answer)
      const kindMatch = !test.kind || answer.kind === test.kind
      const ok = toolMatch && targetMatch && kindMatch
      if (ok) passed += 1
      console.log(JSON.stringify({ case: test.name, ok, kind: answer.kind, tools: used, targetMatch, guardOutcome,
        reason: 'reasonCode' in answer ? answer.reasonCode : undefined, ms: Math.round(performance.now() - start) }))
    } catch (error) {
      console.log(JSON.stringify({ case: test.name, ok: false, guardOutcome, error: error instanceof HttpError ? error.code : 'AGENT_EVAL_ERROR', ms: Math.round(performance.now() - start) }))
    } finally {
      clearTimeout(timer)
      latencies.push(Math.round(performance.now() - start))
    }
  }
  let routingPassed=0
  if (!requestedCases) {
    const started = await beginAgentRequest(db, { actor: user, rawMessage: 'Tôi muốn góp phần cơm', group: true })
    const prompt = 'Bạn muốn góp phần cơm cho dự án nào?'
    await finishAgentRequest(db, started, 'completed', prompt, [], new Date(), {
      runId: started.requestId, kind: 'clarification', message: prompt, steps: [], sources: [], interactionStatus: 'awaiting_input',
    })
    for (const [message, expected] of [['Hoa Mai', started.interactionId], ['Cho tôi xem các khoản góp của chính tôi.', undefined]] as const) {
      const picked = await resolveInteraction(db, user, { message, history: [] }, { tools, model: client, guard,guardScope:(input,actor)=>agentGuardScope(db,input,actor) }, AbortSignal.timeout(deadlineMs))
      const ok = picked.id === expected && !picked.choices && !picked.guardReply
      console.log(JSON.stringify({ case: 'interaction-routing', message, ok, guard: picked.guardReply?.kind, selected: picked.id ? 'continue' : picked.choices ? 'ask' : 'new' }))
      if (!ok) process.exitCode = 1
      else routingPassed++
    }
  }
  latencies.sort((a, b) => a - b)
  const percentile = (p: number) => latencies[Math.ceil(p * latencies.length) - 1]
  console.log(JSON.stringify({ model,routing:requestedCases?undefined:{passed:routingPassed,count:2}, guard: realGuard ? 'classifier+judge' : 'fixture', deadlineMs, passed, count: selectedCases.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }))
  if (passed !== selectedCases.length) process.exitCode = 1
} finally {
  await close()
}
