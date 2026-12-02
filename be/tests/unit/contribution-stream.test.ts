import assert from 'node:assert/strict'
import test from 'node:test'
import { EventEmitter } from 'node:events'
import type { Request, Response } from 'express'
import { contributionEvents, createContributionEvents } from '../../src/modules/contributions/contributions.events.ts'
import type { ContributionChange, ContributionsDeps, ContributionStreamAccess } from '../../src/modules/contributions/contributions.types.ts'
import { HttpError } from '../../src/common/errors/http-error.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const settle = () => new Promise<void>((done) => setImmediate(done))
const access = (canRetainOnHide = false): ContributionStreamAccess => ({ canRetainOnHide, canViewMoneyQueue: false })

function fixture(authorize: () => Promise<ContributionStreamAccess>, backpressure = false) {
  const bus = createContributionEvents()
  let listeners = 0, ends = 0
  const frames: string[] = []
  const events = { ...bus, subscribe: (...args: Parameters<typeof bus.subscribe>) => {
    listeners++
    const remove = bus.subscribe(...args)
    let removed = false
    return () => { if (removed) return; removed = true; listeners--; remove() }
  } }
  const emitter = new EventEmitter()
  const response = Object.assign(emitter, { locals: { resourceId: 'p' }, destroyed: false, headersSent: false,
    status() { return this }, set() { return this }, flushHeaders() { this.headersSent = true },
    write(frame: string) { frames.push(frame); return !backpressure },
    end() { ends++; emitter.emit('close') },
  })
  const start = () => contributionEvents({ events } as ContributionsDeps, authorize)(
    { get: () => undefined } as unknown as Request, response as unknown as Response, () => {})
  return { events, response, frames, start, listeners: () => listeners, ends: () => ends,
    names: () => frames.map((frame) => /^event: (.+)$/m.exec(frame)![1]),
    disconnect: () => emitter.emit('close'),
  }
}

test('internal bus preserves hidden kind/default changed and isolates projects/apps/errors', () => {
  const bus = createContributionEvents(), other = createContributionEvents()
  const received: ContributionChange[] = []
  bus.subscribe('p', () => { throw new Error('broken reader') })
  const remove = bus.subscribe('p', (event) => received.push(event))
  bus.publish('p'); bus.publish('p', { kind: 'project-hidden' }); bus.publish('q'); other.publish('p')
  assert.deepEqual(received, [{ kind: 'changed' }, { kind: 'project-hidden' }])
  remove(); bus.publish('p'); assert.equal(received.length, 2)
})

test('hide remains terminal after restore while authorization is pending; checks never overlap', async (t) => {
  const gate = deferred<ContributionStreamAccess>()
  let calls = 0, active = 0, maxActive = 0
  const f = fixture(async () => {
    calls++; active++; maxActive = Math.max(maxActive, active)
    try { return calls === 2 ? await gate.promise : access() } finally { active-- }
  })
  t.after(f.disconnect)
  await f.start()
  f.events.publish('p')
  f.events.publish('p', { kind: 'project-hidden' }); f.events.publish('p'); f.events.publish('p')
  assert.equal(calls, 2)
  gate.resolve(access()); await settle()
  assert.deepEqual(f.names(), ['ready', 'access-lost'])
  assert.equal(f.ends(), 1); assert.equal(f.listeners(), 0); assert.equal(maxActive, 1)
  f.events.publish('p'); await settle(); assert.equal(calls, 3)
})

test('owner/admin may consume a pending hide and keep receiving changes', async (t) => {
  for (const role of ['owner','admin']) {
    const gate = deferred<ContributionStreamAccess>()
    let calls = 0
    const f = fixture(async () => ++calls === 2 ? gate.promise : access(true))
    t.after(f.disconnect)
    await f.start(); f.events.publish('p', { kind: 'project-hidden' }); f.events.publish('p')
    gate.resolve(access(true)); await settle()
    assert.equal(f.ends(), 0, role); assert.ok(f.names().includes('contributions-changed'))
    assert.equal(f.names().includes('access-lost'), false)
    f.disconnect(); assert.equal(f.listeners(), 0)
  }
})

test('initial authorization subscribes early: hide/restore rejects outsider before ready but retains owner', async () => {
  for (const retain of [false,true]) {
    const gate = deferred<ContributionStreamAccess>()
    const f = fixture(() => gate.promise)
    const opening = f.start()
    assert.equal(f.listeners(), 1)
    f.events.publish('p', { kind: 'project-hidden' }); f.events.publish('p')
    gate.resolve(access(retain))
    if (!retain) {
      await assert.rejects(async () => opening, (e: any) => e.status === 404 && e.code === 'PROJECT_NOT_FOUND')
      assert.equal(f.response.headersSent, false); assert.equal(f.ends(), 0)
      assert.deepEqual(f.frames, []); assert.equal(f.listeners(), 0)
    } else {
      await opening; assert.deepEqual(f.names(), ['ready']); f.disconnect(); assert.equal(f.listeners(), 0)
    }
  }
})

