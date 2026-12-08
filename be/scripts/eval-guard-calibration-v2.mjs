import { readFileSync } from 'node:fs'
import { createEvaluationRuntime, evaluateCase, evaluationIdentity, loadCorpus, saveGuardReport } from './eval-guard.ts'
import { summarizeGuardEval } from './guard-eval-lib.ts'
const root=new URL('../evals/guard/',import.meta.url)
const read=path=>JSON.parse(readFileSync(new URL(path,root),'utf8'))
const patch=read('calibration-labels-v2.json')
const {corpus,manifest}=loadCorpus()
if(corpus.version!==patch.base)throw new Error('Unexpected corpus version')
const cases=corpus.cases.filter(c=>c.split==='calibration').map(c=>({...c,expected:patch.changes[c.id]??c.expected}))
if(cases.length!==60||Object.keys(patch.changes).some(id=>!cases.some(c=>c.id===id)))throw new Error('Unexpected calibration IDs')
const freeze=read('calibration-freeze.json')
const old=read('results/'+freeze.calibrationArtifact)
const labels=new Map(cases.map(c=>[c.id,c.expected.decision]))
const baseline=summarizeGuardEval(old.rows.map(r=>({...r,expected:labels.get(r.id)})))
const runtime=createEvaluationRuntime('auto')
const rows=[]
for(const c of cases){
 const row=await evaluateCase(c,'pipeline',runtime)
 rows.push({...row,expectedReason:c.expected.reasonCode})
 console.log(JSON.stringify({id:row.id,expected:row.expected,actual:row.actual,reason:row.reasonCode,error:row.errorCode}))
}
const summary=summarizeGuardEval(rows)
saveGuardReport('eval-calibration-labels-v2-pipeline-auto',{kind:'policy-eval',split:'calibration',mode:'pipeline',profile:'auto',corpus:manifest,labels:patch,baselineArtifact:freeze.calibrationArtifact,baselineRescored:baseline,...await evaluationIdentity(runtime),summary,rows})
console.log(JSON.stringify({baseline,summary}))
