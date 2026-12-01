import assert from 'node:assert/strict'
import test from 'node:test'
import { aiAssessmentBody, reviewBody } from '../src/modules/verification/verification.schema.ts'

test('review and AI require a submission number or explicit legacy null', () => {
  for (const round of [undefined, null, 1, 2147483647, 0, -1, 1.5, '1', 2147483648]) {
    const field = round === undefined ? {} : { expectedSubmissionNo: round }
    const valid = round === null || round === 1 || round === 2147483647
    assert.equal(reviewBody.safeParse({ decision: 'approve', ...field }).success, valid)
    assert.equal(aiAssessmentBody.safeParse(field).success, valid)
  }
})
