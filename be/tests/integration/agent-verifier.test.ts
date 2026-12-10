import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { DEMO_IDS, DEMO_USERS } from '@gomnang/domain/demo-data.ts'
import { createVerifierTools } from '../../src/modules/chat/agent-verifier.ts'
import { confirmDraft } from '../../src/modules/chat/agent-actions.service.ts'
import { reviewProjectInTransaction, submitProject } from '../../src/modules/verification/verification.service.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { seedIfEmpty } from '../../src/infrastructure/database/seed.ts'
import { projects as projectTable, users, verificationDecisions } from '../../src/infrastructure/database/schema.ts'
import * as projects from '../../src/modules/projects/projects.repository.ts'
import * as contributions from '../../src/modules/contributions/contributions.repository.ts'
import * as verification from '../../src/modules/verification/verification.repository.ts'
import * as userRepository from '../../src/modules/users/users.repository.ts'
import * as audit from '../../src/infrastructure/audit/audit.repository.ts'
import { fixtureEmbedder, fixtureGuard } from '../helpers/chat-fixture.ts'
import { agentFixtures } from '../helpers/agent-fixture.ts'

test('Verifier reads the selected submission and only prepares a decision they explicitly chose', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  await seedIfEmpty(db)
  await db.insert(users).values([agentFixtures.verifier, agentFixtures.admin])
  const projectId = DEMO_IDS.projects.boKenh
  const deps = {
    db, projects, contributions, verification, users: userRepository, audit,
    secret: new Uint8Array(32), devLoginEnabled: true, today: () => '2026-09-01',
    chatGuard: fixtureGuard, chatModel: { name: 'test', client: null }, chatEmbedder: fixtureEmbedder,
  }
  const actions = { ...deps, review: reviewProjectInTransaction.bind(null, deps) }
  const tools = createVerifierTools(deps)
  const verifier = DEMO_USERS.find(user => user.role === 'verifier')!
  const context = { kind: 'verification' as const, projectId, expectedSubmissionNo: null }
  const request = { message: 'Rà hồ sơ', context }
  assert.ok((await tools.getVerificationDossier!({}, request, verifier)).message)
  const project = await projects.findProject(db, projectId)
  const coordinator = { ...verifier, id: project!.coordinatorId }
  await assert.rejects(tools.getVerificationDossier!({}, request, coordinator), { code: 'CONFLICT_OF_INTEREST' })
  await assert.rejects(tools.getVerificationDossier!({}, {
    ...request, context: { ...context, expectedSubmissionNo: 1 },
  }, verifier), { code: 'SUBMISSION_CHANGED' })

  // Verifier's question is deliberately phrased as a question even though it contains "trả hồ sơ".
  const args = { projectId, expectedSubmissionNo: null, reason: 'Cần làm rõ nhóm thụ hưởng' }
  await assert.rejects(tools.prepareReview!(args, { ...request, message: 'Có nên trả hồ sơ?' }, verifier), { code: 'AGENT_DECISION_REQUIRED' })
  await assert.rejects(tools.prepareReview!({ ...args, reason: '' }, { ...request, message: 'Trả hồ sơ' }, verifier), { code: 'REASON_REQUIRED' })

  await db.update(projectTable).set({ hiddenAt: new Date(), hiddenBy: agentFixtures.admin.id, hiddenReason: 'Fixture moderation' })
    .where(eq(projectTable.id, projectId))
  await assert.rejects(tools.getVerificationDossier!({}, request, verifier), { code: 'AGENT_TARGET_UNAVAILABLE' })
  await db.update(projectTable).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projectTable.id, projectId))

  const original = (await tools.prepareReview!(args, { ...request, context: { ...context, decision: 'approve' } }, verifier)).draft!
  const rejected = (await tools.prepareReview!(args, {
    message: 'Đổi sang trả hồ sơ vì cần làm rõ nhóm thụ hưởng.',
    context: { ...context, decision: 'approve' },
    selectedDraft: { id: original.id, version: original.version },
  }, verifier)).draft!
  assert.equal(rejected.type === 'review_project' && rejected.input.decision, 'reject')
  await assert.rejects(confirmDraft(actions, original.id, original.version, verifier), { code: 'AGENT_DRAFT_CANCELLED' })
  const competing = (await tools.prepareReview!(args, { ...request, context: { ...context, decision: 'approve' } }, agentFixtures.verifier)).draft!
  const results = await Promise.allSettled([
    confirmDraft(actions, rejected.id, 1, verifier), confirmDraft(actions, competing.id, 1, agentFixtures.verifier),
  ])
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1)
  assert.equal(results.find(row => row.status === 'rejected')?.reason.code, 'PROJECT_NOT_PENDING')
  const changes = await db.select().from(verificationDecisions).where(eq(verificationDecisions.projectId, projectId))
  assert.equal(changes.length, 1)
  assert.equal(changes[0]?.submissionNo, null)
  await assert.rejects(tools.getVerificationDossier!({}, request, verifier), { code: 'AGENT_TARGET_UNAVAILABLE' })
  if (changes[0]?.decision === 'reject') {
    const owner = DEMO_USERS.find(user => user.id === project!.coordinatorId)!
    await assert.rejects(submitProject(deps, projectId, owner), { code: 'VALIDATION_FAILED' })
    await db.update(projectTable).set({
      wardCode: '26800', addressDetail: 'Điểm tập kết', location: 'Điểm tập kết, Phường Linh Xuân, Thành phố Hồ Chí Minh',
    }).where(eq(projectTable.id, projectId))
    await submitProject(deps, projectId, owner)
    const latest = await verification.findLatestSubmissionNo(db, projectId)
    assert.equal(latest, 1)
    await assert.rejects(tools.getVerificationDossier!({}, request, verifier), { code: 'SUBMISSION_CHANGED' })
  }
})