test('initial error cleans subscription without ending response needed by Express error handler', async () => {
  for (const error of [new HttpError(401,'INVALID_TOKEN','Expired'), new HttpError(404,'PROJECT_NOT_FOUND','Missing'), new Error('DB unavailable')]) {
    let calls = 0
    const f = fixture(async () => { calls++; throw error })
    await assert.rejects(async () => f.start(), (actual) => actual === error)
    assert.equal(f.listeners(), 0); assert.equal(f.response.headersSent, false); assert.equal(f.ends(), 0)
    f.events.publish('p'); await settle(); assert.equal(calls, 1)
  }
})

test('disconnect during initial/in-flight authorization cleans up and prevents late frames', async () => {
  for (const initial of [true,false]) {
    const gate = deferred<ContributionStreamAccess>()
    let calls = 0
    const f = fixture(async () => { calls++; return initial || calls === 2 ? gate.promise : access() })
    const opening = f.start()
    if (!initial) { await opening; f.events.publish('p') }
    f.disconnect(); assert.equal(f.listeners(), 0)
    const before = f.frames.length
    gate.resolve(access()); await opening; await settle()
    assert.equal(f.frames.length, before)
    f.events.publish('p', { kind: 'project-hidden' }); await settle(); assert.equal(f.frames.length, before)
  }
})

test('auth errors use control frame while DB failures only close, and terminal cleanup is idempotent', async () => {
  for (const [error, terminal] of [[new HttpError(401,'INVALID_TOKEN','Expired'),'auth-required'],
    [new HttpError(404,'PROJECT_NOT_FOUND','Missing'),'access-lost'], [new Error('DB unavailable'),null]] as const) {
    let calls = 0
    const f = fixture(async () => { if (++calls > 1) throw error; return access() })
    await f.start(); f.events.publish('p', { kind: 'project-hidden' }); await settle()
    assert.deepEqual(f.names(), terminal ? ['ready',terminal] : ['ready'])
    assert.equal(f.ends(), 1); assert.equal(f.listeners(), 0)
    f.disconnect(); f.events.publish('p'); assert.equal(f.ends(), 1)
    for (const frame of f.frames) assert.deepEqual(JSON.parse(frame.split('data: ')[1].trim()), { projectId: 'p' })
  }
})

test('backpressure closes immediately without leaking timers/listeners', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout','setInterval'] })
  let calls = 0
  const f = fixture(async () => { calls++; return access() }, true)
  await f.start(); assert.equal(f.ends(), 1); assert.equal(f.listeners(), 0)
  t.mock.timers.tick(120000); await settle(); assert.equal(calls, 1); assert.equal(f.ends(), 1)
})

test('rotation waits for pending authorization and hide/auth terminal takes priority over reconnect', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout','setInterval'] })
  for (const retain of [false,true]) {
    const gate = deferred<ContributionStreamAccess>()
    let calls = 0
    const f = fixture(async () => ++calls === 2 ? gate.promise : access(retain))
    t.after(f.disconnect)
    await f.start()
    f.events.publish('p')
    t.mock.timers.tick(60000)
    f.events.publish('p', { kind: 'project-hidden' }); f.events.publish('p')
    assert.deepEqual(f.names(), ['ready'])
    assert.equal(calls, 2)
    gate.resolve(access(retain)); await settle()
    assert.deepEqual(f.names(), ['ready', retain ? 'reconnect' : 'access-lost'])
    assert.equal(f.ends(), 1); assert.equal(f.listeners(), 0)
    t.mock.timers.tick(120000); await settle(); assert.equal(calls, 3)
  }
})

test('bus treats differently cased UUIDs as the same project', () => {
  const bus = createContributionEvents()
  const lower = 'ab000000-0000-4000-8000-000000000001'
  const received: ContributionChange[] = []
  const remove = bus.subscribe(lower.toUpperCase(), (event) => received.push(event))
  bus.publish(lower, { kind: 'project-hidden' }); bus.publish(lower.toUpperCase())
  assert.deepEqual(received, [{ kind: 'project-hidden' }, { kind: 'changed' }])
  remove(); bus.publish(lower); assert.equal(received.length, 2)
})

test('a hide arriving during authorization cannot consume stale admin privilege, initially or after ready', async (t) => {
  for (const initial of [true,false]) {
    const gate = deferred<ContributionStreamAccess>()
    let calls = 0
    const f = fixture(async () => {
      calls++
      if (calls === (initial ? 1 : 2)) return gate.promise
      return initial ? access() : access(calls === 1)
    })
    t.after(f.disconnect)
    const opening = f.start()
    if (!initial) { await opening; f.events.publish('p') }
    f.events.publish('p', { kind: 'project-hidden' }); f.events.publish('p')
    gate.resolve(access(true)) // Admin account was read before hide/demotion.
    if (initial) {
      await assert.rejects(async () => opening, (e: any) => e.status === 404)
      assert.deepEqual(f.names(), []); assert.equal(f.ends(), 0)
    } else {
      await settle(); assert.deepEqual(f.names(), ['ready','access-lost']); assert.equal(f.ends(), 1)
    }
    assert.equal(f.listeners(), 0)
  }
})
