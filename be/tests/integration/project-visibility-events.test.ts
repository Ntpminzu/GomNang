import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { eq, sql } from 'drizzle-orm'
import { createApp } from '../../src/app.ts'
import { openDb, type Db } from '../../src/infrastructure/database/client.ts'
import { projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'
import * as projectRepository from '../../src/modules/projects/projects.repository.ts'
import { moderateProject } from '../../src/modules/admin/admin.moderation.service.ts'
import type { AdminDeps } from '../../src/modules/admin/admin.types.ts'
import { createContributionEvents } from '../../src/modules/contributions/contributions.events.ts'
import type { ContributionChange } from '../../src/modules/contributions/contributions.types.ts'
import express from 'express'
import { contributionsRoutes } from '../../src/modules/contributions/contributions.route.ts'
import { requireAuth } from '../../src/modules/auth/auth.middleware.ts'
import * as authRepository from '../../src/modules/auth/auth.repository.ts'
import type { AuthDeps } from '../../src/modules/auth/auth.types.ts'
import type { ContributionsDeps } from '../../src/modules/contributions/contributions.types.ts'
import { errorHandler } from '../../src/common/middleware/error-handler.ts'

process.env.LOG_SILENT = '1'

// Includes cold PGlite startup and account creation; individual stream checks keep their own deadlines.
test('SCRUM-41 committed hide, role matrix, restore and fresh streams', { timeout: 90_000 }, async (t) => {
  const { db, close } = await openDb(null)
  const server = createApp({ db, secret: new TextEncoder().encode('scrum41-test-secret-at-least-32-characters'),
    devLoginEnabled: true, today: () => '2026-12-01', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'none', client: null } }).listen(0, '127.0.0.1')
  const controllers: AbortController[] = []
  t.after(async () => { controllers.forEach((c) => c.abort()); server.close(); server.closeAllConnections(); await close() })
  await once(server, 'listening', { signal: t.signal })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const reason = 'Kiểm thử quyền truy cập của stream.'
  async function call(method: string, path: string, token?: string, body?: unknown) {
    const response = await fetch(origin + path, { method, headers: { 'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: t.signal })
    return { status: response.status, body: response.status === 204 ? null : await response.json() as any }
  }
  async function account(name: string, role: 'user' | 'admin' | 'verifier' = 'user') {
    const result = await call('POST', '/api/auth/register', undefined, { name, email: `${name}@example.test`,
      phone: '0901234567', password: 'test-password', confirmPassword: 'test-password' })
    assert.equal(result.status, 201)
    await db.update(users).set({ role }).where(eq(users.id, result.body.user.id))
    return result.body as { token: string; user: { id: string } }
  }
  const owner = await account('Owner41'), admin = await account('Admin41', 'admin'),
    other = await account('Other41'), verifier = await account('Verifier41', 'verifier'),
    formerTreasurer = await account('Former41', 'verifier')
  const [project, isolated] = await db.insert(projects).values(['Stream41', 'Isolated41'].map((name) => ({
    name, goal: 'Mang sách đến trường', beneficiaryGroup: 'Trẻ em', location: 'Hồ Chí Minh',
    startDate: '2027-01-01', endDate: '2027-01-02', coordinatorId: owner.user.id,
    treasurerId: formerTreasurer.user.id, status: 'published' as const,
  }))).returning()
  await db.update(projects).set({ treasurerId: null }).where(eq(projects.id, project.id))
  const route = `/api/admin/projects/${project.id}`
  const eventsPath = (id = project.id) => `/api/projects/${id}/contributions/events`
  async function stream(token?: string, id = project.id) {
    const controller = new AbortController(); controllers.push(controller)
    const response = await fetch(origin + eventsPath(id), { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: controller.signal })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type')!, /text\/event-stream/)
    let text = '', ended = false
    const reader = response.body!.getReader()
    const done = (async () => {
      try { while (true) { const part = await reader.read(); if (part.done) break; text += new TextDecoder().decode(part.value) } }
      catch (error) { if (!controller.signal.aborted) throw error }
      finally { ended = true; reader.releaseLock() }
    })()
    const wait = async (predicate: () => boolean) => {
      const deadline = Date.now() + 3_000
      while (!predicate() && Date.now() < deadline) await delay(10)
      assert.ok(predicate(), `Stream expectation not met: ${text}`)
    }
    const count = (name: string) => text.split(`event: ${name}\n`).length - 1
    await wait(() => count('ready') === 1)
    return { count, wait, ended: () => ended, text: () => text, done, stop: () => controller.abort() }
  }
  await t.test('typed notification is published once after commit, never on repeated/rolled-back writes', async () => {
    const bus = createContributionEvents(), notifications: ContributionChange[] = []
    let committed = false
    const wrappedDb = { transaction: async (callback: Parameters<Db['transaction']>[0]) => {
      committed = false
      const result = await (db as Db).transaction(callback)
      committed = true
      return result
    } }
    let publishedBeforeCommit = false
    bus.subscribe(project.id, (change) => { publishedBeforeCommit ||= !committed; notifications.push(change) })
    const deps = { db: wrappedDb, projects: projectRepository, events: bus } as unknown as AdminDeps
    const [actor] = await db.select().from(users).where(eq(users.id, admin.user.id))
    await moderateProject(deps, project.id, reason, true, actor)
    assert.equal(publishedBeforeCommit, false)
    assert.deepEqual(notifications, [{ kind: 'project-hidden' }])
    await assert.rejects(() => moderateProject(deps, project.id, reason, true, actor), (e: any) => e.status === 409)
    assert.equal(notifications.length, 1)
    await moderateProject(deps, project.id, reason, false, actor)
    assert.deepEqual(notifications, [{ kind: 'project-hidden' }, { kind: 'changed' }])
    await db.execute(sql.raw("CREATE FUNCTION fail_stream_log() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'test rollback'; END; $$ LANGUAGE plpgsql"))
    await db.execute(sql.raw('CREATE TRIGGER fail_stream_log BEFORE INSERT ON admin_actions FOR EACH ROW EXECUTE FUNCTION fail_stream_log()'))
    try {
      await assert.rejects(() => moderateProject(deps, project.id, reason, true, actor))
      assert.equal(notifications.length, 2)
      assert.equal((await db.select().from(projects).where(eq(projects.id, project.id)))[0].hiddenAt, null)
    } finally { await db.execute(sql.raw('DROP TRIGGER fail_stream_log ON admin_actions')) }
  })
  await t.test('outsiders close on hide; owner/admin retain; restore only permits fresh outsider streams', async () => {
    // Reset independently of the notification assertion, so a RED run cannot mask this case.
    await db.update(projects).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projects.id, project.id))
    const outsiders = await Promise.all([undefined, other.token, verifier.token, formerTreasurer.token].map((token) => stream(token)))
    const retained = await Promise.all([owner.token, admin.token].map((token) => stream(token)))
    const separate = await stream(undefined, isolated.id)
    assert.equal((await call('POST', route + '/hide', admin.token, { reason })).status, 200)
    // Restore immediately, without waiting for readers to consume the hide frame.
    assert.equal((await call('POST', route + '/restore', admin.token, { reason })).status, 200)
    for (const s of outsiders) {
      await s.wait(() => s.ended()); await s.done
      assert.equal(s.count('access-lost'), 1)
      assert.equal(s.count('reconnect'), 0)
      assert.match(s.text(), /event: access-lost\ndata: [^\n]+\n\n$/)
    }
    for (const s of retained) { await s.wait(() => s.count('contributions-changed') >= 1); assert.equal(s.ended(), false); assert.equal(s.count('access-lost'), 0) }
    assert.equal(separate.count('contributions-changed'), 0)
    const fresh = await stream(other.token)
    assert.equal(fresh.count('access-lost'), 0)
    assert.equal((await call('POST', route + '/hide', admin.token, { reason })).status, 200)
    await fresh.wait(() => fresh.ended()); await fresh.done
    for (const token of [undefined, other.token, verifier.token, formerTreasurer.token]) {
      const result = await call('GET', eventsPath(), token)
      assert.equal(result.status, 404); assert.equal(result.body.error.code, 'PROJECT_NOT_FOUND')
    }
    for (const s of [...outsiders, ...retained, separate, fresh]) {
      for (const match of s.text().matchAll(/^data: (.+)$/gm)) assert.deepEqual(JSON.parse(match[1]), { projectId: s === separate ? isolated.id : project.id })
      s.stop(); await s.done
    }
    await call('POST', route + '/restore', admin.token, { reason })
  })
  await t.test('route subscribes before its first asynchronous Bearer authentication', async () => {
    const bus = createContributionEvents()
    let listeners = 0, resolveGate!: () => void, entered!: () => void
    const gate = new Promise<void>((resolve) => { resolveGate = resolve })
    const started = new Promise<void>((resolve) => { entered = resolve })
    const auth = { db, secret: new TextEncoder().encode('scrum41-test-secret-at-least-32-characters'),
      auth: { ...authRepository, async findSession(...args: Parameters<typeof authRepository.findSession>) {
        entered(); await gate; return authRepository.findSession(...args)
      } } } as unknown as AuthDeps
    const events = { ...bus, subscribe: (...args: Parameters<typeof bus.subscribe>) => {
      listeners++; const remove = bus.subscribe(...args); return () => { listeners--; remove() }
    } }
    const app = express()
    app.use(contributionsRoutes({ db, projects: projectRepository, events } as unknown as ContributionsDeps,
      requireAuth(auth), auth))
    app.use(errorHandler)
    const scoped = app.listen(0, '127.0.0.1'); await once(scoped, 'listening')
    const request = fetch(`http://127.0.0.1:${(scoped.address() as AddressInfo).port}` + eventsPath(), {
      headers: { authorization: `Bearer ${other.token}` }, signal: AbortSignal.any([t.signal, AbortSignal.timeout(5000)]),
    })
    try {
      await Promise.race([started, request.then(() => { throw new Error('Response arrived before authentication reached the gate') })])
      assert.equal(listeners, 1)
      bus.publish(project.id, { kind: 'project-hidden' }); bus.publish(project.id)
      resolveGate()
      const response = await request
      assert.equal(response.status, 404)
      assert.equal((await response.json() as any).error.code, 'PROJECT_NOT_FOUND')
      assert.equal(listeners, 0)
    } finally {
      resolveGate()
      try {
        const response = await request
        if (!response.bodyUsed) await response.body?.cancel()
      } finally { scoped.close(); scoped.closeAllConnections() }
    }
  })
  await t.test('UUID casing does not bypass hide and SSE data keeps the requested ID', async () => {
    const upper = project.id.toUpperCase()
    const s = await stream(other.token, upper)
    try {
      await call('POST', route + '/hide', admin.token, { reason })
      await call('POST', route + '/restore', admin.token, { reason })
      await s.wait(() => s.ended()); await s.done
      assert.equal(s.count('access-lost'), 1)
      for (const match of s.text().matchAll(/^data: (.+)$/gm)) assert.deepEqual(JSON.parse(match[1]), { projectId: upper })
    } finally { s.stop(); await s.done }
  })
  await t.test('initial errors and private project permissions remain HTTP JSON', async () => {
    assert.equal((await call('GET', eventsPath(), 'invalid')).status, 401)
    assert.equal((await call('GET', eventsPath('not-a-uuid'))).status, 404)
    assert.equal((await call('GET', eventsPath('00000000-0000-4000-8000-000000000000'))).status, 404)
    for (const status of ['draft', 'pending_verification'] as const) {
      await db.update(projects).set({ status }).where(eq(projects.id, project.id))
      for (const token of [undefined, other.token]) assert.equal((await call('GET', eventsPath(), token)).status, 404)
      if (status === 'draft') assert.equal((await call('GET', eventsPath(), verifier.token)).status, 404)
      if (status === 'draft') assert.equal((await call('GET', eventsPath(), formerTreasurer.token)).status, 404)
      const allowed = [owner.token, admin.token, ...(status === 'pending_verification' ? [verifier.token, formerTreasurer.token] : [])]
      for (const token of allowed) { const s = await stream(token); s.stop(); await s.done }
    }
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id))
    for (const token of [undefined, owner.token, admin.token]) assert.equal((await call('GET', eventsPath(), token)).status, 404)
    await call('POST', '/api/auth/logout', other.token)
    assert.equal((await call('GET', eventsPath(isolated.id), other.token)).status, 401)
  })
})
