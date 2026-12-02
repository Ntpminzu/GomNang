import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import type { Expense } from '@gomnang/domain/types.ts'
import { expenses, projects } from '../../src/infrastructure/database/schema.ts'
import { expenseFixture, expectError } from '../helpers/expense-fixture.ts'

test('SCRUM-55 applies the same receipt privacy to bytes and project metadata', async (t) => {
  const s = await expenseFixture(t)
  const project = await s.makeProject('Receipt access')
  const loose = await s.seedFile(project.id, s.treasurer)
  const signed = new Map<string, string>()
  for (const status of ['pending', 'rejected', 'approved'] as const) {
    const receiptFileId = await s.seedFile(project.id, s.treasurer)
    const [expense] = await s.db.insert(expenses).values({ projectId: project.id, needItemId: project.needId,
      description: 'Legacy receipt fixture', amount: 1, status, recordedBy: s.treasurer.id,
      receiptFileId, receiptUrl: 'https://example.test/' + status }).returning()
    signed.set(status, expense.id)
  }
  const items = (list: Expense[], status: string) => list.find((expense) => expense.id === signed.get(status))!
  assert.equal((await s.readFile(loose, s.treasurer)).status, 200)
  await expectError(await s.readFile(loose, s.owner), 404, 'FILE_NOT_FOUND')
  const ownerDetail = await s.detail(project.path, s.owner)
  const publicDetail = await s.detail(project.path)
  const treasurerDetail = await s.detail(project.path, s.treasurer)
  const adminDetail = await s.detail(`/api/admin/projects/${project.id}`, s.admin)
  for (const status of ['pending', 'rejected']) {
    const ownerRow = items(ownerDetail.expenses, status)
    assert.ok(ownerRow.receipt)
    for (const detail of [publicDetail, treasurerDetail, adminDetail]) {
      const row = items(detail.expenses, status)
      assert.equal(row.receipt, null)
      assert.equal(row.receiptUrl, null)
    }
    assert.equal((await s.readFile(ownerRow.receipt.id, s.owner)).status, 200)
    for (const actor of [undefined, s.treasurer, s.admin, s.verifier]) await expectError(await s.readFile(ownerRow.receipt.id, actor), 404, 'FILE_NOT_FOUND')
  }
  const approved = items(publicDetail.expenses, 'approved')
  assert.ok(approved.receipt)
  const response = await s.readFile(approved.receipt.id)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.match(response.headers.get('content-security-policy') ?? '', /sandbox/)
  assert.match(response.headers.get('cache-control') ?? '', /no-store/)

  const otherProject = await s.makeProject('Cross-project receipt fixture')
  const wronglyAttached = await s.seedFile(project.id)
  await s.db.insert(expenses).values({ projectId: otherProject.id, needItemId: otherProject.needId,
    description: 'Old expense with mismatched receipt', amount: 1, status: 'approved', recordedBy: s.owner.id,
    receiptFileId: wronglyAttached })
  await expectError(await s.readFile(wronglyAttached), 404, 'FILE_NOT_FOUND')
  assert.equal((await s.detail(otherProject.path)).expenses[0].receipt, null)

  await s.hide(project.id)
  for (const actor of [undefined, s.owner, s.treasurer, s.admin, s.verifier]) {
    await expectError(await s.readFile(approved.receipt.id, actor), 404, 'FILE_NOT_FOUND')
    await expectError(await s.readFile(loose, actor), 404, 'FILE_NOT_FOUND')
  }
  const hiddenReview = await s.post(`/api/expenses/${signed.get('pending')}/review`, { decision: 'approve' }, s.owner)
  assert.equal(hiddenReview.status, 200)
  const reviewed = await hiddenReview.json() as Expense
  assert.equal(reviewed.receipt, null)
  assert.equal(reviewed.receiptUrl, null)
  for (const row of (await s.detail(project.path, s.owner)).expenses) assert.equal(row.receipt, null)
  await s.db.update(projects).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projects.id, project.id))
  assert.equal((await s.readFile(approved.receipt.id)).status, 200)
  await s.db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id))
  await expectError(await s.readFile(approved.receipt.id, s.owner), 404, 'FILE_NOT_FOUND')
})
