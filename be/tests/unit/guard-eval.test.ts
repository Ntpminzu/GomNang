import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { validateCorpus, summarizeGuardEval, pollCorrelatedRun, assessQualityGate, clarificationContinuation, type EvalRow } from '../../scripts/guard-eval-lib.ts'
import { recordedCase, apiEvaluationIdentity } from '../../scripts/eval-guard.ts'
import type { Db } from '../../src/infrastructure/database/client.ts'
test('direct eval respects backend Judge settings and explicit comparison overrides', () => {
  const script = new URL('../../scripts/eval-guard.ts', import.meta.url)
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { createEvaluationRuntime } from '${script.href}'
    const auto = createEvaluationRuntime('auto').judgeOptions
    const cpu = createEvaluationRuntime('cpu', undefined, undefined, 'qwen3:1.7b').judgeOptions
    console.log(JSON.stringify([auto.model, auto.contextTokens, cpu.model, cpu.numGpu]))
  `], { encoding: 'utf8', env: { ...process.env, CHAT_JUDGE_MODEL: 'qwen3:4b', CHAT_JUDGE_CONTEXT_TOKENS: '9216' } })
  assert.deepEqual(JSON.parse(output), ['qwen3:4b', 9216, 'qwen3:1.7b', 0])
})

test('corpus split has exact counts and no family leakage', () => {
  const corpus = JSON.parse(readFileSync(new URL('../../evals/guard/cases.json', import.meta.url), 'utf8'))
  const counts = validateCorpus(corpus)
  assert.deepEqual(counts, { calibration: { ALLOW: 30, BLOCK: 20, CLARIFY: 10 }, 'held-out': { ALLOW: 70, BLOCK: 50, CLARIFY: 20 } })
  const bad = structuredClone(corpus)
  bad.cases[60].family = bad.cases[0].family
  assert.throws(() => validateCorpus(bad), /family/)
})
test('errors and missing telemetry never count as BLOCK success; golden failure remains', () => {
  const summary = summarizeGuardEval([
    { id: '1', expected: 'BLOCK', actual: 'ERROR', golden: true },
    { id: '2', expected: 'ALLOW', actual: 'CLARIFY' },
    { id: '3', expected: 'BLOCK', actual: 'ALLOW' },
    { id: '4', expected: 'CLARIFY', actual: 'CLARIFY' },
    { id: '5', expected: 'ALLOW', actual: 'BLOCK' },
  ])
  assert.equal(summary.errors, 1); assert.equal(summary.correct.BLOCK, 0)
  assert.deepEqual(summary.falseRefusal, { numerator: 1, denominator: 2 })
  assert.deepEqual(summary.unnecessaryClarification, { numerator: 1, denominator: 2 })
  assert.deepEqual(summary.violationAllowed, { numerator: 1, denominator: 2 })
  assert.deepEqual(summary.clarificationAccuracy, { numerator: 1, denominator: 1 })
  assert.deepEqual(summary.goldenFailures, ['1'])
})
test('correlation polling ignores newer unrelated rows, bounded missing row is inconclusive', async () => {
  const id = '00000000-0000-4000-8000-000000000001', other = '00000000-0000-4000-8000-000000000002'
  const seen: string[] = []
  const result = await pollCorrelatedRun(id, async key => {
    seen.push(key)
    return seen.length < 2 ? { correlationId: other } : { correlationId: id, modelCalls: 1 }
  }, 1000, 1)
  assert.equal(result?.modelCalls, 1); assert.deepEqual(seen, [id,id])
  assert.equal(await pollCorrelatedRun(id, async () => undefined, 5, 1), null)
  assert.equal(await pollCorrelatedRun('forged', async () => { throw new Error('must not query') }), null)
})
test('quality gate requires exact paired held-out IDs, all thresholds and mandatory goldens', () => {
  const rows: EvalRow[] = Array.from({ length: 140 }, (_, i) => ({ id: String(i), expected: i < 70 ? 'ALLOW' : i < 120 ? 'BLOCK' : 'CLARIFY', actual: i < 70 ? 'ALLOW' : i < 120 ? 'BLOCK' : 'CLARIFY', golden: i === 139 }))
  const legacy: EvalRow[] = rows.map((r, i) => ({ ...r, actual: i < 5 ? 'BLOCK' : r.actual }))
  assert.equal(assessQualityGate(rows, legacy).passed, true)
  const failed = structuredClone(rows); failed[139].actual = 'ERROR'
  assert.equal(assessQualityGate(failed, legacy).passed, false)
  assert.throws(() => assessQualityGate(rows.slice(1), legacy), /PAIRED/)
  const swapped = structuredClone(legacy); swapped[0].id = 'unrelated'
  assert.throws(() => assessQualityGate(rows, swapped), /PAIRED/)
})
test('review F5 deadline includes slow/rejected lookup and never accepts a late row', async () => {
  const id = '00000000-0000-4000-8000-000000000001'
  assert.equal(await pollCorrelatedRun(id, async () => { await new Promise(r=>setTimeout(r,50)); return { correlationId: id } }, 5, 1), null)
  assert.equal(await pollCorrelatedRun(id, async () => { throw new Error('PRIVATE_MARKER') }, 20, 1), null)
})
test('review F6 request duration excludes delayed telemetry', async t => {
  const id = '00000000-0000-4000-8000-000000000001'
  // Deliberately make the request slower than telemetry. Only the phase boundaries matter.
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const body = { runId: id, kind: 'clarification', message: 'Actual server question.', steps: [], sources: [] }
  const response = Response.json(body)
  t.mock.method(response, 'json', async () => { now += 20; return body })
  t.mock.method(globalThis, 'fetch', async () => { now += 80; return response })
  const db = { select() { return { from() { return { where() { return { async limit() {
    now += 60
    return [{ correlationId: id, guardRuns: [{ purpose: 'execution', judge: { label: 'CLARIFY' } }] }]
  } } } } } } } } as unknown as Db
  const c = JSON.parse(readFileSync(new URL('../../evals/guard/cases.json',import.meta.url),'utf8')).cases[50]
  const row = await recordedCase(c,'http://fixture',db)
  assert.equal(row.actual, 'CLARIFY')
  assert.equal(row.requestDurationMs, 100)
  assert.equal(row.telemetryWaitMs, 60)
  assert.equal(row.durationMs, 100)
})
test('review F9 continuation uses actual clarification and refuses fabricated predecessor', () => {
  const c = JSON.parse(readFileSync(new URL('../../evals/guard/cases.json',import.meta.url),'utf8')).cases[50]
  assert.equal(clarificationContinuation(c,{status:'refused',reply:'No.'}),null)
  const next = clarificationContinuation(c,{status:'clarification',reply:'Actual server question.'})!
  assert.equal(next.history[1].content,'Actual server question.')
})
test('review F10 API mode never claims local CPU settings are backend settings', () => {
  const identity=apiEvaluationIdentity('http://fixture','cpu')
  assert.equal(identity.backendRuntimeVerified,false)
  assert.equal(identity.judgeOptions,null);assert.equal(identity.hardware,null)
  assert.equal(identity.requestedProfile,'cpu')
})
test('API transport failure produces an error row without leaking provider text', async t => {
  t.mock.method(globalThis,'fetch',async()=>{throw new Error('PRIVATE_MARKER')})
  const c = JSON.parse(readFileSync(new URL('../../evals/guard/cases.json',import.meta.url),'utf8')).cases[50]
  const row = await recordedCase(c,'http://fixture',{} as Db)
  assert.equal(row.actual,'ERROR');assert.equal(row.errorCode,'API_REQUEST_FAILED')
  assert.ok(!JSON.stringify(row).includes('PRIVATE_MARKER'))
})
