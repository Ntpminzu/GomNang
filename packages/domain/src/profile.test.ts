import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateProfile } from './profile.ts'
import { validateModerationReason } from './moderation.ts'

test('hồ sơ hợp lệ: tên 2–100 ký tự sau trim, giới thiệu tối đa 500', () => {
  assert.deepEqual(validateProfile({ displayName: '  An  ', bio: '' }), {})
  assert.deepEqual(validateProfile({ displayName: 'A'.repeat(100), bio: 'x'.repeat(500) }), {})
})

test('hồ sơ sai: tên quá ngắn/dài, giới thiệu quá dài hoặc có ký tự điều khiển', () => {
  assert.ok(validateProfile({ displayName: ' A ', bio: '' }).displayName)
  assert.ok(validateProfile({ displayName: 'A'.repeat(101), bio: '' }).displayName)
  assert.ok(validateProfile({ displayName: 'An', bio: 'x'.repeat(501) }).bio)
  assert.ok(validateProfile({ displayName: 'An', bio: 'a\u0000b' }).bio)
  assert.deepEqual(validateProfile({ displayName: 'An', bio: 'dòng 1\ndòng 2' }), {})
})

test('lý do quản trị 10–1000 ký tự sau trim', () => {
  assert.ok(validateModerationReason('  ngắn  '))
  assert.equal(validateModerationReason('Lừa đảo người góp'), null)
  assert.ok(validateModerationReason('x'.repeat(1001)))
})
