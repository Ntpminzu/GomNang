import assert from 'node:assert/strict'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import type { Expense } from '@gomnang/domain/types.ts'
import { ledgerLines } from '@gomnang/domain/views.ts'
import { auditLog, contributions, expenses, files, needItems } from '../../src/infrastructure/database/schema.ts'
import { expenseFixture, expectError } from '../helpers/expense-fixture.ts'

test('SCRUM-53 records effective expenses, preserves legacy review and serializes spending', async (t) => {
  const s = await expenseFixture(t)
  const a = await s.makeProject('A with old pending')
  const b = await s.makeProject('B with new accounting', 1_000_000_000)
  const [otherNeed] = await s.db.insert(needItems).values({ projectId: a.id, targetQty: 1000, kind: 'money',
    label: 'Other need', unit: 'VND', position: 1 }).returning()
  const [legacy] = await s.db.insert(expenses).values({ projectId: a.id, needItemId: otherNeed.id,
    recordedBy: s.treasurer.id, description: 'Old expense from legacy workflow', amount: 100, status: 'pending' }).returning()
  const amount = 70_000
  const body = async (target: typeof a, receiptFileId?: string) => ({
    needItemId: target.needId, amount, description: '  Mua sách cho thư viện  ', receiptFileId: receiptFileId ?? await s.seedFile(target.id),
  })
  const record = (target: typeof a, input: unknown, actor = s.owner) => s.post(target.path + '/expenses', input, actor)
  await expectError(await record(a, await body(a)), 409, 'PENDING_LEGACY_EXPENSES')
  assert.equal((await s.detail(a.path, s.owner)).permissions.actions.recordExpense, false)
  await expectError(await s.upload(b.path, s.treasurer), 403, 'NOT_COORDINATOR')
  await expectError(await s.upload(b.path, s.admin), 403, 'USER_ROLE_REQUIRED')
  await expectError(await s.upload(b.path), 401, 'AUTH_REQUIRED')
  const firstFile = await s.uploadedFile(b.path)
  const bInput = await body(b, firstFile.id)
  await expectError(await record(b, bInput, s.treasurer), 403, 'NOT_COORDINATOR')
  await expectError(await record(b, bInput, s.verifier), 403, 'USER_ROLE_REQUIRED')
  for (const invalid of [0, 1.5, 1_000_000_001]) await expectError(await record(b, { ...bInput, amount: invalid }), 422, 'VALIDATION_FAILED')
  for (const invalid of [' '.repeat(10) + 'a'.repeat(9), 'a'.repeat(501)])
    await expectError(await record(b, { ...bInput, description: invalid }), 422, 'VALIDATION_FAILED')
  await expectError(await record(b, { ...bInput, receiptFileId: undefined }), 422, 'INVALID_RECEIPT_FILE')
  await expectError(await record(b, { ...bInput, receiptUrl: 'https://example.test/old' }), 400, 'BAD_REQUEST')
  await expectError(await record(b, await body(b, await s.seedFile(a.id))), 422, 'INVALID_RECEIPT_FILE')
  await expectError(await record(b, await body(b, await s.seedFile(b.id, s.treasurer))), 422, 'INVALID_RECEIPT_FILE')
  const nonReceipt = await s.seedFile(b.id)
  await s.db.update(files).set({ purpose: 'money_proof_original' }).where(eq(files.id, nonReceipt))
  await expectError(await record(b, await body(b, nonReceipt)), 422, 'INVALID_RECEIPT_FILE')
  await expectError(await record(b, { ...bInput, needItemId: a.needId }), 422, 'NOT_MONEY_NEED')
  const bRecord = await record(b, { ...bInput, amount: 1_000_000_000, description: 'a'.repeat(500) })
  assert.equal(bRecord.status, 201, await bRecord.clone().text())
  const expense = await bRecord.json() as Expense
  assert.equal(expense.status, 'approved')
  assert.equal(expense.reviewedBy, null)
  assert.deepEqual(expense.receipt, firstFile)
  assert.equal(expense.recordedBy.id, s.owner.id)
  assert.equal((await s.readFile(firstFile.id)).status, 200)
  await expectError(await record(b, { ...bInput, amount: 1 }), 422, 'INVALID_RECEIPT_FILE')
  const bDetail = await s.detail(b.path)
  assert.equal(ledgerLines(bDetail.needs, bDetail.expenses)[0].balance, 0)
  const [audit] = await s.db.select().from(auditLog).where(eq(auditLog.entityId, expense.id))
  assert.equal(audit.fromState, null)
  assert.equal(audit.toState, 'approved')

  const reviewed = await s.post(`/api/expenses/${legacy.id}/review`, { decision: 'reject', reason: 'Thiếu hóa đơn gốc.' }, s.owner)
  assert.equal(reviewed.status, 200)
  const oldExpense = await reviewed.json() as Expense
  assert.equal(oldExpense.recordedBy.id, s.treasurer.id)
  assert.equal(oldExpense.reviewedBy?.id, s.owner.id)
  assert.equal(oldExpense.status, 'rejected')
  assert.equal((await s.detail(a.path, s.owner)).permissions.actions.recordExpense, true)
  await s.db.insert(contributions).values({ projectId: a.id, needItemId: a.needId, quantity: 100_000,
    contributorId: s.donor.id, status: 'delivered' })
  const [first, second] = await Promise.all([body(a), body(a)])
  const replies = await Promise.all([record(a, first), record(a, second)])
  assert.deepEqual(replies.map((row) => row.status).sort(), [201, 409])
  await expectError(replies.find((row) => row.status === 409)!, 409, 'EXCEEDS_BALANCE')
  const aDetail = await s.detail(a.path)
  const [line] = ledgerLines(aDetail.needs, aDetail.expenses)
  assert.deepEqual([line.received, line.spent, line.balance], [100_000, 70_000, 30_000])

  await s.db.execute(sql.raw("create function fail_expense_audit() returns trigger language plpgsql as $$ begin raise exception 'TEST_AUDIT_FAILURE'; end $$"))
  await s.db.execute(sql.raw('create trigger fail_expense_audit before insert on audit_log for each row execute function fail_expense_audit()'))
  const rollbackFile = await s.seedFile(a.id)
  const rollbackInput = { ...await body(a, rollbackFile), amount: 1, description: 'a'.repeat(10) }
  try {
    assert.equal((await record(a, rollbackInput)).status, 500)
    assert.equal((await s.db.select().from(expenses).where(eq(expenses.receiptFileId, rollbackFile))).length, 0)
  } finally {
    await s.db.execute(sql.raw('drop trigger fail_expense_audit on audit_log'))
  }
  assert.equal((await record(a, rollbackInput)).status, 201)

  const c = await s.makeProject('C legacy review in flight')
  const [pending] = await s.db.insert(expenses).values({ projectId: c.id, needItemId: c.needId,
    recordedBy: s.treasurer.id, description: 'Reserved legacy expenses', amount: 40_000, status: 'pending' }).returning()
  const cInput = await body(c)
  const [review, recordDuringReview] = await Promise.all([
    s.post(`/api/expenses/${pending.id}/review`, { decision: 'approve' }, s.owner), record(c, cInput),
  ])
  assert.equal(review.status, 200)
  assert.equal(recordDuringReview.status, 409)
  const failed = await recordDuringReview.json() as { error: { code: string } }
  assert.ok(['PENDING_LEGACY_EXPENSES', 'EXCEEDS_BALANCE'].includes(failed.error.code))
  assert.equal((await record(c, { ...cInput, amount: 60_000 })).status, 201)
  const cDetail = await s.detail(c.path)
  assert.equal(ledgerLines(cDetail.needs, cDetail.expenses)[0].balance, 0)
})
