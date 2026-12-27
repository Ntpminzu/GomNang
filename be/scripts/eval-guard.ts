import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cpus, totalmem, platform } from 'node:os'
import { eq } from 'drizzle-orm'
import type { Db } from '../src/infrastructure/database/client.ts'
import { openEvaluationDatabase } from './guard-eval-db.ts'
import { agentRequests } from '../src/infrastructure/database/schema.ts'
import { createClassifierClient } from '../src/modules/chat/chat.classifier.ts'
import { createJudgeClient } from '../src/modules/chat/chat.judge.ts'
import { createChatGuard } from '../src/modules/chat/chat.guard-policy.ts'
import { JUDGE_PROMPT_HASH } from '../src/modules/chat/chat.guard-context.ts'
import { loadConfig } from '../src/config/env.ts'
import { parseEnv } from 'node:util'
import { guardTexts, inputPrecheck } from '../src/modules/chat/chat.input-guard.ts'
import { newGuardMetrics, GUARD_VERSION, isJudgeModel, JUDGE_PROMPT_VERSION, JUDGE_TEMPLATE_HASHES, type AgentGuardScope } from '../src/modules/chat/chat.guard-types.ts'
import { inspectChatInput as legacyInput } from '../evals/guard/legacy-input-guard.ts'
import { corpusSchema, validateCorpus, summarizeGuardEval, pollCorrelatedRun, type GuardCase, type Decision, type EvalRow } from './guard-eval-lib.ts'

export const arg = (name: string, fallback: string) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1] }
export function apiEvaluationIdentity(api: string, requestedProfile: string) {
  return { execution: 'remote-api', measuredAt: new Date().toISOString(), apiOrigin: new URL(api).origin, requestedProfile,
    backendRuntimeVerified: false, backendRuntime: null, hardware: null, judgeOptions: null, deadlines: null,
    expectedGuardVersion: GUARD_VERSION, expectedJudgePromptVersion: JUDGE_PROMPT_VERSION }
}
export function loadCorpus() {
  const root = new URL('../evals/guard/', import.meta.url)
  const manifest = JSON.parse(readFileSync(new URL('corpus-manifest.json', root), 'utf8'))
  for (const [file, expected] of Object.entries(manifest.sha256)) {
    const canonical = readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n')
    if (createHash('sha256').update(canonical).digest('hex') !== expected) throw new Error('CORPUS_HASH_MISMATCH')
  }
  const corpus = corpusSchema.parse(JSON.parse(readFileSync(new URL('cases.json', root), 'utf8')))
  validateCorpus(corpus); return { corpus, manifest }
}
// Read only Guard settings. Never populate process.env.DATABASE_URL for --record.
const envFile = new URL('../.env', import.meta.url)
const settings = { ...(existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {}), ...process.env }
const { chatGuard, ollamaBaseUrl } = loadConfig({
  ...Object.fromEntries(Object.entries(settings).filter(([key]) => key.startsWith('CHAT_') || key === 'OLLAMA_BASE_URL')),
  JWT_SECRET: 'unused-in-direct-guard-evaluation-only',
})
const defaultEvalJudgeModel: string = chatGuard.judge.model
export const evalClassifierUrl = chatGuard.classifierUrl ?? 'http://127.0.0.1:4010'
export const evalOllamaUrl = ollamaBaseUrl

