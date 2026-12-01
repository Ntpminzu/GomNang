import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canResubmitMoney, canWithdrawMoney, suggestedContent } from './money.ts'

const proof = { submissionNo: 1, submittedAt: '', transactionCode: null, transferTime: null, image: { id: 'f', name: 'a.jpg', mime: 'image/jpeg', size: 1 } }

test('nội dung chuyển gợi ý gồm mã dự án và mã người góp', () => {
  assert.equal(suggestedContent('abaebb9b-6d70-4879-bc25-0283c77434ab', '00000000-0000-4000-8000-000000000001'), 'GN P7434AB U000001')
})

test('chỉ rút được khoản chưa có kết cục', () => {
  assert.ok(canWithdrawMoney('submitted'))
  assert.ok(canWithdrawMoney('needs_info'))
  assert.ok(!canWithdrawMoney('confirmed'))
  assert.ok(!canWithdrawMoney('withdrawn'))
})

test('tối đa 3 lần nộp lại sau lần nộp đầu', () => {
  assert.ok(canResubmitMoney({ status: 'needs_info', proofs: [proof] }))
  assert.ok(canResubmitMoney({ status: 'needs_info', proofs: [proof, proof, proof] }))
  assert.ok(!canResubmitMoney({ status: 'needs_info', proofs: [proof, proof, proof, proof] }))
  assert.ok(!canResubmitMoney({ status: 'submitted', proofs: [proof] }))
})
