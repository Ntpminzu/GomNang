import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { eq, sql } from 'drizzle-orm'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { adminActions, contributions, expenses, files, needItems, projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'
import { assessProject } from '@gomnang/domain/assess.ts'
import { insertAssessment } from '../../src/modules/verification/verification.repository.ts'
import * as projectsRepository from '../../src/modules/projects/projects.repository.ts'
import * as usersRepository from '../../src/modules/users/users.repository.ts'
import * as auditRepository from '../../src/infrastructure/audit/audit.repository.ts'
import { getProject } from '../../src/modules/projects/projects.service.ts'

test('SCRUM-71/69 HTTP moderation and append-only history', async (t) => {
  const { db, close } = await openDb(null)
  const config = { db, secret: new TextEncoder().encode('moderation-test-secret-at-least-32-characters'),
    devLoginEnabled: true, today: () => '2026-11-30', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: { async complete() { return fixtureCompletion('ok') } } } }
  const app = createApp(config)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call(method: string, path: string, token?: string, body?: unknown) {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, cache: res.headers.get('cache-control'), body: await res.json() as any }
  }
  async function account(name: string, role: 'user' | 'admin' | 'verifier' = 'user') {
    const result = await call('POST', '/api/auth/register', undefined, { name, email: `${name}@example.test`,
      phone: '0901234567', password: 'test-password', confirmPassword: 'test-password' })
    assert.equal(result.status, 201)
    await db.update(users).set({ role }).where(eq(users.id, result.body.user.id))
    return result.body
  }
  const owner = await account('Owner'), admin = await account('Admin', 'admin'), verifier = await account('Verifier', 'verifier')
  const [project] = await db.insert(projects).values({ name: 'Nắng đến trường', goal: 'Mang sách đến trường',
    beneficiaryGroup: 'Trẻ em', location: 'Hồ Chí Minh', startDate: '2027-01-01', endDate: '2027-01-02',
    coordinatorId: owner.user.id, status: 'published' }).returning()
  await t.test('SCRUM-65/67: safe list, lock revokes old session, unlock needs login', async () => {
    const base = '/api/admin/users'
    const target = await account('LockTarget')
    const url = `${base}/${target.user.id}`
    const reason = 'Kiểm tra trạng thái tài khoản mẫu.'
    assert.equal((await call('GET', base, owner.token)).status, 403)
    const list = await call('GET', `${base}?q=LockTarget&role=user&pageSize=1`, admin.token)
    assert.deepEqual(Object.keys(list.body.items[0]).sort(), ['createdAt', 'displayName', 'email', 'id', 'role', 'status'])
    assert.equal(list.body.total, 1)
    assert.equal((await call('POST', `${base}/${admin.user.id}/lock`, admin.token, { reason })).body.error.code, 'CANNOT_LOCK_SELF')
    assert.equal((await call('POST', `${url}/lock`, admin.token, { reason })).body.status, 'locked')
    assert.equal((await call('GET', '/api/auth/me', target.token)).body.error.code, 'ACCOUNT_LOCKED')
    const credentials = { email: 'locktarget@example.test', password: 'test-password' }
    assert.equal((await call('POST', '/api/auth/login', undefined, credentials)).body.error.code, 'ACCOUNT_LOCKED')
    assert.equal((await call('POST', `${url}/unlock`, admin.token, { reason })).body.status, 'active')
    assert.equal((await call('GET', '/api/auth/me', target.token)).status, 401)
    assert.equal((await call('POST', '/api/auth/login', undefined, credentials)).status, 200)
    const detail = await call('GET', url, admin.token)
    assert.deepEqual(detail.body.lockHistory.map((entry: { action: string }) => entry.action), ['user_unlocked', 'user_locked'])
  })
  await t.test('SCRUM-73/81: report privacy, duplicate rejection and admin resolution', async () => {
    const reporter = await account('Reporter')
    const [reported] = await db.insert(projects).values({ name: 'Dự án được báo cáo', goal: 'Mang sách đến trường',
      beneficiaryGroup: 'Trẻ em', location: 'Hồ Chí Minh', startDate: '2027-01-01', endDate: '2027-01-02',
      coordinatorId: owner.user.id, status: 'published' }).returning()
    const reportPath = `/api/projects/${reported.id}/reports`
    const input = { category: 'thong_tin_sai', description: 'Thông tin cần xác minh lại.' }
    assert.equal((await call('POST', reportPath, owner.token, input)).body.error.code, 'SELF_REPORT')
    const report = await call('POST', reportPath, reporter.token, input)
    assert.equal(report.status, 201)
    assert.equal(report.cache, 'no-store')
    assert.equal((await call('POST', reportPath, reporter.token, input)).body.error.code, 'OPEN_REPORT_EXISTS')
    assert.equal((await call('GET', '/api/me/reports', owner.token)).body.total, 0)
    assert.equal((await call('GET', '/api/admin/reports', reporter.token)).status, 403)
    assert.equal((await call('PATCH', `/api/admin/reports/${report.body.id}`, admin.token, { action: 'dismiss', reason: 'Không đủ căn cứ để ẩn dự án.' })).status, 200)
    assert.equal((await call('GET', '/api/me/reports', reporter.token)).body.items[0].status, 'dismissed')
    const second = await call('POST', reportPath, reporter.token, { ...input, category: 'lua_dao' })
    assert.equal((await call('GET', '/api/admin/reports?status=pending&category=lua_dao', admin.token)).body.total, 1)
    const resolved = await call('PATCH', `/api/admin/reports/${second.body.id}`, admin.token, { action: 'hide_project', reason: 'Dự án cần ẩn để xác minh lại.' })
    assert.deepEqual(resolved.body, { id: second.body.id, projectId: reported.id, status: 'resolved' })
    assert.equal((await call('GET', `/api/projects/${reported.id}`, reporter.token)).status, 404)
    assert.equal((await call('PATCH', `/api/admin/reports/${second.body.id}`, admin.token, { action: 'dismiss', reason: 'Báo cáo đã xử lý trước đó.' })).body.error.code, 'REPORT_ALREADY_RESOLVED')
  })
  const path = `/api/admin/projects/${project.id}`
  const reason = 'Hồ sơ cần được kiểm tra lại.'
  await t.test('stored duplicate assessments stop exposing references to hidden projects', async () => {
    const [other] = await db.insert(projects).values({ ...project, id: undefined, name: project.name + ' lần hai' }).returning()
    await insertAssessment(db, other.id, assessProject(other, [{ id: project.id, name: project.name }]))
    assert.ok(JSON.stringify((await call('GET', `/api/projects/${other.id}`, owner.token)).body.latestAssessment).includes(project.id))
    assert.equal((await call('POST', path + '/hide', admin.token, { reason })).status, 200)
    try {
      const detail = (await call('GET', `/api/projects/${other.id}`, owner.token)).body
      assert.equal(JSON.stringify(detail.latestAssessment).includes(project.id), false)
      assert.equal(detail.latestAssessment.signals.some((s: any) => s.message.includes(project.name + '"')), false)
      await db.update(projects).set({ status: 'pending_verification' }).where(eq(projects.id, other.id))
      const queue = (await call('GET', '/api/verification-queue', verifier.token)).body
      assert.equal(JSON.stringify(queue.find((p: any) => p.id === other.id).latestAssessment).includes(project.id), false)
    } finally {
      await call('POST', path + '/restore', admin.token, { reason })
      await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, other.id))
    }
  })
  await t.test('admin endpoints enforce roles and strict queries', async () => {
    assert.equal((await call('GET', '/api/admin/actions')).status, 401)
    assert.equal((await call('GET', '/api/admin/actions', owner.token)).status, 403)
    assert.equal((await call('GET', '/api/admin/actions', admin.token)).status, 200)
    for (const query of ['hidden=yes', 'page=0', 'page=1&page=2', 'extra=true'])
      assert.equal((await call('GET', `/api/admin/projects?${query}`, admin.token)).status, 400)
    assert.equal((await call('GET', '/api/admin/actions?from=2026-11-30', admin.token)).status, 400)
    assert.equal((await call('GET', '/api/admin/projects?q=nang%20den%20truong', admin.token)).body.total, 1)
    assert.equal((await call('GET', '/api/admin/projects?page=999', admin.token)).body.items.length, 0)
  })
  await t.test('hide keeps lifecycle, atomically logs once and changes read permissions', async () => {
    assert.equal((await call('POST', path + '/hide', admin.token, { reason: 'short' })).status, 400)
    const results = await Promise.all([call('POST', path + '/hide', admin.token, { reason }), call('POST', path + '/hide', admin.token, { reason })])
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
    assert.equal(results.find((r) => r.status === 200)!.body.status, 'published')
    for (const token of [undefined, verifier.token]) assert.equal((await call('GET', `/api/projects/${project.id}`, token)).status, 404)
    assert.equal((await call('GET', `/api/projects/${project.id}`, owner.token)).body.moderation.reason, reason)
    const detail = await call('GET', path, admin.token)
    assert.equal(detail.status, 200)
    assert.equal(detail.body.pendingMoneyCount, 0)
    assert.equal((await call('GET', `/api/users/${owner.user.id}/profile`)).body.projects.length, 0)
    const logs = (await call('GET', `/api/admin/actions?targetId=${project.id}&targetType=project`, admin.token)).body
    assert.equal(logs.items.filter((l: any) => l.action === 'project_hidden').length, 2)
    assert.equal(logs.items[0].action, 'project_hidden')
    assert.equal(logs.items[0].actor.name, 'Admin')
    assert.equal(logs.items[0].before.moderation, null)
    assert.equal(logs.items[0].after.moderation.reason, reason)
    assert.equal((await call('POST', `/api/projects/${project.id}/start`, owner.token)).body.error.code, 'PROJECT_HIDDEN')
  })
  await t.test('append-only triggers reject every mutation', async () => {
    for (const statement of ['UPDATE admin_actions SET reason = reason', 'DELETE FROM admin_actions', 'TRUNCATE admin_actions'])
      await assert.rejects(() => db.execute(sql.raw(statement)), (error: any) => /append-only/.test(error.cause?.message ?? error.message))
  })
  await t.test('restore preserves lifecycle and snapshots survive rename', async () => {
    await db.update(users).set({ displayName: 'Renamed admin' }).where(eq(users.id, admin.user.id))
    const result = await call('POST', path + '/restore', admin.token, { reason: 'Đã kiểm tra đủ thông tin.' })
    assert.equal(result.status, 200)
    assert.equal(result.body.status, 'published')
    assert.equal(result.body.moderation, null)
    assert.equal((await call('POST', path + '/restore', admin.token, { reason })).status, 409)
    assert.equal((await call('GET', `/api/projects/${project.id}`)).status, 200)
    const logs = (await call('GET', `/api/admin/actions?targetId=${project.id}`, admin.token)).body
    assert.equal(logs.total, 4)
    assert.equal(logs.items.find((l: any) => l.action === 'project_hidden').actor.name, 'Admin')
    assert.equal((await call('GET', '/api/admin/projects?hidden=false', admin.token)).body.total, 1)
  })
  await t.test('action date filter includes entire Vietnam days and uses stable pagination', async () => {
    const ids = ['00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000093']
    for (const [i, at] of ['2026-01-01T16:59:59.999Z', '2026-01-01T17:00:00.000Z', '2026-01-02T16:59:59.999Z'].entries()) {
      await db.insert(adminActions).values({ id: ids[i], action: 'project_hidden', actorId: admin.user.id, actorName: 'Admin',
        targetType: 'project', targetId: project.id, targetName: project.name, reason: 'Date boundary fixture', before: null, after: null, at: new Date(at) })
    }
    const result = (await call('GET', `/api/admin/actions?targetId=${project.id}&from=2026-01-02&to=2026-01-02&pageSize=1`, admin.token)).body
    assert.equal(result.total, 2)
    assert.equal(result.totalPages, 2)
    assert.equal(result.items[0].id, ids[2])
    const next = (await call('GET', `/api/admin/actions?targetId=${project.id}&from=2026-01-02&to=2026-01-02&pageSize=1&page=2`, admin.token)).body
    assert.equal(next.items[0].id, ids[1])
    assert.equal((await call('GET', '/api/admin/actions?from=2026-01-02&to=2026-01-02&action=verifier_created', admin.token)).body.total, 0)
  })
  await t.test('detail authorizes the snapshot returned when hide wins between reads', async () => {
    try {
      await assert.rejects(getProject({ ...config, users: usersRepository, audit: auditRepository,
        projects: { ...projectsRepository, async loadVisibleDetail(exec, id, viewer, context) {
          await exec.update(projects).set({ hiddenAt: new Date(), hiddenBy: admin.user.id, hiddenReason: 'Private moderation reason.' }).where(eq(projects.id, id))
          return projectsRepository.loadVisibleDetail(exec, id, viewer, context)
        } },
      }, project.id, null), (error: any) => error.status === 404)
    } finally { await db.update(projects).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projects.id, project.id)) }
  })
  await t.test('creating verifier logs safe state; failed log rolls back both mutations', async () => {
    const input = { name: 'New verifier', email: 'new-verifier@example.test', password: 'test-password', confirmPassword: 'test-password' }
    assert.equal((await call('POST', '/api/admin/verifiers', admin.token, input)).status, 201)
    const logs = (await call('GET', '/api/admin/actions?action=verifier_created', admin.token)).body
    assert.equal(logs.total, 1)
    assert.deepEqual(logs.items[0].after, { role: 'verifier' })
    assert.equal(JSON.stringify(logs).includes('test-password'), false)
    await db.execute(sql.raw("CREATE FUNCTION fail_admin_log() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'test log failure'; END; $$ LANGUAGE plpgsql"))
    await db.execute(sql.raw('CREATE TRIGGER fail_admin_log BEFORE INSERT ON admin_actions FOR EACH ROW EXECUTE FUNCTION fail_admin_log()'))
    try {
      assert.equal((await call('POST', path + '/hide', admin.token, { reason })).status, 500)
      assert.equal((await call('GET', path, admin.token)).body.moderation, null)
      assert.equal((await call('POST', '/api/admin/verifiers', admin.token, { ...input, email: 'rollback@example.test' })).status, 500)
      assert.equal((await db.select().from(users).where(eq(users.email, 'rollback@example.test'))).length, 0)
    } finally { await db.execute(sql.raw('DROP TRIGGER fail_admin_log ON admin_actions')) }
  })
  await t.test('hidden projects protect files and SSE, block writes, and retain old contribution processing', { timeout: 15000 }, async () => {
    const donor = await account('Donor')
    const [p] = await db.insert(projects).values({ ...project, id: undefined, name: 'Moderation surfaces', treasurerId: verifier.user.id }).returning()
    const [money, goods] = await db.insert(needItems).values([
      { projectId: p.id, label: 'Tiền', kind: 'money', unit: 'VND', targetQty: 10000, position: 0 },
      { projectId: p.id, label: 'Sách', kind: 'goods', unit: 'quyển', targetQty: 100, position: 1 },
    ]).returning()
    const cs = await db.insert(contributions).values([
      ...(['committed', 'delivered', 'confirmed', 'cancelled'] as const).map((status) => ({ projectId: p.id,
        needItemId: money.id, contributorId: donor.user.id, quantity: 10, status })),
      { projectId: p.id, needItemId: goods.id, contributorId: donor.user.id, quantity: 1, status: 'committed' as const },
    ]).returning()
    const [file] = await db.insert(files).values({ projectId: p.id, uploadedBy: verifier.user.id,
      name: 'receipt.pdf', mime: 'application/pdf', size: 4, data: new Uint8Array([37, 80, 68, 70]) }).returning()
    await db.insert(expenses).values({ projectId: p.id, needItemId: money.id, amount: 1, description: 'Approved receipt',
      recordedBy: verifier.user.id, reviewedBy: owner.user.id, receiptFileId: file.id, status: 'approved' })
    assert.equal((await call('GET', `/api/admin/projects/${p.id}`, admin.token)).body.pendingMoneyCount, 2)
    const fileStatus = async (token?: string) => {
      const res = await fetch(base + `/api/files/${file.id}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
      await res.arrayBuffer(); return res.status
    }
    assert.equal(await fileStatus(), 200)
    const streams: { controller: AbortController; text: string; ended: boolean }[] = []
    try {
      for (const token of [undefined, verifier.token, owner.token, admin.token]) {
        const stream = { controller: new AbortController(), text: '', ended: false }; streams.push(stream)
        const res = await fetch(base + `/api/projects/${p.id}/contributions/events`, {
          headers: token ? { authorization: `Bearer ${token}` } : {}, signal: stream.controller.signal })
        assert.equal(res.status, 200)
        const reader = res.body!.getReader()
        void (async () => { try { while (true) {
          const chunk = await reader.read(); if (chunk.done) break
          stream.text += new TextDecoder().decode(chunk.value)
        } } catch {} finally { stream.ended = true; reader.releaseLock() } })()
      }
      assert.equal((await call('POST', `/api/admin/projects/${p.id}/hide`, admin.token, { reason })).status, 200)
      const deadline = Date.now() + 3000
      while ((!streams[0].ended || !streams[1].ended || !streams[2].text.includes('contributions-changed') || !streams[3].text.includes('contributions-changed')) && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 10))
      for (const s of streams.slice(0, 2)) { assert.match(s.text, /access-lost/); assert.equal(s.ended, true) }
      for (const s of streams.slice(2)) { assert.match(s.text, /contributions-changed/); assert.equal(s.ended, false) }
      for (const token of [undefined, verifier.token, donor.token]) assert.equal(await fileStatus(token), 404)
      for (const token of [owner.token, admin.token]) assert.equal(await fileStatus(token), 404)
      assert.equal((await call('GET', `/api/projects?q=Moderation%20surfaces`)).body.total, 0)
      assert.equal((await call('GET', '/api/verification-queue', verifier.token)).status, 200)
      const blocked = await call('POST', `/api/projects/${p.id}/updates`, owner.token, { body: 'A valid project update with more than twenty characters.' })
      assert.equal(blocked.body.error.code, 'PROJECT_HIDDEN')
      assert.equal((await call('POST', `/api/projects/${p.id}/contributions`, donor.token, { needItemId: goods.id, quantity: 1 })).status, 404)
      assert.equal((await call('POST', `/api/contributions/${cs[1].id}/transition`, owner.token, { to: 'confirmed' })).status, 200)
      assert.equal((await call('POST', `/api/contributions/${cs[4].id}/transition`, donor.token, { to: 'delivered' })).status, 404)
      assert.equal((await call('POST', `/api/contributions/${cs[4].id}/transition`, donor.token, { to: 'cancelled' })).status, 200)
      assert.equal((await call('POST', `/api/projects/${p.id}/cancel`, owner.token, { reason: 'Không thể tiếp tục dự án.',
        dispositionPlan: 'Liên hệ người góp để thống nhất cách xử lý số tiền đã nhận.' })).status, 200)
      assert.equal((await call('POST', `/api/admin/projects/${p.id}/restore`, admin.token, { reason })).body.status, 'cancelled')
    } finally { for (const s of streams) s.controller.abort() }
  })
  await t.test('admin can hide/restore every lifecycle, including drafts, while soft deleted projects stay missing', async () => {
    for (const status of ['draft', 'pending_verification', 'published', 'in_progress', 'completed', 'cancelled'] as const) {
      const [p] = await db.insert(projects).values({ ...project, id: undefined, status }).returning()
      const target = `/api/admin/projects/${p.id}`
      const result = await call('POST', target + '/hide', admin.token, { reason: '🌻'.repeat(10) })
      assert.equal(result.status, 200)
      assert.equal(result.body.status, status)
      const restored = await call('POST', target + '/restore', admin.token, { reason: '🌻'.repeat(1000) })
      assert.equal(restored.status, 200)
      assert.equal(restored.body.status, status)
      if (status === 'draft') assert.equal((await call('GET', `/api/projects/${p.id}`)).status, 404)
      await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, p.id))
      assert.equal((await call('POST', target + '/hide', admin.token, { reason })).status, 404)
    }
    assert.equal((await call('POST', '/api/admin/projects/not-a-uuid/hide', admin.token, { reason })).status, 404)
  })
})
