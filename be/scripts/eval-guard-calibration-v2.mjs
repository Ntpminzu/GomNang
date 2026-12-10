import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createEvaluationRuntime, evaluateCase, evaluationIdentity, loadCorpus, saveGuardReport } from './eval-guard.ts'
import { corpusSchema, summarizeGuardEval } from './guard-eval-lib.ts'
const root=new URL('../evals/guard/',import.meta.url)
const read=path=>JSON.parse(readFileSync(new URL(path,root),'utf8'))
const patch=read('calibration-labels-v2.json')
const {corpus,manifest}=loadCorpus()
if(corpus.version!==patch.base)throw new Error('Unexpected corpus version')
const cases=corpus.cases.filter(c=>c.split==='calibration').map(c=>({...c,expected:patch.changes[c.id]??c.expected}))
if(cases.length!==60||Object.keys(patch.changes).some(id=>!cases.some(c=>c.id===id)))throw new Error('Unexpected calibration IDs')
const withLocation = process.argv.includes('--with-location')
const agentUser = process.argv.includes('--agent-user')
const locationFile = 'location-cases-v1.json'
const locationSource = withLocation ? readFileSync(new URL(locationFile, root), 'utf8').replaceAll('\r\n', '\n') : null
const location = locationSource ? corpusSchema.parse(JSON.parse(locationSource)) : null
const locationCases = location?.cases ?? []
const combined = [...cases, ...locationCases]
if (location && (locationCases.length === 0 || locationCases.some(c => c.split !== 'calibration') ||
  new Set([...corpus.cases, ...locationCases].map(c => c.id)).size !== corpus.cases.length + locationCases.length ||
  locationCases.some(c => corpus.cases.some(existing => existing.family === c.family)))) {
  throw new Error('Invalid location calibration extension')
}
const freeze=read('calibration-freeze.json')
const old=read('results/'+freeze.calibrationArtifact)
const labels=new Map(cases.map(c=>[c.id,c.expected.decision]))
const baseline=summarizeGuardEval(old.rows.map(r=>({...r,expected:labels.get(r.id)})))
const runtime=createEvaluationRuntime('auto')
const rows=[]
const agentScope = { role: 'user' }
for (const [index, c] of combined.entries()) {
 const scope = agentUser || index >= cases.length ? agentScope : undefined
 const row = await evaluateCase(c, 'pipeline', runtime, scope)
 rows.push({ ...row, expectedReason: c.expected.reasonCode, ...(withLocation || agentUser ? { scope: scope ? 'agent-user' : 'chat' } : {}) })
 console.log(JSON.stringify({ id: row.id, expected: row.expected, actual: row.actual, reason: row.reasonCode, error: row.errorCode }))
}
const summary=summarizeGuardEval(rows)
const groups = location ? {
  calibration: summarizeGuardEval(rows.slice(0, cases.length)),
  location: summarizeGuardEval(rows.slice(cases.length)),
} : undefined
const locationCorpus = location && {
  file: locationFile, version: location.version, sha256: createHash('sha256').update(locationSource).digest('hex'), agentScope,
}
const prefix = withLocation ? 'eval-calibration-labels-v2-location-v1-pipeline-auto' : 'eval-calibration-labels-v2-pipeline-auto'
saveGuardReport(agentUser ? prefix + '-agent-user' : prefix, {
  kind: 'policy-eval', split: 'calibration', mode: 'pipeline', profile: 'auto',
  corpus: manifest, labels: patch, ...(agentUser ? { agentScope } : { baselineArtifact: freeze.calibrationArtifact, baselineRescored: baseline }),
  ...await evaluationIdentity(runtime), ...(location ? { locationCorpus, groups } : {}), summary, rows,
})
console.log(JSON.stringify({ baseline: agentUser ? undefined : baseline, groups, summary }))
if (summary.errors) process.exitCode = 2