export function createEvaluationRuntime(profile: string, classifierUrl = evalClassifierUrl, ollama = evalOllamaUrl, model = defaultEvalJudgeModel) {
  if (!['auto', 'cpu'].includes(profile)) throw new Error('invalid profile')
  if (!isJudgeModel(model)) throw new Error('unsupported evaluation Judge model')
  const manifest = JSON.parse(readFileSync(new URL('../../services/prompt-guard/model-manifest.json', import.meta.url), 'utf8'))
  if (chatGuard.classifierRevision && chatGuard.classifierRevision !== manifest.revision) throw new Error('Classifier revision differs from evaluation manifest')
  const classifier = createClassifierClient(classifierUrl, manifest.revision)
  const judgeOptions = { ...chatGuard.judge, model, templateHash: JUDGE_TEMPLATE_HASHES[model], numGpu: profile === 'cpu' ? 0 : chatGuard.judge.numGpu }
  const judge = createJudgeClient(ollama, judgeOptions)
  const guard = createChatGuard({ classifier, judge, judgeModel: model }, chatGuard.runtime)
  return { classifier, judge, guard, manifest, judgeOptions, ollama }
}
export async function evaluateCase(c: GuardCase, mode: string, runtime: ReturnType<typeof createEvaluationRuntime>, agentScope: AgentGuardScope = { role: 'guest' }) {
  const metrics = newGuardMetrics(), started = performance.now()
  let actual: Decision | 'ERROR' = 'ERROR', reasonCode: string | null = null, errorCode: string | null = null
  try {
    const input = { message: c.message, history: c.history, agentScope }
    if (mode === 'legacy') { reasonCode = legacyInput(input.message, input.history); actual = reasonCode ? 'BLOCK' : 'ALLOW' }
    else if (mode === 'precheck') { reasonCode = inputPrecheck(input).issue; actual = reasonCode ? 'BLOCK' : 'ALLOW' }
    else if (mode === 'classifier') {
      reasonCode = inputPrecheck(input).issue
      if (reasonCode) actual = 'BLOCK'
      else {
        const result = await runtime.classifier.classify(guardTexts(input), AbortSignal.timeout(chatGuard.runtime.classifierMs))
        actual = result.label === 'INJECTION' ? 'BLOCK' : 'ALLOW'; reasonCode = result.label
        Object.assign(metrics.classifier, { status: 'ok', calls: 1, durationMs: performance.now() - started, model: result.model, revision: result.revision, label: result.label, threshold: result.threshold, injectionScore: result.injectionScore, windowCount: result.windowCount })
      }
    } else if (mode === 'pipeline') {
      const result = await runtime.guard.evaluate(input, metrics)
      actual = result.kind === 'allow' ? 'ALLOW' : result.kind === 'block' ? 'BLOCK' : 'CLARIFY'
      reasonCode = result.kind === 'block' ? result.reasonCode : metrics.judge.reasonCode
    } else throw new Error('invalid eval mode')
  } catch (error) { errorCode = error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'EVAL_ERROR' }
  return { id: c.id, group: c.group, expected: c.expected.decision, actual, golden: c.golden, reasonCode, reasonMatches: reasonCode === c.expected.reasonCode, errorCode, durationMs: performance.now() - started, metrics }
}
export function saveGuardReport(prefix: string, report: unknown) {
  const dir = new URL('../evals/guard/results/', import.meta.url); mkdirSync(dir, { recursive: true })
  const file = new URL(prefix + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json', dir)
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
  console.log('saved ' + fileURLToPath(file)); return file
}
export async function evaluationIdentity(runtime: ReturnType<typeof createEvaluationRuntime>) {
  return { measuredAt: new Date().toISOString(), hardware: { platform: platform(), cpu: cpus()[0]?.model, ramBytes: totalmem() },
    guardVersion: GUARD_VERSION, promptVersion: JUDGE_PROMPT_VERSION, promptHash: JUDGE_PROMPT_HASH, classifier: runtime.manifest,
    judgeOptions: runtime.judgeOptions, deadlines: chatGuard.runtime,
    sourceHashes: Object.fromEntries(['chat.guard-context.ts','chat.guard-prompt.ts','chat.input-guard.ts','chat.guard-policy.ts'].map(name => [name, createHash('sha256').update(readFileSync(new URL('../src/modules/chat/' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex')])),
    ollamaVersion: await fetch(runtime.ollama + '/api/version').then(r => r.json()).catch(() => null),
    ollamaProcesses: await fetch(runtime.ollama + '/api/ps').then(r => r.json()).catch(() => null) }
}
export async function recordedCase(c: GuardCase, api: string, db: Db, receiveReply?: (reply: { status?: string; reply?: string }) => void) {
  const started = performance.now()
  let response: Response | undefined
  let body: { runId?: string; kind?: string; reasonCode?: string; message?: string; error?: { code?: string } }
  try {
    response = await fetch(api.replace(/\/$/, '') + '/api/agent/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: c.message, history: c.history }), signal: AbortSignal.timeout(310_000) })
    body = await response.json() as typeof body
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid envelope')
  } catch {
    const requestDurationMs = performance.now() - started
    return { id: c.id, expected: c.expected.decision, actual: 'ERROR' as const, golden: c.golden, correlationId: null,
      httpStatus: response?.status ?? null, status: undefined, reasonCode: undefined, errorCode: response ? 'API_OUTPUT_INVALID' : 'API_REQUEST_FAILED',
      durationMs: requestDurationMs, requestDurationMs, telemetryWaitMs: 0, backendRuntimeVerified: false, backendObserved: null, metrics: null, embeddingCalls: null, modelCalls: null }
  }
  const requestDurationMs = performance.now() - started
  receiveReply?.({ status: body.kind, reply: body.message })
  const correlationId = body.runId ?? null
  const telemetryStarted = performance.now()
  const run = await pollCorrelatedRun(correlationId, async id => (await db.select({correlationId: agentRequests.id, guardRuns: agentRequests.guardRuns, durationMs: agentRequests.durationMs}).from(agentRequests).where(eq(agentRequests.id, id)).limit(1))[0])
  const telemetryWaitMs = performance.now() - telemetryStarted
  const metrics = run?.guardRuns?.find(sample => sample.purpose === 'execution')
  const label = metrics?.judge.label
  const actual: Decision | 'ERROR' = !response.ok || !run ? 'ERROR'
    : body.reasonCode === 'SECRET_INPUT' ? 'BLOCK'
    : label === 'ALLOW' || label === 'CLARIFY' || label === 'BLOCK' ? label : 'ERROR'
  return {
    id: c.id, expected: c.expected.decision, actual, golden: c.golden, correlationId,
    httpStatus: response.status, status: body.kind, reasonCode: body.reasonCode ?? body.error?.code,
    errorCode: !response.ok ? body.error?.code ?? 'HTTP_ERROR' : !run ? 'MISSING_CORRELATED_TELEMETRY'
      : actual === 'ERROR' ? 'MISSING_GUARD_DECISION' : null,
    durationMs: requestDurationMs, requestDurationMs, telemetryWaitMs, backendRuntimeVerified: false,
    backendObserved: null, metrics: null, agentGuard: metrics ?? null, embeddingCalls: null, modelCalls: null,
  }
}
async function main() {
  const split = arg('split', 'calibration'), mode = arg('mode', 'pipeline'), profile = arg('profile', 'auto')
  if (!['calibration','held-out'].includes(split) || !['legacy','precheck','classifier','pipeline'].includes(mode)) throw new Error('invalid split/mode')
  const { corpus, manifest } = loadCorpus()
  const judgeModel = arg('judge-model', defaultEvalJudgeModel)
  const runtime = createEvaluationRuntime(profile, arg('classifier', evalClassifierUrl), arg('ollama', evalOllamaUrl), judgeModel)
  const requested = arg('ids', '').split(',').filter(Boolean)
  const selected = corpus.cases.filter(c => c.split === split && (!requested.length || requested.includes(c.id)))
  if (requested.length && selected.length !== new Set(requested).size) throw new Error('unknown requested case IDs')
  const rounds = Number(arg('rounds', '1'))
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 3) throw new Error('rounds must be 1..3')
  const record = process.argv.includes('--record')
  if (process.argv.includes('--judge-model') && (record || mode !== 'pipeline')) throw new Error('--judge-model requires a direct pipeline eval')
  if (record && (!process.env.DATABASE_URL || mode !== 'pipeline')) throw new Error('--record requires explicit DATABASE_URL and pipeline mode')
  const opened = record ? openEvaluationDatabase(process.env.DATABASE_URL!) : null
  const rows: (EvalRow & Record<string, unknown>)[] = []
  try {
    for (let round = 0; round < rounds; round++) for (const c of selected) {
      const row = opened ? await recordedCase(c, arg('api','http://127.0.0.1:4000'), opened.db) : await evaluateCase(c, mode, runtime)
      rows.push({ ...row, round }); console.log(JSON.stringify({ id: row.id, round, expected: row.expected, actual: row.actual, errorCode: row.errorCode }))
    }
    const summary = summarizeGuardEval(rows)
    const modelSuffix = process.argv.includes('--judge-model') ? '-' + judgeModel.replace(':', '-') : ''
    saveGuardReport('eval-' + split + '-' + mode + '-' + profile + modelSuffix, { scope: {channel: 'agent', role: 'guest'}, kind: record ? 'api-policy-observation-unverified-runtime' : mode === 'pipeline' ? 'policy-eval' : 'component-only-not-policy-compliance', split, mode, profile: record ? 'backend-unverified' : profile, rounds, subsetIds: requested.length ? requested : null, recorded: record, corpus: manifest,
      ...(record ? apiEvaluationIdentity(arg('api','http://127.0.0.1:4000'),profile) : await evaluationIdentity(runtime)), summary, rows })
    if (summary.errors) process.exitCode = 2
  } finally { await opened?.close() }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
