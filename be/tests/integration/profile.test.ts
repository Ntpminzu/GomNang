import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { users, oauthIdentities, projects } from '../../src/infrastructure/database/schema.ts'
import { completeGoogle } from '../../src/modules/auth/auth.oauth.service.ts'
import * as authRepository from '../../src/modules/auth/auth.repository.ts'
import { OAuthStateStore } from '../../src/modules/auth/auth.oauth-state.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('SCRUM-79 profile updates use current identity and preserve omitted fields', async (t) => {
  const { db, close } = await openDb(null)
  const secret = new TextEncoder().encode('test-profile-secret-at-least-32-characters')
  const deps = {
    db, secret,
    devLoginEnabled: true, today: () => '2026-11-30', chatGuard: fixtureGuard, chatEmbedder: fixtureEmbedder,
    chatModel: { name: 'fixture', client: { async complete() { return fixtureCompletion('ok') } } },
  }
  const app = createApp(deps)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => { server.close(); server.closeAllConnections(); await close() })
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  async function call(method: string, path: string, token?: string, body?: unknown) {
    const res = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: res.status, body: JSON.parse(await res.text()) }
  }
  async function register(email: string) {
    const result = await call('POST', '/api/auth/register', undefined, {
      name: 'Original Name', phone: '0901234567', email, password: 'test-only-password', confirmPassword: 'test-only-password',
    })
    assert.equal(result.status, 201)
    return result.body
  }
  const a = await register('profile-a@example.test')
  const b = await register('profile-b@example.test')
  const path = `/api/users/${a.user.id}/profile`
  await t.test('old accounts return empty bio', async () => {
    assert.equal((await call('GET', path)).body.bio, '')
  })
  await t.test('PATCH normalizes content and returns public Profile without private fields', async () => {
    const result = await call('PATCH', '/api/me/profile', a.token, { displayName: '  New Name  ', bio: 'A\r\nB\t\u0000' })
    assert.equal(result.status, 200)
    assert.equal(result.body.name, 'New Name')
    assert.equal(result.body.bio, 'A\nB')
    assert.equal(result.body.id, a.user.id)
    assert.ok(result.body.stats && result.body.projects && result.body.helped)
    assert.equal('email' in result.body || 'passwordHash' in result.body || 'token' in result.body, false)
    assert.equal((await call('GET', path)).body.bio, 'A\nB')
    assert.equal((await call('GET', '/api/auth/me', a.token)).body.user.name, 'New Name')
  })
  await t.test('partial updates preserve other fields and concurrent edits stay independent', async () => {
    const results = await Promise.all([
      call('PATCH', '/api/me/profile', a.token, { displayName: 'Final Name' }),
      call('PATCH', '/api/me/profile', a.token, { bio: 'Final bio' }),
    ])
    assert.ok(results.every((r) => r.status === 200))
    const profile = (await call('GET', path)).body
    assert.equal(profile.name, 'Final Name')
    assert.equal(profile.bio, 'Final bio')
    assert.equal((await call('PATCH', '/api/me/profile', a.token, { bio: '' })).body.bio, '')
  })
  await t.test('invalid fields reject entire request and cannot change identity or privileges', async () => {
    for (const body of [{}, { displayName: 'x' }, { displayName: 'Unauthorized', bio: 'x'.repeat(501) },
      { displayName: 'Unauthorized', role: 'admin' }, { userId: b.user.id, bio: 'Wrong user' }, { email: 'changed@example.test' }]) {
      const result = await call('PATCH', '/api/me/profile', a.token, body)
      assert.equal(result.status, 400)
      assert.equal(result.body.error.code, 'BAD_REQUEST')
      assert.ok(result.body.error.details)
    }
    assert.equal((await call('GET', path)).body.name, 'Final Name')
    assert.equal((await call('GET', `/api/users/${b.user.id}/profile`)).body.name, 'Original Name')
    const [account] = await db.select().from(users).where(eq(users.id, a.user.id))
    assert.equal(account.email, 'profile-a@example.test')
    assert.equal(account.role, 'user')
    assert.equal((await call('PATCH', '/api/me/profile', undefined, { bio: 'No session' })).status, 401)
  })
  await t.test('Google relogin preserves edited name and project references use current name', async () => {
    await db.insert(oauthIdentities).values({ provider: 'google', subject: 'profile-a-subject', userId: a.user.id })
    const result = await completeGoogle(
      { subject: 'profile-a-subject', email: 'profile-a@example.test', name: 'Google Original Name' },
      { ...deps, auth: authRepository, oauthState: new OAuthStateStore() },
    )
    assert.equal(result.status, 'authenticated')
    if (result.status === 'authenticated') assert.equal(result.user.name, 'Final Name')
    const [project] = await db.insert(projects).values({
      name: 'Profile reference project', goal: 'Test current user references', beneficiaryGroup: 'People',
      location: 'Here', startDate: '2027-01-01', endDate: '2027-01-02',
      coordinatorId: a.user.id, status: 'published',
    }).returning()
    assert.equal((await call('GET', `/api/projects/${project.id}`)).body.coordinator.name, 'Final Name')
  })
})
