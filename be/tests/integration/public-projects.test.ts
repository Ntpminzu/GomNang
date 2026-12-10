import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { contributions, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import * as dashboardRepository from '../../src/modules/dashboard/dashboard.repository.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'
process.env.LOG_SILENT = '1'

test('SCRUM-18/15 public catalog/profile conditions, global stats and page clamping', async (t) => {
  const { db, close } = await openDb(null)
  const server = createApp({ db, secret: new TextEncoder().encode('scrum1815-test-secret-more-than-32-characters'), devLoginEnabled: true,
    today: () => '2026-11-30', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder, chatModel: { name: 'fixture', client: { async complete() { return fixtureCompletion('ok') } } },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call(method: string, path: string, token?: string, input?: unknown) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: input === undefined ? undefined : JSON.stringify(input) })
    return { status: res.status, body: await res.json() as any, cache: res.headers.get('cache-control') }
  }
  async function account(name: string, role: 'user' | 'verifier' | 'admin' = 'user') {
    const res = await call('POST','/api/auth/register',undefined,{ name, email: `${name}@private.example.test`, phone: '0901234567', password: 'fixture-only-password', confirmPassword: 'fixture-only-password' })
    assert.equal(res.status,201)
    await db.update(users).set({ role }).where(eq(users.id,res.body.user.id))
    return res.body as { token: string; user: { id: string } }
  }
  const owner = await account('Owner'), donor = await account('Donor'), verifier = await account('Verifier','verifier'), admin = await account('Admin','admin')
  const makeProject = async (key: string, over: Partial<typeof projects.$inferInsert> = {}) => (await db.insert(projects).values({
    name: 'Cùng nhau ' + key, goal: 'Give 100 books', beneficiaryGroup: 'Trẻ em', location: 'Phường Thủ Đức',
    startDate: '2027-01-01', endDate: '2027-01-30', status: 'published', coordinatorId: owner.user.id,
    createdAt: new Date('2026-11-01T00:00:00.000Z'), payout: { bankCode: 'VCB', accountName: 'PRIVATE_PAYOUT', accountNumber: '00123456789' }, ...over,
  }).returning())[0]
  const a = await makeProject('Ánh sáng', {
    name: 'Ánh sáng học đường', startDate: '2027-01-01', wardCode: '26824', addressDetail: 'Cổng trường',
    location: 'Cổng trường, Phường Thủ Đức, Thành phố Hồ Chí Minh',
  })
  const b = await makeProject('B', { status: 'in_progress', location: 'Xã Bình An', startDate: '2027-01-02', createdAt: new Date('2026-11-02') })
  const c = await makeProject('Completed', { status: 'completed', beneficiaryGroup: 'Người cao tuổi', startDate: '2026-01-01' })
  const cancelled = await makeProject('Cancelled', { status: 'cancelled', startDate: '2026-01-01' })
  const latest = await makeProject('Latest', { startDate: '2027-01-03', createdAt: new Date('2026-11-03') })
  const draft = await makeProject('PRIVATE_DRAFT', { status: 'draft' })
  const pending = await makeProject('PRIVATE_PENDING', { status: 'pending_verification' })
  const hidden = await makeProject('PRIVATE_HIDDEN', { hiddenAt: new Date(), hiddenBy: admin.user.id, hiddenReason: 'PRIVATE_HIDDEN_REASON' })
  const deleted = await makeProject('PRIVATE_DELETED', { deletedAt: new Date() })
  const visibleIds = [a.id,b.id,c.id,cancelled.id,latest.id]
  const addNeed = async (projectId: string, kind: typeof needItems.$inferInsert.kind, qty: number, position = 0) =>
    (await db.insert(needItems).values({ projectId, label: kind, kind, unit: kind === 'money' ? 'VND' : 'unit', targetQty: qty, position }).returning())[0]
  const na = await addNeed(a.id,'goods',10)
  await addNeed(a.id,'skill',10,1); await addNeed(a.id,'venue',10,2)
  const nb = await addNeed(b.id,'money',20), nc = await addNeed(c.id,'goods',20), nx = await addNeed(cancelled.id,'goods',20)
  await addNeed(latest.id,'labor',10)
  const contribute = async (projectId: string, needItemId: string, quantity: number, status: typeof contributions.$inferInsert.status = 'confirmed') =>
    db.insert(contributions).values({ projectId,needItemId,contributorId:donor.user.id,quantity,status })
  await contribute(a.id,na.id,2); await contribute(a.id,na.id,3); await contribute(a.id,na.id,1,'committed'); await contribute(a.id,na.id,1,'delivered')
  await contribute(b.id,nb.id,4); await contribute(c.id,nc.id,7); await contribute(cancelled.id,nx.id,11)
  for (const p of [draft,pending,hidden,deleted]) {
    const need = await addNeed(p.id,'money',1000); await contribute(p.id,need.id,800)
  }
  const expectedStats = { open:3, coveragePct:18, confirmedUnits:27, missingNeeds:5 }
  const list = async (query = '', token?: string) => call('GET','/api/projects' + (query ? '?' + query : ''),token)
  const profile = async (id: string, token?: string) => call('GET',`/api/users/${id}/profile`,token)
  function noPrivate(value: unknown) {
    const text = JSON.stringify(value)
    for (const secret of ['PRIVATE_','private.example.test','0901234567','fixture-only-password']) assert.equal(text.includes(secret),false,secret)
    const visit = (data: any) => { if (!data || typeof data !== 'object') return
      for (const [key,v] of Object.entries(data)) { assert.equal(['email','phone','passwordHash','token','session','oauthIdentities','payout','hiddenAt','hiddenBy','hiddenReason','deletedAt','latestAssessment','auditLog'].includes(key),false,key); visit(v) }
    }; visit(value)
  }
  await t.test('public source is filtered in SQL before loading profile children', async () => {
    const src = await dashboardRepository.sourceForPublicProfile(db,owner.user.id)
    assert.deepEqual(src.projects.map((p) => p.id).sort(),visibleIds.slice().sort())
    assert.equal('expenses' in src,false)
    assert.ok(src.needs.every((n) => visibleIds.includes(n.projectId)))
    assert.ok(src.contributions.every((v) => visibleIds.includes(v.projectId)))
  })
  await t.test('catalog source, each search field/kind/status/sort, global stats and identity are consistent', async () => {
    const before = await list()
    assert.equal(before.status,200); assert.equal(before.cache,'no-store'); noPrivate(before.body)
    assert.deepEqual(before.body.stats,expectedStats)
    assert.deepEqual(before.body.items.map((p: any) => p.id),[a.id,b.id,latest.id,c.id])
    assert.deepEqual(before.body.items[0].address, {
      provinceCode: '79', provinceName: 'Thành phố Hồ Chí Minh', wardCode: '26824', wardName: 'Phường Thủ Đức', detail: 'Cổng trường',
    })
    assert.equal(before.body.items[1].address, null)
    assert.equal(before.body.items[1].location, 'Xã Bình An')
    for (const [q,ids] of [['q=anh%20sang',[a.id]],['q=BINH%20AN',[b.id]],['q=cao%20tuoi',[c.id]],['q=PRIVATE_',[]]] as const) {
      const r = await list(q); assert.deepEqual(r.body.items.map((p: any) => p.id),ids); assert.deepEqual(r.body.stats,expectedStats)
    }
    for (const [kind,ids] of [['money',[b.id]],['skill',[a.id]],['venue',[a.id]],['labor',[latest.id]],['goods',[a.id,c.id]]] as const)
      assert.deepEqual((await list('kind='+kind)).body.items.map((p: any) => p.id),ids)
    for (const status of ['draft','pending_verification','published','in_progress','completed','cancelled']) {
      const r = await list('status='+status)
      assert.equal(r.body.total,{ draft:0,pending_verification:0,published:2,in_progress:1,completed:1,cancelled:1 }[status as 'draft'])
      assert.deepEqual(r.body.stats,expectedStats); noPrivate(r.body)
    }
    for (const [sort,ids] of [['soon',[a.id,b.id,latest.id,c.id]],['newest',[latest.id,b.id,a.id,c.id]],['needed',[latest.id,b.id,a.id,c.id]]] as const)
      assert.deepEqual((await list('sort='+sort)).body.items.map((p: any) => p.id),ids)
    const p1 = (await list('pageSize=2&page=1')).body, p2 = (await list('pageSize=2&page=2')).body
    assert.deepEqual([...p1.items,...p2.items].map((p: any) => p.id),[a.id,b.id,latest.id,c.id])
    const last = (await list('pageSize=2&page=99')).body
    assert.deepEqual([last.total,last.page,last.totalPages],[4,2,2])
    const empty = (await list('q=not-found&page=99')).body
    assert.deepEqual([empty.items,empty.total,empty.page,empty.totalPages],[[],0,1,1]); assert.deepEqual(empty.stats,expectedStats)
    for (const token of [owner.token,donor.token,verifier.token,admin.token]) assert.deepEqual((await list('',token)).body,before.body)
  })
  await t.test('public profile whitelist and every count exclude private/hidden/deleted, even for owner/admin', async () => {
    const own = await profile(owner.user.id), helped = await profile(donor.user.id)
    assert.deepEqual(own.body.stats,{ coordinated:5,completed:1,confirmedContributions:0,projectsHelped:0 })
    assert.deepEqual(helped.body.stats,{ coordinated:0,completed:0,confirmedContributions:5,projectsHelped:4 })
    assert.deepEqual(own.body.projects.map((p: any) => p.id).sort(),visibleIds.slice().sort())
    assert.equal(helped.body.helped.length,5)
    for (const r of [own,helped]) { assert.equal(r.status,200); assert.equal(r.cache,'no-store'); noPrivate(r.body)
      assert.deepEqual(Object.keys(r.body).sort(),['bio','helped','id','identityVerified','name','projects','role','stats']) }
    for (const token of [owner.token,donor.token,verifier.token,admin.token]) {
      assert.deepEqual((await profile(owner.user.id,token)).body,own.body)
      assert.deepEqual((await profile(donor.user.id,token)).body,helped.body)
    }
    const patched = await call('PATCH','/api/me/profile',owner.token,{ bio:'Public bio' })
    assert.equal(patched.status,200); noPrivate(patched.body); assert.deepEqual(patched.body.stats,own.body.stats)
    assert.deepEqual((await profile(verifier.user.id)).body.stats,{ coordinated:0,completed:0,confirmedContributions:0,projectsHelped:0 })
  })
  await t.test('hide/restore changes counts/page/profile while retaining private dashboard and original contributions', async () => {
    const originals = await db.select().from(contributions)
    const savedUsers = await db.select().from(users)
    const moderate = (id: string, operation: string) => call('POST',`/api/admin/projects/${id}/${operation}`,admin.token,{ reason:'Moderation fixture for public views.' })
    assert.equal((await moderate(a.id,'hide')).status,200)
    assert.equal((await moderate(latest.id,'hide')).status,200)
    const r = (await list('pageSize=2&page=2')).body
    assert.deepEqual([r.total,r.page,r.totalPages],[2,1,1])
    assert.deepEqual(r.stats,{ open:1,coveragePct:20,confirmedUnits:22,missingNeeds:1 })
    assert.deepEqual((await profile(donor.user.id)).body.stats,{ coordinated:0,completed:0,confirmedContributions:3,projectsHelped:3 })
    for (const sort of ['soon','newest','needed']) assert.equal((await list('q=anh%20sang&sort='+sort)).body.total,0)
    assert.equal((await call('GET',`/api/projects/${a.id}`,owner.token)).status,200)
    assert.ok((await call('GET','/api/me/dashboard',owner.token)).body.projects.some((p: any) => p.id === a.id))
    for (const p of [b,c,cancelled]) assert.equal((await moderate(p.id,'hide')).status,200)
    const none = (await list('page=999')).body
    assert.deepEqual([none.items,none.total,none.page,none.totalPages],[[],0,1,1])
    assert.deepEqual(none.stats,{ open:0,coveragePct:0,confirmedUnits:0,missingNeeds:0 })
    assert.deepEqual((await profile(donor.user.id)).body.helped,[])
    assert.deepEqual((await profile(owner.user.id)).body.stats,{ coordinated:0,completed:0,confirmedContributions:0,projectsHelped:0 })
    assert.equal((await list('status=cancelled')).body.total,0)
    for (const p of [a,b,c,cancelled,latest]) assert.equal((await moderate(p.id,'restore')).status,200)
    for (const p of [draft,pending]) { assert.equal((await moderate(p.id,'hide')).status,200); assert.equal((await moderate(p.id,'restore')).status,200) }
    assert.deepEqual((await list()).body.stats,expectedStats)
    assert.equal((await list('status=cancelled')).body.items[0].id,cancelled.id)
    assert.deepEqual(await db.select().from(contributions),originals)
    assert.deepEqual(await db.select().from(users),savedUsers)
  })
  await t.test('query limits, unknown-field compatibility and profile errors retain existing contract', async () => {
    for (const q of ['page=0','page=10001','pageSize=0','pageSize=49','sort=invalid','kind=volunteer','status=invalid','q='+ 'x'.repeat(101),'q=a&q=b','page=1&page=2'])
      assert.equal((await list(q)).status,400,q)
    for (const q of ['pageSize=1','pageSize=48','unknown=ignored']) assert.equal((await list(q)).status,200,q)
    assert.equal((await profile('not-a-uuid')).status,404)
    assert.equal((await profile('00000000-0000-4000-8000-000000000001')).body.error.code,'USER_NOT_FOUND')
  })
})
