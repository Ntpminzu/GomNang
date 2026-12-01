import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeBio, validateProfile } from './profile.ts'

test('hồ sơ hợp lệ: tên 2–100 ký tự sau trim, giới thiệu tối đa 500', () => {
  assert.deepEqual(validateProfile({ displayName: '  An  ', bio: '' }), {})
  assert.deepEqual(validateProfile({ displayName: 'A'.repeat(100), bio: 'x'.repeat(500) }), {})
  assert.deepEqual(validateProfile({ displayName: 'An', bio: 'dòng 1\ndòng 2' }), {})
})

test('hồ sơ sai: tên quá ngắn/dài hoặc có ký tự điều khiển, giới thiệu quá dài', () => {
  assert.ok(validateProfile({ displayName: ' A ', bio: '' }).displayName)
  assert.ok(validateProfile({ displayName: 'A'.repeat(101), bio: '' }).displayName)
  assert.ok(validateProfile({ displayName: 'A\u0007n', bio: '' }).displayName)
  assert.ok(validateProfile({ displayName: 'An', bio: 'x'.repeat(501) }).bio)
})

test('giới thiệu chuẩn hoá giống máy chủ: CRLF thành LF, bỏ ký tự điều khiển rồi mới đếm', () => {
  assert.equal(normalizeBio('a\r\nb\rc\u0000d'), 'a\nb\ncd')
  assert.deepEqual(validateProfile({ displayName: 'An', bio: 'x'.repeat(500) + '\u0000' }), {})
})
