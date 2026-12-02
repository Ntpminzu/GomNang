import assert from 'node:assert/strict'
import { test } from 'node:test'
import { needsDispositionPlan, needsDispositionPlanFromTotals, validateDispositionPlan } from './cancellation.ts'

test('chỉ tiền hoặc hiện vật đã xác nhận mới yêu cầu phương án', () => {
  assert.equal(needsDispositionPlanFromTotals([{ kind: 'money', confirmedQty: 0 }, { kind: 'labor', confirmedQty: 2 }]), false)
  assert.equal(needsDispositionPlanFromTotals([{ kind: 'money', confirmedQty: 10 }]), true)
  assert.equal(needsDispositionPlanFromTotals([{ kind: 'goods', confirmedQty: 1 }]), true)
})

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
