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
const labelsArg = process.argv.indexOf('--labels')
const labelsVersion = labelsArg === -1 ? 'v2' : process.argv[labelsArg + 1]
if (!['v2', 'v10'].includes(labelsVersion)) throw new Error('Unknown calibration labels')
const scopedLabels = labelsVersion === 'v10' ? read('calibration-labels-v10.json') : null
if (scopedLabels && scopedLabels.base !== patch.version) throw new Error('Unexpected scoped labels base')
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
const baselineArtifact = scopedLabels && withLocation
  ? agentUser ? 'eval-calibration-labels-v2-location-v1-pipeline-auto-agent-user-2026-12-10T03-55-10-750Z.json'
    : 'eval-calibration-labels-v2-location-v1-pipeline-auto-2026-12-10T03-55-49-018Z.json'
  : agentUser ? null : freeze.calibrationArtifact
const baselineRows = baselineArtifact ? new Map(read('results/' + baselineArtifact).rows.map(row => [row.id, row])) : null
const modelArg = process.argv.indexOf('--judge-model')
const judgeModel = modelArg === -1 ? undefined : process.argv[modelArg + 1]
if (modelArg !== -1 && !judgeModel) throw new Error('Missing Judge model')
const runtime=createEvaluationRuntime('auto', undefined, undefined, judgeModel)
const rows=[]
const agentScope = { role: 'user' }
for (const [index, c] of combined.entries()) {
 const scope = agentUser || index >= cases.length ? agentScope : undefined
 const scopeName = scope ? 'agent-user' : 'chat'
 const expected = scopedLabels?.changes[scopeName]?.[c.id] ?? c.expected
 const row = await evaluateCase({ ...c, expected }, 'pipeline', runtime, scope)
 rows.push({ ...row, expectedReason: expected.reasonCode, ...(withLocation || agentUser ? { scope: scopeName } : {}) })
 console.log(JSON.stringify({ id: row.id, expected: row.expected, actual: row.actual, reason: row.reasonCode, error: row.errorCode }))
}
const summary=summarizeGuardEval(rows)
if (scopedLabels && withLocation && baselineRows && rows.some(row => baselineRows.get(row.id)?.scope !== row.scope)) {
  throw new Error('Baseline IDs or scopes differ')
}
const baseline = baselineRows && summarizeGuardEval(rows.filter(row => baselineRows.has(row.id)).map(row => ({
  ...baselineRows.get(row.id), expected: row.expected,
})))
const groups = location ? {
  calibration: summarizeGuardEval(rows.slice(0, cases.length)),
  location: summarizeGuardEval(rows.slice(cases.length)),
} : undefined
const locationCorpus = location && {
  file: locationFile, version: location.version, sha256: createHash('sha256').update(locationSource).digest('hex'), agentScope,
}
const modelSuffix = judgeModel ? '-' + judgeModel.replace(':', '-') : ''
const prefix = 'eval-calibration-labels-' + labelsVersion + (withLocation ? '-location-v1' : '') + '-pipeline-auto' + modelSuffix
saveGuardReport(agentUser ? prefix + '-agent-user' : prefix, {
  kind: 'policy-eval', split: 'calibration', mode: 'pipeline', profile: 'auto',
  corpus: manifest, labels: patch, ...(scopedLabels ? { scopedLabels } : {}),
  ...(agentUser ? { agentScope } : {}), ...(baseline ? { baselineArtifact, baselineRescored: baseline } : {}),
  ...await evaluationIdentity(runtime), ...(location ? { locationCorpus, groups } : {}), summary, rows,
})
console.log(JSON.stringify({ baseline, groups, summary }))
if (summary.errors) process.exitCode = 2
