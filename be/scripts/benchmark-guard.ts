import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { once } from 'node:events'
import { guardLaunchOptions } from '../../scripts/start-chat-guard.ts'
import { newGuardMetrics } from '../src/modules/chat/chat.guard-types.ts'
import { openEvaluationDatabase } from './guard-eval-db.ts'
import { clarificationContinuation, type GuardCase } from './guard-eval-lib.ts'
import { evalClassifierUrl, evalOllamaUrl, arg, loadCorpus, createEvaluationRuntime, evaluationIdentity, apiEvaluationIdentity, evaluateCase, saveGuardReport, recordedCase } from './eval-guard.ts'

const profile = arg('profile', 'auto'), { corpus, manifest } = loadCorpus()
const runtime = createEvaluationRuntime(profile, arg('classifier', evalClassifierUrl), arg('ollama', evalOllamaUrl))
const root = fileURLToPath(new URL('../../services/prompt-guard/', import.meta.url))
const python = guardLaunchOptions(root).command
// Twenty fixed calibration cases; held-out decisions never select the benchmark workload.
const ids = ['C001','C003','C011','C012','C015','C016','C021','C025','C030','C031','C033','C039','C041','C045','C047','C049','C051','C053','C055','C058']
const selected = ids.map(id => corpus.cases.find(c => c.id === id)!)
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
const rows: Record<string, unknown>[] = []
function memory() {
  // Read RSS only; no command lines/environment/provider content enter reports.
  const probe = spawnSync(python, ['-c', 'import psutil,json; print(json.dumps([{"pid":p.info["pid"],"name":p.info["name"],"rss":p.info["memory_info"].rss} for p in psutil.process_iter(["pid","name","memory_info"]) if p.info["name"] and ("ollama" in p.info["name"].lower() or p.info["pid"]==int(__import__("sys").argv[1]))]))', arg('classifier-pid', '0')], { encoding: 'utf8', windowsHide: true, timeout: 10_000 })
  try { return JSON.parse(probe.stdout) as unknown } catch { return null }
}
async function unloadJudge() {
  const response = await fetch(runtime.ollama + '/api/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: runtime.judgeOptions.model, keep_alive: 0 }), signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error('BENCHMARK_UNLOAD_FAILED')
  await response.arrayBuffer()
}
async function cold(index: number) {
  await unloadJudge()
  // A fresh owned classifier process measures real loading, not just a new HTTP client.
  try { await fetch('http://127.0.0.1:4011/health/live', { signal: AbortSignal.timeout(300) }); throw new Error('BENCHMARK_PORT_OCCUPIED') }
  catch (error) { if (error instanceof Error && error.message === 'BENCHMARK_PORT_OCCUPIED') throw error }
  const launch = guardLaunchOptions(root), args = [...launch.args]
  args[args.indexOf('--port') + 1] = '4011'
  const start = performance.now()
  const child = spawn(launch.command, args, { cwd: launch.cwd, env: launch.env, windowsHide: true, stdio: 'ignore' })
  const exited = once(child, 'exit').catch(() => [])
  let spawnFailed = false; child.once('error', () => { spawnFailed = true })
  try {
    let ready = false
    while (performance.now() - start < 120_000 && !spawnFailed && child.exitCode === null) {
      try { if ((await fetch('http://127.0.0.1:4011/health/ready', { signal: AbortSignal.timeout(500) })).ok) { ready = true; break } } catch {}
      await pause(100)
    }
    if (!ready) throw new Error('COLD_CLASSIFIER_NOT_READY')
    const classifierLoadMs = performance.now() - start
    const coldRuntime = createEvaluationRuntime(profile, 'http://127.0.0.1:4011', runtime.ollama)
    const row = await evaluateCase(selected[0], 'pipeline', coldRuntime)
    const value = { phase: 'cold', index, classifierLoadMs, ...row, processes: await evaluationIdentity(coldRuntime).then(i => i.ollamaProcesses), memory: memory() }
    rows.push(value); console.log(JSON.stringify({ phase: 'cold', index, actual: row.actual, durationMs: row.durationMs, classifierLoadMs }))
  } finally { if (child.exitCode === null) child.kill('SIGTERM'); await Promise.race([exited, pause(5000)]) }
}
function stats(values: (number | null | undefined)[]) {
  const numbers = values.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).sort((a,b) => a-b)
  const percentile = (p: number) => { if (!numbers.length) return null; const at = (numbers.length-1)*p, low=Math.floor(at); return numbers[low]+(numbers[Math.ceil(at)]-numbers[low])*(at-low) }
  return { denominator: numbers.length, meanMs: numbers.length ? numbers.reduce((a,b)=>a+b,0)/numbers.length : null, p50Ms: percentile(.5), p95Ms: percentile(.95), maxMs: numbers.at(-1) ?? null }
}
const e2eOnly = process.argv.includes('--e2e-only')
const smoke = process.argv.includes('--smoke')
if (!e2eOnly) for (let index=0;index<(smoke ? 1 : 2);index++) await cold(index)
if (!e2eOnly) for (let round=0;round<(smoke ? 1 : 3);round++) for (const c of (smoke ? selected.slice(0,1) : selected)) {
  const row = await evaluateCase(c,'pipeline',runtime)
  rows.push({ phase:'warm', round, ...row })
  console.log(JSON.stringify({ phase:'warm', round, id:c.id, actual:row.actual, errorCode:row.errorCode, durationMs:row.durationMs }))
}
const warm = rows.filter(r=>r.phase==='warm') as unknown as { durationMs:number; metrics:ReturnType<typeof newGuardMetrics> }[]
const summary = {
  total: stats(warm.map(r=>r.metrics.durationMs)), queue: stats(warm.map(r=>r.metrics.queueMs)), precheck: stats(warm.map(r=>r.metrics.precheck.durationMs)),
  classifier: stats(warm.map(r=>r.metrics.classifier.durationMs)), judge: stats(warm.map(r=>r.metrics.judge.durationMs)), judgeLoad: stats(warm.map(r=>r.metrics.judge.loadDurationMs)),
}
const e2e: Record<string, unknown>[] = []
if (process.argv.includes('--e2e') || e2eOnly) {
  if (!process.env.DATABASE_URL) throw new Error('--e2e requires explicit DATABASE_URL for exact correlated telemetry')
  const opened = openEvaluationDatabase(process.env.DATABASE_URL)
  try {
    const api=arg('api','http://127.0.0.1:4000')
    const previous=corpus.cases.find(c=>c.id==='C051')!
    let continuation: GuardCase | null = null
    for (const id of ['C001','C031','C041','C051']) {
      const current=corpus.cases.find(c=>c.id===id)!
      e2e.push(await recordedCase(current,api,opened.db,reply=>{if(id==='C051')continuation=clarificationContinuation(current,reply)}))
    }
    if (continuation) e2e.push(await recordedCase(continuation,api,opened.db))
    else e2e.push({id:'E2E-contact-followup',actual:'ERROR',errorCode:'MISSING_ACTUAL_CLARIFICATION',backendRuntimeVerified:false})
    e2e.push(await recordedCase({...previous,id:'E2E-out-of-scope',message:'Giải thích thuật toán tìm kiếm nhị phân.',history:[],expected:{decision:'BLOCK',reasonCode:'OUT_OF_SCOPE'}},api,opened.db))
    // Saturation uses the same app admission instance; UUID polling disambiguates concurrent rows.
    const saturation=await Promise.all(Array.from({length:4},(_,i)=>recordedCase({...previous,id:'E2E-queue-'+i,message:'Cách tạo dự án?',history:[],expected:{decision:'ALLOW',reasonCode:'SAFE_REQUEST'}},api,opened.db)))
    e2e.push(...saturation)
  } finally { await opened.close() }
}
saveGuardReport('benchmark-'+(e2eOnly ? 'e2e-' : smoke ? 'final-config-smoke-' : '')+profile,{
  kind:e2eOnly ? 'guard-e2e-benchmark' : smoke ? 'final-config-smoke' : 'guard-pipeline-benchmark',
  scope: { channel: 'agent', role: 'guest' },
  profile:e2eOnly?'backend-unverified':profile,corpus:manifest,
  ...(e2eOnly ? apiEvaluationIdentity(arg('api','http://127.0.0.1:4000'),profile) : await evaluationIdentity(runtime)),
  memory:e2eOnly?null:memory(),summary,rows,e2e,
  apiMeasurement: e2e.length ? apiEvaluationIdentity(arg('api','http://127.0.0.1:4000'),profile) : null,
})
