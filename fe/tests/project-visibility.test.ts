import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'
import { getProject, configureMock, resetMockData, getVerificationQueue, getSubmissionHistory, reviewProject } from '../src/libs/api/mock/index.ts'
import { readStore, writeStore } from '../src/libs/api/mock/store.ts'
import { setSessionUser } from '../src/libs/api/mock/session.ts'
const memory = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
} })
beforeEach(() => { memory.clear(); configureMock({ delayMs: 0 }); resetMockData() })

test('mock uses the same permissions/private projection as HTTP', async () => {
  const store = readStore()
  const project = store.projects.find((p) => p.id === DEMO_IDS.projects.hoaMai)!
  project.rejectionReason = 'MOCK_PRIVATE_SENTINEL'
  writeStore(store)
  setSessionUser(null)
  const publicDetail = await getProject(project.id)
  assert.equal(publicDetail.permissions.view.privateDossier, false)
  assert.equal(publicDetail.rejectionReason, null)
  assert.ok(Object.values(publicDetail.permissions.actions).every((v) => !v))
  setSessionUser(project.coordinatorId)
  assert.equal((await getProject(project.id)).permissions.view.privateDossier, true)
  const next = readStore()
  next.projects.find((p) => p.id === project.id)!.hiddenAt = '2026-11-30T00:00:00.000Z'
  next.projects.find((p) => p.id === project.id)!.hiddenReason = 'Hidden for review'
  writeStore(next)
  const own = await getProject(project.id)
  assert.equal(own.permissions.view.moderation, true)
  assert.equal(own.permissions.actions.start, false)
  assert.equal(own.permissions.actions.cancel, true)
  setSessionUser(null)
  await assert.rejects(getProject(project.id), (e: any) => e.status === 404)
})

test('mock verifier cannot open draft or see its name through another assessment/queue', async () => {
  const store = readStore()
  const verifier = store.users.find((u) => u.id === DEMO_IDS.users.hung)!
  verifier.role = 'verifier'
  const a = store.projects[0], b = store.projects[1]
  a.status = 'draft'; b.status = 'pending_verification'
  store.assessments = [{ id: 'test-assessment', projectId: b.id, source: 'rules', verdict: 'FLAG',
    signals: [{ code: 'POSSIBLE_DUPLICATE', field: 'name', message: 'SECRET_REFERENCE_NAME' }],
    similarProjects: [{ id: a.id, name: 'SECRET_REFERENCE_NAME', similarity: 1 }], createdAt: new Date().toISOString() }]
  writeStore(store); setSessionUser(verifier.id)
  await assert.rejects(getProject(a.id), (e: any) => e.status === 404)
  const detail = await getProject(b.id)
  assert.equal(JSON.stringify(detail.latestAssessment).includes('SECRET_REFERENCE_NAME'), false)
  assert.equal(JSON.stringify((await getVerificationQueue()).find((p) => p.id === b.id)?.latestAssessment).includes('SECRET_REFERENCE_NAME'), false)
})

test('mock rejection acknowledges success then denies draft to verifier', async () => {
  const store = readStore()
  const verifier = store.users.find((u) => u.id === DEMO_IDS.users.hung)!
  verifier.role = 'verifier'
  const project = store.projects.find((p) => p.coordinatorId !== verifier.id && p.treasurerId !== verifier.id)!
  project.status = 'pending_verification'
  writeStore(store); setSessionUser(verifier.id)
  assert.deepEqual(await reviewProject(project.id, { expectedSubmissionNo: (await getSubmissionHistory(project.id)).activeSubmissionNo, decision: 'reject', reason: 'Please provide more information.' }),
    { id: project.id, status: 'draft', accessLost: true })
  await assert.rejects(getProject(project.id), (e: any) => e.status === 404)
  setSessionUser(project.coordinatorId)
  assert.equal((await getProject(project.id)).permissions.actions.editDraft, true)
})
