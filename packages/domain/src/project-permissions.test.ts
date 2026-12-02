import assert from 'node:assert/strict'
import test from 'node:test'
import { buildProjectPermissions } from './project-permissions.ts'
import type { ProjectDetailData } from './types.ts'

const owner = { id: 'owner', role: 'user' as const }
const base: ProjectDetailData = { id: 'project', name: 'Project', status: 'published', beneficiaryGroup: 'People', location: 'Here',
  startDate: '2027-01-01', endDate: '2027-01-02', createdAt: '2026-11-30T00:00:00.000Z', goal: 'Goal',
  coordinator: { id: owner.id, name: 'Owner' }, treasurer: { id: 'treasurer', name: 'Treasurer' }, payout: null,
  rejectionReason: null, report: null, contributions: [], auditLog: [], latestAssessment: null, updates: [], expenses: [], moderation: null,
  needs: [{ id: 'need', label: 'Books', kind: 'goods', unit: 'book', targetQty: 10, committedQty: 0, deliveredQty: 0, confirmedQty: 0, shift: null }] }

test('permissions derive tabs/role/state and reject privileged actions for guest/admin', () => {
  const guest = buildProjectPermissions(base, null)
  assert.ok(Object.values(guest.actions).every((v) => v === false))
  assert.deepEqual(guest.tabs, { needs: true, updates: true, contributions: true, ledger: false, history: true })
  assert.equal(buildProjectPermissions(base, { id: 'admin', role: 'admin' }).actions.postUpdate, false)
  const admin = buildProjectPermissions({ ...base, status: 'draft' }, { id: 'admin', role: 'admin' })
  assert.equal(admin.actions.editDraft, false); assert.equal(admin.actions.review, false)
  const draft = buildProjectPermissions({ ...base, status: 'draft' }, owner)
  assert.equal(draft.actions.editDraft, true); assert.equal(draft.actions.submit, true); assert.equal(draft.actions.deleteDraft, true)
  assert.equal(draft.tabs.contributions, false)
  const verifier = { id: 'verifier', role: 'verifier' as const }
  assert.equal(buildProjectPermissions({ ...base, status: 'pending_verification' }, verifier).actions.review, true)
  const self = buildProjectPermissions({ ...base, status: 'pending_verification' }, { ...owner, role: 'verifier' })
  assert.equal(self.actions.review, false); assert.equal(self.actions.requestAi, false)
  const oldTreasurer = buildProjectPermissions({ ...base, status: 'pending_verification' }, { id: 'treasurer', role: 'verifier' })
  assert.equal(oldTreasurer.actions.review, true)
  assert.equal(oldTreasurer.actions.requestAi, true)
})

test('complete waits for old items; hidden keeps cancellation but blocks new operations', () => {
  const active = { ...base, status: 'in_progress' as const }
  assert.equal(buildProjectPermissions(active, owner).actions.complete, true)
  const contribution = { id: 'c', needItemId: 'need', needLabel: 'Books', needKind: 'goods' as const, unit: 'book', quantity: 1,
    status: 'committed' as const, contributor: { id: 'other', name: 'Other' }, createdAt: base.createdAt }
  assert.equal(buildProjectPermissions({ ...active, contributions: [contribution] }, owner).actions.complete, false)
  const hidden = { ...active, moderation: { hiddenAt: base.createdAt, reason: 'Review required' } }
  const p = buildProjectPermissions(hidden, owner)
  for (const action of ['start','complete','postUpdate','contribute','recordExpense','uploadReceipt','submit'] as const) assert.equal(p.actions[action], false)
  assert.equal(p.actions.cancel, true); assert.equal(p.tabs.contributions, true); assert.equal(p.view.moderation, true)
})

test('SCRUM-26: chủ có quyền soạn, thủ quỹ cũ vẫn đọc được bảng tin', () => {
  for (const status of ['published', 'in_progress', 'completed', 'cancelled'] as const) {
    const detail = { ...base, status }
    assert.equal(buildProjectPermissions(detail, owner).actions.postUpdate, true)
    const treasurer = buildProjectPermissions(detail, { id: 'treasurer', role: 'user' })
    assert.equal(treasurer.actions.postUpdate, false)
    assert.equal(treasurer.tabs.updates, true)
  }
})

test('contribute applies to non-money pledges while money uses separate per-need eligibility', () => {
  const donor = { id: 'donor', role: 'user' as const }
  assert.equal(buildProjectPermissions(base, donor).actions.contribute, true)
  assert.equal(buildProjectPermissions({ ...base, needs: [{ ...base.needs[0], committedQty: 10 }] }, donor).actions.contribute, false)
  const money = { ...base, needs: [{ ...base.needs[0], kind: 'money' as const, unit: 'VND' }],
    payout: { bankCode: 'VCB', accountName: 'OWNER', accountNumber: '00123456789' } }
  assert.equal(buildProjectPermissions(money, donor).actions.contribute, false)
  assert.equal(buildProjectPermissions(money, owner).actions.contribute, false)
  assert.equal(buildProjectPermissions({ ...money, payout: null }, donor).actions.contribute, false)
  assert.equal(buildProjectPermissions({ ...money, needs: [{ ...money.needs[0], moneyUnitReviewRequired: true }] }, donor).actions.contribute, false)
  assert.equal(buildProjectPermissions(money, null).tabs.ledger, true)
})

test('expense forms need VND and owner rights; legacy review and completion respect pending items', () => {
  const money = { ...base, needs: [{ ...base.needs[0], kind: 'money' as const, unit: 'VND' }] }
  const treasurer = { id: 'treasurer', role: 'user' as const }
  const forms = buildProjectPermissions(money, owner).actions
  assert.equal(forms.recordExpense, true); assert.equal(forms.uploadReceipt, true)
  assert.equal(buildProjectPermissions(base, owner).actions.recordExpense, false)
  assert.equal(buildProjectPermissions(money, treasurer).actions.recordExpense, false)
  const expense = { id: 'expense', needItemId: 'need', needLabel: 'Money', unit: 'VND', amount: 1, description: 'Old expense',
    receiptUrl: null, receipt: null, status: 'pending' as const, recordedBy: { id: treasurer.id, name: 'Treasurer' },
    reviewedBy: null, reviewReason: null, createdAt: base.createdAt }
  const pending = { ...money, status: 'in_progress' as const, expenses: [expense] }
  assert.equal(buildProjectPermissions(pending, owner).actions.complete, false)
  assert.equal(buildProjectPermissions(pending, owner).actions.recordExpense, false)
  assert.equal(buildProjectPermissions(pending, owner).actions.reviewExpenses, true)
  assert.equal(buildProjectPermissions({ ...pending, moderation: { hiddenAt: base.createdAt, reason: 'Hidden for review' } }, owner).actions.reviewExpenses, true)
  assert.equal(buildProjectPermissions({ ...pending, expenses: [{ ...expense, recordedBy: base.coordinator }] }, owner).actions.reviewExpenses, false)
  assert.equal(buildProjectPermissions({ ...pending, expenses: [{ ...expense, status: 'approved' }] }, owner).actions.reviewExpenses, false)
})
