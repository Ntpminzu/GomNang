import assert from 'node:assert/strict'
import test from 'node:test'
import { isPublicProject } from './public-projects.ts'
import { toPublicSummaries } from './views.ts'
import { toProfile } from './dashboard.ts'
import { queryProjects } from './catalog.ts'
import type { ContributionRow, NeedRow, ProjectRow, UserRow } from './types.ts'

const owner: UserRow = { id: 'owner', displayName: 'Owner', email: 'PRIVATE_EMAIL', phone: 'PRIVATE_PHONE', identityVerified: false, role: 'user' }
const row = (id: string, over: Partial<ProjectRow> = {}): ProjectRow => ({ id, name: 'Project ' + id, goal: 'Goal', location: 'Phường Thủ Đức',
  beneficiaryGroup: 'Trẻ em', startDate: '2027-01-01', endDate: '2027-01-02', status: 'published', coordinatorId: owner.id,
  treasurerId: null, rejectionReason: null, report: null, createdAt: '2026-11-30T00:00:00.000Z', ...over })

test('public state matrix applies status and both flags, preserving missing legacy flags', () => {
  for (const status of ['draft','pending_verification','published','in_progress','completed','cancelled'] as const)
    for (const hiddenAt of [undefined, null, '2026-11-30T00:00:00.000Z'])
      for (const deletedAt of [undefined, null, '2026-11-30T00:00:00.000Z'])
        assert.equal(isPublicProject({ status, hiddenAt, deletedAt }),
          !['draft','pending_verification'].includes(status) && hiddenAt == null && deletedAt == null)
})

test('raw project flags are filtered before public summary/stats/page, without exporting flags or payout', () => {
  const projects = [row('a'), row('b'), row('c', { status: 'completed' }), row('cancelled', { status: 'cancelled' }),
    row('PRIVATE_HIDDEN', { hiddenAt: 'hidden' }), row('PRIVATE_DELETED', { deletedAt: 'deleted' }), row('PRIVATE_DRAFT', { status: 'draft' })]
  const summaries = toPublicSummaries(projects, [], [])
  assert.deepEqual(summaries.map((p) => p.id), ['a','b','c','cancelled'])
  const all = queryProjects(summaries, { pageSize: 2, page: 99 }, '2026-11-30')
  assert.deepEqual([all.total, all.page, all.totalPages], [3, 2, 2])
  const filtered = queryProjects(summaries, { q: 'not found', page: 99 }, '2026-11-30')
  assert.deepEqual([filtered.total, filtered.page, filtered.totalPages, filtered.items], [0,1,1,[]])
  assert.deepEqual(filtered.stats, all.stats)
  assert.equal(JSON.stringify(all).includes('PRIVATE_'), false)
  for (const p of summaries) for (const key of ['hiddenAt','hiddenBy','hiddenReason','deletedAt','payout']) assert.equal(key in p, false)
})

test('profile filters hidden/deleted before every count; confirmed rows differ from quantities and unique projects', () => {
  const projects = [row('visible', { status: 'completed' }), row('cancelled', { status: 'cancelled' }),
    row('hidden', { hiddenAt: 'hidden' }), row('deleted', { deletedAt: 'deleted' }), row('draft', { status: 'draft' }),
    row('pending', { status: 'pending_verification' })]
  const needs: NeedRow[] = projects.map((p) => ({ id: 'need-' + p.id, projectId: p.id, label: 'Books', kind: 'goods', unit: 'book', targetQty: 1000, position: 0, shift: null }))
  const contribution = (id: string, projectId: string, status: ContributionRow['status'] = 'confirmed'): ContributionRow => ({ id, projectId,
    needItemId: 'need-' + projectId, contributorId: owner.id, quantity: 100, status, createdAt: '2026-11-30T00:00:00.000Z' })
  const contributions = [contribution('c1','visible'),contribution('c2','visible'),contribution('c3','cancelled'),
    contribution('c4','hidden'),contribution('c5','deleted'),contribution('c6','draft'),contribution('c7','pending'),
    contribution('c8','visible','committed'),contribution('c9','visible','delivered')]
  const src = { projects, needs, contributions }
  const before = structuredClone(src)
  const profile = toProfile(owner, src)
  assert.deepEqual(profile.stats, { coordinated: 2, completed: 1, confirmedContributions: 3, projectsHelped: 2 })
  assert.deepEqual(profile.helped.map((c) => c.id), ['c1','c2','c3'])
  assert.deepEqual(profile.projects.map((p) => p.id), ['visible','cancelled'])
  assert.equal(JSON.stringify(profile).includes('PRIVATE_'), false)
  assert.deepEqual(Object.keys(profile).sort(), ['bio','helped','id','identityVerified','name','projects','role','stats'])
  assert.deepEqual(src, before)
  const empty = toProfile(owner, { ...src, projects: projects.map((p) => ({ ...p, hiddenAt: 'hidden' })) })
  assert.deepEqual(empty.stats, { coordinated: 0, completed: 0, confirmedContributions: 0, projectsHelped: 0 })
  assert.deepEqual(empty.projects, []); assert.deepEqual(empty.helped, [])
})
