import test from 'node:test'
import assert from 'node:assert/strict'
import { validateProject } from './validate-project.ts'
import { canCommit } from './rules.ts'

const input = {
  name: 'Du an nau com cho tre em',
  goal: 'Nau 100 phan com cho tre em tai mai am cuoi tuan.',
  beneficiaryGroup: 'Tre em',
  location: 'Thu Duc',
  startDate: '2027-01-01',
  endDate: '2027-01-02',
  needItems: [{ kind: 'money' as const, label: 'Chi phi', unit: 'VND', targetQty: 10_000_000 }],
  treasurerId: null,
}
const context = { today: '2026-11-30', coordinatorId: 'owner' }
const payout = { bankCode: 'VCB', accountName: 'NGUYEN VAN A', accountNumber: '00123456789' }

test('money draft requires payout fields instead of separate treasurer', () => {
  const errors = validateProject(input, context)
  assert.ok(errors['payout.bankCode'])
  assert.ok(errors['payout.accountName'])
  assert.ok(errors['payout.accountNumber'])
  assert.equal(errors.treasurerId, undefined)
  assert.deepEqual(validateProject({ ...input, payout, treasurerId: 'owner' }, context), {})
})

test('payout rejects unknown bank, control characters and over-limit target', () => {
  const invalid = {
    ...input,
    payout: { ...payout, bankCode: 'UNKNOWN', accountNumber: '123\n456' },
    needItems: [{ ...input.needItems[0], targetQty: 10_000_001 }],
  }
  const errors = validateProject(invalid, context)
  assert.ok(errors['payout.bankCode'])
  assert.ok(errors['payout.accountNumber'])
  assert.ok(errors['needItems.0.targetQty'])
})

test('legacy incomplete payout cannot receive new money', () => {
  const result = canCommit({
    status: 'published', coordinatorId: 'owner', treasurerId: null,
    payout: { ...payout, accountNumber: '' },
  }, { targetQty: 100, committedQty: 0, kind: 'money' }, 1, { id: 'donor' })
  assert.equal(result.ok, false)
})
