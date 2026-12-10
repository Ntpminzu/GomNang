import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hasCompleteProjectAddress, normalizeProjectAddress, readProjectAddress } from './project-address.ts'

test('normalizes a selected ward into a display address and checks its province', () => {
  const input = { provinceCode: '79', wardCode: '26800', detail: ' Trường UTE, cổng chính ' }
  const result = normalizeProjectAddress(input)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.location, 'Trường UTE, cổng chính, Phường Linh Xuân, Thành phố Hồ Chí Minh')
  assert.equal(result.address.detail, 'Trường UTE, cổng chính')
  assert.equal(hasCompleteProjectAddress(result.address), true)
  const invalid = normalizeProjectAddress({ ...input, provinceCode: '01' })
  assert.equal(invalid.ok, false)
  if (invalid.ok) return
  assert.ok(invalid.errors['address.wardCode'])
})

test('preserves a known legacy ward with missing detail and handles an unknown ward', () => {
  assert.equal(readProjectAddress('99999', null), null)
  const partial = readProjectAddress('26800', null)
  assert.equal(partial?.provinceCode, '79')
  assert.equal(partial?.detail, null)
  assert.equal(hasCompleteProjectAddress(partial), false)
})
