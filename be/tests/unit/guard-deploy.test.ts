import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardDeploymentState } from '../../scripts/deploy-chat-guard-schema.ts'

test('guard deployment accepts only the reviewed baseline or already-current state', () => {
  assert.equal(guardDeploymentState(16), 'pending')
  assert.equal(guardDeploymentState(17), 'current')
  assert.throws(() => guardDeploymentState(15), /BASELINE/)
  assert.throws(() => guardDeploymentState(18), /BASELINE/)
})
