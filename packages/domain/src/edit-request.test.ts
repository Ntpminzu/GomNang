import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editRequestChanges, validateEditRequest, type EditRequestSnapshot } from './edit-request.ts'

const current: EditRequestSnapshot = {
  goal: 'Nấu 100 phần cơm',
  needs: [
    { needItemId: 'n1', label: 'Gạo', unit: 'kg', kind: 'goods', targetQty: 50, confirmedQty: 20 },
    { needItemId: 'n2', label: 'Tiền', unit: 'VND', kind: 'money', targetQty: 1_000_000, confirmedQty: 0 },
  ],
  payout: { bankCode: 'VCB', accountName: 'A', accountNumber: '001' },
}

test('không giảm mức kêu gọi dưới số đã xác nhận', () => {
  const errors = validateEditRequest({ goal: 'x', needTargets: [{ needItemId: 'n1', targetQty: 10 }], payout: current.payout }, current)
  assert.ok(errors['needTargets.0.targetQty'])
  assert.deepEqual(validateEditRequest({ goal: 'x', needTargets: [{ needItemId: 'n1', targetQty: 20 }], payout: current.payout }, current), {})
})

test('dự án có nhu cầu tiền phải giữ tài khoản hợp lệ', () => {
  assert.ok(validateEditRequest({ goal: 'x', needTargets: [], payout: null }, current)['payout.bankCode'])
})

test('nhận ra trường đã đổi', () => {
  const changes = editRequestChanges({ goal: 'Nấu 100 phần cơm', needTargets: [{ needItemId: 'n1', targetQty: 60 }, { needItemId: 'n2', targetQty: 1_000_000 }], payout: current.payout }, current)
  assert.equal(changes.goal, false)
  assert.deepEqual([...changes.needs], ['n1'])
  assert.equal(changes.payout, false)
})
