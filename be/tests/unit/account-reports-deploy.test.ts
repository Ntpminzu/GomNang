import assert from 'node:assert/strict'
import test from 'node:test'
import { accountReportsDeploymentState } from '../../scripts/deploy-account-reports-schema.ts'

test('0037 deploy applies only on top of journal 0036', () => {
  assert.equal(accountReportsDeploymentState(37), 'pending')
  assert.equal(accountReportsDeploymentState(38), 'current')
  assert.throws(() => accountReportsDeploymentState(36), /BASELINE/)
})
