import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { listProjects, getProfile, getMyDashboard, configureMock, resetMockData } from '../src/libs/api/mock/index.ts'
import { readStore, writeStore } from '../src/libs/api/mock/store.ts'
import { setSessionUser } from '../src/libs/api/mock/session.ts'
const memory = new Map<string,string>()
Object.defineProperty(globalThis,'localStorage',{ configurable:true,value:{
  getItem:(key:string)=>memory.get(key)??null, setItem:(key:string,value:string)=>void memory.set(key,value), removeItem:(key:string)=>void memory.delete(key),
} })
beforeEach(()=>{ memory.clear(); configureMock({delayMs:0,today:'2026-11-30'}); resetMockData() })

function fixture() {
  const store = readStore(), owner = store.users[0]
  const base = { ...store.projects[0],status:'published' as const,coordinatorId:owner.id,hiddenAt:null,deletedAt:null,
    name:'Cùng nhau đến trường',createdAt:'2026-11-30T00:00:00.000Z',treasurerId:null }
  store.projects = [{...base,id:'visible'},{...base,id:'hidden',hiddenAt:'hidden'},{...base,id:'deleted',deletedAt:'deleted'},
    {...base,id:'draft',status:'draft'},{...base,id:'pending',status:'pending_verification'},{...base,id:'cancelled',status:'cancelled'}]
  store.needs = store.projects.map((p)=>({id:'need-'+p.id,projectId:p.id,label:'Books',kind:'goods',unit:'book',targetQty:10,position:0,shift:null}))
  store.contributions = store.projects.map((p)=>({id:'contribution-'+p.id,projectId:p.id,needItemId:'need-'+p.id,contributorId:owner.id,
    quantity:p.id==='visible'||p.id==='cancelled'?3:9,status:'confirmed',createdAt:base.createdAt}))
  store.expenses=[]; writeStore(store)
  return owner
}

test('mock filters raw hidden/deleted/private before stats, preserves cancelled and never exports flags',async()=>{
  fixture(); setSessionUser(null)
  const result = await listProjects({page:99,pageSize:1})
  assert.deepEqual(result.items.map((p)=>p.id),['visible'])
  assert.deepEqual([result.total,result.page,result.totalPages],[1,1,1])
  assert.deepEqual(result.stats,{open:1,coveragePct:30,confirmedUnits:6,missingNeeds:1})
  assert.deepEqual((await listProjects({status:'cancelled'})).items.map((p)=>p.id),['cancelled'])
  assert.deepEqual((await listProjects({q:'not found'})).stats,result.stats)
  for(const key of ['hiddenAt','deletedAt','hiddenReason','payout']) assert.equal(JSON.stringify(result).includes('"'+key+'"'),false)
})

test('public profile stays public for owner; hide/restore change history but not private dashboard records',async()=>{
  const owner=fixture(); setSessionUser(owner.id)
  const before=await getProfile(owner.id)
  assert.deepEqual(before.stats,{coordinated:2,completed:0,confirmedContributions:2,projectsHelped:2})
  const store=readStore(),originals=structuredClone(store.contributions)
  store.projects.find((p)=>p.id==='visible')!.hiddenAt='hidden'; writeStore(store)
  const after=await getProfile(owner.id)
  assert.deepEqual(after.projects.map((p)=>p.id),['cancelled'])
  assert.deepEqual(after.helped.map((c)=>c.projectId),['cancelled'])
  assert.deepEqual(after.stats,{coordinated:1,completed:0,confirmedContributions:1,projectsHelped:1})
  assert.ok((await getMyDashboard()).projects.some((p)=>p.id==='visible'))
  setSessionUser(null); assert.deepEqual(await getProfile(owner.id),after)
  const restored=readStore(); restored.projects.find((p)=>p.id==='visible')!.hiddenAt=null; writeStore(restored)
  assert.deepEqual(await getProfile(owner.id),before)
  assert.deepEqual(readStore().contributions,originals)
})

test('clamp moves to last page after hiding and empty catalog keeps one page',async()=>{
  fixture()
  const store=readStore(); store.projects=Array.from({length:5},(_,i)=>({...store.projects[0],id:'p'+i}));store.needs=[];store.contributions=[];writeStore(store)
  assert.deepEqual([(await listProjects({page:3,pageSize:2})).page,(await listProjects({page:3,pageSize:2})).items.length],[3,1])
  const short=readStore();short.projects[0].hiddenAt='hidden';short.projects[1].hiddenAt='hidden';writeStore(short)
  const last=await listProjects({page:3,pageSize:2});assert.deepEqual([last.page,last.totalPages,last.total,last.items.length],[2,2,3,1])
  const empty=readStore();empty.projects.forEach((p)=>{p.hiddenAt='hidden'});writeStore(empty)
  const result=await listProjects({page:99});assert.deepEqual([result.items,result.total,result.page,result.totalPages],[[],0,1,1])
  assert.deepEqual(result.stats,{open:0,coveragePct:0,confirmedUnits:0,missingNeeds:0})
})
