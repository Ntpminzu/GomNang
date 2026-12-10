import assert from 'node:assert/strict'
import test from 'node:test'
import { parseVndInput } from '../src/libs/utils/vnd-input.ts'

test('VND: accepts plain or correctly grouped positive safe integers without reinterpreting invalid input', () => {
  for (const input of ['125000', '125.000', ' 125.000 ']) assert.equal(parseVndInput(input), 125000, input)
  assert.equal(parseVndInput('9.007.199.254.740.991'), Number.MAX_SAFE_INTEGER)
  for (const input of ['', '  ', '0', '-125.000', '+125000', '1,5', '1.5', '1.50', '1.00.000', '1e3', '125.000đ', '9.007.199.254.740.992']) {
    assert.equal(parseVndInput(input), null, input)
  }
})
