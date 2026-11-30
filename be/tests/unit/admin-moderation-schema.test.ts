import test from 'node:test'
import assert from 'node:assert/strict'
import { moderationBody, adminProjectsQuery, adminActionsQuery } from '../../src/modules/admin/admin.schema.ts'

test('moderation reason boundaries and strict request', () => {
  for (const n of [10, 1000]) assert.equal(moderationBody.safeParse({ reason: 'x'.repeat(n) }).success, true)
  for (const body of [{}, { reason: 'x'.repeat(9) }, { reason: 'x'.repeat(1001) }, { reason: 'valid reason', status: 'published' }])
    assert.equal(moderationBody.safeParse(body).success, false)
})

test('moderation reason counts Unicode code points like PostgreSQL and rejects null characters', () => {
  assert.equal(moderationBody.safeParse({ reason: '🌻'.repeat(5) }).success, false)
  assert.equal(moderationBody.safeParse({ reason: '🌻'.repeat(1000) }).success, true)
  assert.equal(moderationBody.safeParse({ reason: 'A valid reason\u0000' }).success, false)
})
test('admin listing rejects invalid pagination, repeated query and invalid dates', () => {
  assert.equal(adminProjectsQuery.parse({ hidden: 'false' }).hidden, false)
  for (const input of [{ page: '0' }, { pageSize: '101' }, { q: ['a','b'] }, { hidden: 'yes' }, { x: 'unknown' }])
    assert.equal(adminProjectsQuery.safeParse(input).success, false)
  for (const input of [{ from: '2026-11-30' }, { from: '2026-12-01', to: '2026-11-30' }, { from: 'bad', to: 'bad' }, { from: '0000-01-01', to: '0000-01-01' }])
    assert.equal(adminActionsQuery.safeParse(input).success, false)
})
