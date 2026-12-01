import test from 'node:test'
import assert from 'node:assert/strict'
import { updateProfileBody } from '../../src/modules/users/users.schema.ts'

test('profile schema supports partial fields, empty bio and normalized newlines', () => {
  assert.deepEqual(updateProfileBody.parse({ displayName: '  An  ' }), { displayName: 'An' })
  assert.deepEqual(updateProfileBody.parse({ bio: '' }), { bio: '' })
  assert.deepEqual(updateProfileBody.parse({ bio: 'A\r\nB\rC\t\u0000' }), { bio: 'A\nB\nC' })
  assert.equal(updateProfileBody.safeParse({ displayName: 'A'.repeat(100), bio: 'B'.repeat(500) }).success, true)
})

test('profile schema rejects invalid boundaries, null, empty body and extra fields', () => {
  for (const body of [
    {}, null, { displayName: 'A' }, { displayName: 'A'.repeat(101) },
    { displayName: 'An\nB' }, { bio: 'B'.repeat(501) }, { bio: null },
    { displayName: 12 }, { bio: false }, { role: 'admin' },
    { displayName: 'An', email: 'other@example.test' }, { userId: 'other', bio: 'test' },
  ]) assert.equal(updateProfileBody.safeParse(body).success, false, JSON.stringify(body))
})
