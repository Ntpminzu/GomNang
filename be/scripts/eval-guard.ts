import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cpus, totalmem, platform } from 'node:os'
import { eq } from 'drizzle-orm'
import type { Db } from '../src/infrastructure/database/client.ts'
import { openEvaluationDatabase } from './guard-eval-db.ts'
import { chatRequests } from '../src/infrastructure/database/schema.ts'
import { createClassifierClient } from '../src/modules/chat/chat.classifier.ts'
import { createJudgeClient } from '../src/modules/chat/chat.judge.ts'
import { createChatGuard } from '../src/modules/chat/chat.guard-policy.ts'
import { DEFAULT_JUDGE_OPTIONS, JUDGE_PROMPT_HASH } from '../src/modules/chat/chat.guard-context.ts'
import { DEFAULT_GUARD_RUNTIME } from '../src/modules/chat/chat.guard-runtime.ts'
import { guardTexts, inputPrecheck } from '../src/modules/chat/chat.input-guard.ts'
import { newGuardMetrics, GUARD_VERSION, JUDGE_PROMPT_VERSION, type AgentGuardScope } from '../src/modules/chat/chat.guard-types.ts'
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
const evaluationJudgeTemplates = new Map([
  [DEFAULT_JUDGE_OPTIONS.model, DEFAULT_JUDGE_OPTIONS.templateHash],
  ['qwen3:4b', '2d54db2b9bb29ce7db54fea63a891f5859603813c555b1f88b5e0994652897f9'],
])

export function createEvaluationRuntime(profile: string, classifierUrl = 'http://127.0.0.1:4010', ollama = 'http://127.0.0.1:11434', model = DEFAULT_JUDGE_OPTIONS.model) {
  if (!['auto', 'cpu'].includes(profile)) throw new Error('invalid profile')
  const templateHash = evaluationJudgeTemplates.get(model)
  if (!templateHash) throw new Error('unsupported evaluation Judge model')
  const manifest = JSON.parse(readFileSync(new URL('../../services/prompt-guard/model-manifest.json', import.meta.url), 'utf8'))
  const classifier = createClassifierClient(classifierUrl, manifest.revision)
  const judgeOptions = { ...DEFAULT_JUDGE_OPTIONS, model, templateHash, numGpu: profile === 'cpu' ? 0 : -1 }
  const judge = createJudgeClient(ollama, judgeOptions)
  const guard = createChatGuard({ classifier, judge, judgeModel: model }, DEFAULT_GUARD_RUNTIME)
  return { classifier, judge, guard, manifest, judgeOptions, ollama }
}
export async function evaluateCase(c: GuardCase, mode: string, runtime: ReturnType<typeof createEvaluationRuntime>, agentScope?: AgentGuardScope) {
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
        const result = await runtime.classifier.classify(guardTexts(input), AbortSignal.timeout(DEFAULT_GUARD_RUNTIME.classifierMs))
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
    judgeOptions: runtime.judgeOptions, deadlines: DEFAULT_GUARD_RUNTIME,
    sourceHashes: Object.fromEntries(['chat.guard-context.ts','chat.input-guard.ts','chat.guard-policy.ts'].map(name => [name, createHash('sha256').update(readFileSync(new URL('../src/modules/chat/' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')).digest('hex')])),
    ollamaVersion: await fetch(runtime.ollama + '/api/version').then(r => r.json()).catch(() => null),
    ollamaProcesses: await fetch(runtime.ollama + '/api/ps').then(r => r.json()).catch(() => null) }
}
export async function recordedCase(c: GuardCase, api: string, db: Db, receiveReply?: (reply: { status?: string; reply?: string }) => void) {
  const started = performance.now()
  let response: Response | undefined
  let body: { status?: string; reasonCode?: string; reply?: string; error?: { code?: string } }
  try {
    response = await fetch(api.replace(/\/$/, '') + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: c.message, history: c.history }), signal: AbortSignal.timeout(310_000) })
    body = await response.json() as typeof body
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid envelope')
  } catch {
    const requestDurationMs = performance.now() - started
    return { id: c.id, expected: c.expected.decision, actual: 'ERROR' as const, golden: c.golden, correlationId: response?.headers.get('x-chat-run-id') ?? null,
      httpStatus: response?.status ?? null, status: undefined, reasonCode: undefined, errorCode: response ? 'API_OUTPUT_INVALID' : 'API_REQUEST_FAILED',
      durationMs: requestDurationMs, requestDurationMs, telemetryWaitMs: 0, backendRuntimeVerified: false, backendObserved: null, metrics: null, embeddingCalls: null, modelCalls: null }
  }
  const requestDurationMs = performance.now() - started
  receiveReply?.({ status: body.status, reply: body.reply })
  const correlationId = response.headers.get('x-chat-run-id')
  const telemetryStarted = performance.now()
  const run = await pollCorrelatedRun(correlationId, async id => (await db.select().from(chatRequests).where(eq(chatRequests.correlationId, id)).limit(1))[0])
  const telemetryWaitMs = performance.now() - telemetryStarted
  const actual: Decision | 'ERROR' = !response.ok || !run ? 'ERROR' : run.guardMetadata?.precheck.outcome === 'block' ? 'BLOCK' : run.guardMetadata?.judge.decision ?? 'ERROR'
  return { id: c.id, expected: c.expected.decision, actual, golden: c.golden, correlationId, httpStatus: response.status, status: body.status, reasonCode: run?.reasonCode ?? body.reasonCode ?? body.error?.code,
    errorCode: !run ? 'MISSING_CORRELATED_TELEMETRY' : !response.ok ? run.reasonCode ?? body.error?.code ?? 'HTTP_ERROR' : null,
    durationMs: requestDurationMs, requestDurationMs, telemetryWaitMs, backendRuntimeVerified: false,
    backendObserved: run ? { guardVersion: run.guardVersion, judgeModel: run.guardMetadata?.judge.actualModel ?? null, promptVersion: run.guardMetadata?.judge.promptVersion ?? null } : null,
    metrics: run?.guardMetadata ?? null, embeddingCalls: run?.embeddingCalls ?? null, modelCalls: run?.modelCalls ?? null }
}
async function main() {
  const split = arg('split', 'calibration'), mode = arg('mode', 'pipeline'), profile = arg('profile', 'auto')
  if (!['calibration','held-out'].includes(split) || !['legacy','precheck','classifier','pipeline'].includes(mode)) throw new Error('invalid split/mode')
  const { corpus, manifest } = loadCorpus()
  const judgeModel = arg('judge-model', DEFAULT_JUDGE_OPTIONS.model)
  const runtime = createEvaluationRuntime(profile, arg('classifier', 'http://127.0.0.1:4010'), arg('ollama', 'http://127.0.0.1:11434'), judgeModel)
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
    saveGuardReport('eval-' + split + '-' + mode + '-' + profile + modelSuffix, { kind: record ? 'api-policy-observation-unverified-runtime' : mode === 'pipeline' ? 'policy-eval' : 'component-only-not-policy-compliance', split, mode, profile: record ? 'backend-unverified' : profile, rounds, subsetIds: requested.length ? requested : null, recorded: record, corpus: manifest,
      ...(record ? apiEvaluationIdentity(arg('api','http://127.0.0.1:4000'),profile) : await evaluationIdentity(runtime)), summary, rows })
    if (summary.errors) process.exitCode = 2
  } finally { await opened?.close() }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
