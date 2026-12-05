import assert from 'node:assert/strict'
import { test } from 'node:test'
import { guardDeploymentState } from '../../scripts/deploy-chat-guard-schema.ts'
import { localMigrations } from '../../src/infrastructure/database/migration-status.ts'

test('guard deployment accepts only the reviewed baseline or already-current state', () => {
  assert.equal(guardDeploymentState(32), 'pending')
  assert.equal(guardDeploymentState(33), 'current')
  assert.throws(() => guardDeploymentState(31), /BASELINE/)
  assert.equal(guardDeploymentState(34), 'current')
  assert.equal(guardDeploymentState(localMigrations().length), 'current')
  assert.throws(() => guardDeploymentState(localMigrations().length + 1), /BASELINE/)
})
