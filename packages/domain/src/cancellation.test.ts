import assert from 'node:assert/strict'
import { test } from 'node:test'
import { needsDispositionPlan, validateDispositionPlan } from './cancellation.ts'

test('phương án xử lý bắt buộc khi đã có khoản được xác nhận', () => {
  assert.equal(needsDispositionPlan([{ status: 'committed' }, { status: 'cancelled' }]), false)
  assert.equal(needsDispositionPlan([{ status: 'confirmed' }]), true)
  assert.ok(validateDispositionPlan('', true))
  assert.equal(validateDispositionPlan('', false), null)
})

test('phương án xử lý 10–1000 ký tự sau trim', () => {
  assert.ok(validateDispositionPlan('  ngắn  ', false))
  assert.equal(validateDispositionPlan('Hoàn lại tiền cho từng người góp trong 7 ngày.', true), null)
  assert.ok(validateDispositionPlan('x'.repeat(1001), true))
})
