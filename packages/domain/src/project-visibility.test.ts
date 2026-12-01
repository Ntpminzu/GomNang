import assert from 'node:assert/strict'
import test from 'node:test'
import { canViewProject } from './rules.ts'
import { toDetail } from './views.ts'
import { projectDetailForViewer } from './project-visibility.ts'
import type { ProjectRow, UserRow } from './types.ts'

const owner: UserRow = { id: 'owner', displayName: 'Owner', email: 'owner@test.test', identityVerified: false, role: 'user' }
const project: ProjectRow = { id: 'project', name: 'Project', goal: 'Goal', beneficiaryGroup: 'People', location: 'Here',
  startDate: '2027-01-01', endDate: '2027-01-02', status: 'published', coordinatorId: owner.id, treasurerId: 'treasurer',
  payout: { bankCode: 'VCB', accountName: 'Owner', accountNumber: '00123456789' }, rejectionReason: 'PRIVATE_SENTINEL', report: null, createdAt: '2026-11-30T00:00:00.000Z' }
export const fixtureDetail = () => toDetail({ project, needs: [], contributions: [], updates: [], expenses: [], receipts: [],
  users: new Map([[owner.id, owner]]),
  assessments: [{ id: 'assessment', projectId: project.id, source: 'rules', verdict: 'FLAG', createdAt: project.createdAt,
    signals: [{ code: 'LOCATION_VAGUE', field: 'location', message: 'PRIVATE_SENTINEL' }], similarProjects: [] }],
  audit: [
    { id: 'private', projectId: project.id, entityType: 'project', entityId: project.id, fromState: 'pending_verification', toState: 'draft', actorId: owner.id, reason: 'PRIVATE_SENTINEL', at: project.createdAt },
    { id: 'published', projectId: project.id, entityType: 'project', entityId: project.id, fromState: 'pending_verification', toState: 'published', actorId: owner.id, reason: 'PRIVATE_SENTINEL', at: project.createdAt },
    { id: 'cancelled', projectId: project.id, entityType: 'project', entityId: project.id, fromState: 'published', toState: 'cancelled', actorId: owner.id, reason: 'Public cancellation reason', at: project.createdAt },
  ] })

test('SCRUM-20 read matrix removes legacy treasurer and verifier access to drafts', () => {
  for (const status of ['draft', 'pending_verification', 'published', 'in_progress', 'completed', 'cancelled'] as const) {
    for (const hidden of [false, true]) {
      const row = { ...project, status, hiddenAt: hidden ? project.createdAt : null }
      for (const actor of [null, { id: 'other', role: 'user' as const }, { id: 'treasurer', role: 'user' as const },
        { id: 'verifier', role: 'verifier' as const }, owner, { id: 'admin', role: 'admin' as const }]) {
        const expected = actor?.id === owner.id || actor?.role === 'admin' || (!hidden &&
          (['published', 'in_progress', 'completed', 'cancelled'].includes(status) || (status === 'pending_verification' && actor?.role === 'verifier')))
        assert.equal(canViewProject(row, actor), expected, `${status}, hidden=${hidden}, actor=${actor?.id}`)
      }
      assert.equal(canViewProject(row, { id: owner.id, role: 'verifier' }), true)
    }
  }
})

test('public projection masks every private field/audit reason without mutating raw data', () => {
  const raw = fixtureDetail()
  const before = structuredClone(raw)
  for (const actor of [null, { id: 'other', role: 'user' as const }, { id: 'verifier', role: 'verifier' as const }]) {
    const detail = projectDetailForViewer(raw, actor)!
    assert.equal(detail.latestAssessment, null)
    assert.equal(detail.rejectionReason, null)
    assert.equal(JSON.stringify(detail).includes('PRIVATE_SENTINEL'), false)
    assert.deepEqual(detail.auditLog.map((a) => a.id), ['published', 'cancelled'])
    assert.equal(detail.auditLog[0].reason, null)
    assert.equal(detail.auditLog[1].reason, 'Public cancellation reason')
    assert.equal(detail.permissions.view.privateDossier, false)
    assert.equal(detail.permissions.view.payout, actor?.role === 'verifier')
  }
  assert.deepEqual(raw, before)
  assert.equal(projectDetailForViewer(raw, null)!.payout, null)
  assert.equal(projectDetailForViewer(raw, owner)!.latestAssessment!.verdict, 'FLAG')
  assert.equal(projectDetailForViewer(raw, { id: 'admin', role: 'admin' })!.payout, null)
  assert.deepEqual(projectDetailForViewer(raw, { id: 'admin', role: 'admin' }, 'admin')!.payout, raw.payout)
  assert.equal(projectDetailForViewer(raw, owner, 'admin'), null)
  assert.equal(projectDetailForViewer({ ...raw, status: 'draft' }, { id: 'verifier', role: 'verifier' }), null)
})
