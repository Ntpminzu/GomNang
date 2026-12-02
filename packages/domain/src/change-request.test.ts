import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toChangeSet, validateChangeSet, type ChangeSnapshot } from './change-request.ts'

const current: ChangeSnapshot = {
  goal: 'Nấu 100 phần cơm',
  needs: [
    { id: 'n1', label: 'Gạo', unit: 'kg', kind: 'goods', targetQty: 50, confirmedQty: 20 },
    { id: 'n2', label: 'Tiền', unit: 'VND', kind: 'money', targetQty: 1_000_000, confirmedQty: 0 },
  ],
  payout: { bankCode: 'VCB', accountName: 'A', accountNumber: '001' },
}
const form = (patch: Partial<{ goal: string; targets: Record<string, number> }> = {}) => ({ goal: current.goal, targets: { n1: 50, n2: 1_000_000 }, payout: current.payout, ...patch })

test('body chỉ gồm nhóm thật sự đổi', () => {
  assert.deepEqual(toChangeSet(form(), current), {})
  assert.deepEqual(toChangeSet(form({ targets: { n1: 60, n2: 1_000_000 } }), current), { needItems: [{ id: 'n1', targetQty: 60 }] })
})

test('không đổi gì hoặc chỉ tiêu dưới số đã xác nhận thì báo lỗi', () => {
  assert.ok(validateChangeSet({}, current).goal)
  assert.ok(validateChangeSet({ needItems: [{ id: 'n1', targetQty: 10 }] }, current)['needItems.n1.targetQty'])
  assert.deepEqual(validateChangeSet({ needItems: [{ id: 'n1', targetQty: 20 }] }, current), {})
})

test('ô tài khoản trống trên dự án cũ không được gửi như một thay đổi', () => {
  const legacy = { ...current, payout: null }
  const blank = { bankCode: '', accountName: ' ', accountNumber: '' }
  assert.deepEqual(toChangeSet({ ...form({ goal: 'Góp gạo' }), payout: blank }, legacy), { goal: 'Góp gạo' })
  const entered = { ...blank, bankCode: 'VCB' }
  assert.deepEqual(toChangeSet({ ...form(), payout: entered }, legacy), { payout: entered })
})
