import test from 'node:test'
import assert from 'node:assert/strict'
import { canViewProject, canEditProject, canSubmitProject, canDeleteProject, canStartProject, canCompleteProject, canCommit, canCancelProject, canViewReceipt } from './rules.ts'
import type { ProjectRow } from './types.ts'
import { buildDashboard, toProfile } from './dashboard.ts'

const owner = { id: 'owner', role: 'user' as const }
const hidden: ProjectRow = {
  id: 'project', name: 'Project', goal: 'Goal', location: 'Here', beneficiaryGroup: 'People',
  startDate: '2027-01-01', endDate: '2027-01-02', status: 'published',
  coordinatorId: owner.id, treasurerId: 'old-treasurer', rejectionReason: null, report: null,
  hiddenAt: '2026-11-30T00:00:00.000Z', hiddenBy: 'admin', hiddenReason: 'Review required',
  createdAt: '2026-11-30T00:00:00.000Z',
}

test('hidden project permits owner/admin reading and denies outsiders in every lifecycle', () => {
  for (const status of ['draft', 'pending_verification', 'published', 'in_progress', 'completed', 'cancelled'] as const) {
    const project = { ...hidden, status }
    assert.equal(canViewProject(project, owner), true)
    assert.equal(canViewProject(project, { id: 'admin', role: 'admin' }), true)
    for (const actor of [null, { id: 'other', role: 'user' as const }, { id: 'verifier', role: 'verifier' as const }, { id: 'old-treasurer', role: 'user' as const }])
      assert.equal(canViewProject(project, actor), false)
  }
})

test('hidden project blocks new writes but retains valid owner cancellation and receipt reading', () => {
  const draft = { ...hidden, status: 'draft' as const }
  for (const result of [
    canEditProject(draft, owner), canSubmitProject(draft, owner), canDeleteProject(draft, owner),
    canStartProject(hidden, owner),
    canCompleteProject({ ...hidden, status: 'in_progress' }, owner, { report: 'Completed with all required details available.' }, []),
    canCommit(hidden, { kind: 'goods', targetQty: 10, committedQty: 0 }, 1, owner),
  ]) assert.ok(!result.ok && result.code === 'PROJECT_HIDDEN')
  assert.equal(canCancelProject(hidden, owner, { reason: 'Unable to continue safely.' }).ok, true)
  assert.equal(canViewReceipt({ uploadedBy: 'old-treasurer', expenseStatus: 'approved' }, hidden, null), false)
  assert.equal(canViewReceipt({ uploadedBy: 'old-treasurer', expenseStatus: 'approved' }, hidden, owner), false)
})

test('dashboards hide inaccessible projects/tasks and public profiles exclude hidden stats', () => {
  const source = { projects: [hidden], needs: [], contributions: [], expenses: [] }
  for (const actor of [{ id: 'old-treasurer', role: 'user' as const }, { id: 'verifier', role: 'verifier' as const }]) {
    assert.deepEqual(buildDashboard(actor, source, '2028-01-01'), { tasks: [], projects: [], contributions: [] })
    assert.deepEqual(buildDashboard(actor, { ...source, projects: [{ ...hidden, status: 'pending_verification' }] }, '2028-01-01').tasks, [])
  }
  assert.equal(buildDashboard(owner, source, '2028-01-01').projects.length, 1)
  assert.deepEqual(buildDashboard(owner, source, '2028-01-01').tasks, [])
  const profile = toProfile({ id: owner.id, email: 'owner@test.test', displayName: 'Owner', identityVerified: false, role: 'user' }, source)
  assert.equal(profile.stats.coordinated, 0)
  assert.deepEqual(profile.projects, [])
})
