import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activeClaim, claimRemaining } from './claim.ts'

const claim = { claimId: 'c1', claimedBy: { id: 'tam', name: 'Tâm' }, claimedAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-02T00:00:00.000Z' }

test('hồ sơ tự nhả khi quá 24 giờ', () => {
  assert.equal(activeClaim(claim, Date.parse('2026-12-01T12:00:00Z')), claim)
  assert.equal(activeClaim(claim, Date.parse('2026-12-02T00:00:00Z')), null)
  assert.equal(activeClaim(null, 0), null)
})

test('thời gian còn lại dễ đọc', () => {
  assert.equal(claimRemaining(claim, Date.parse('2026-12-01T20:40:00Z')), 'còn 3 giờ 20 phút')
  assert.equal(claimRemaining(claim, Date.parse('2026-12-01T23:45:00Z')), 'còn 15 phút')
})
