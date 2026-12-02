import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { eq, sql } from 'drizzle-orm'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { auditLog, contributions, moneyContributions, needItems, projects } from '../../src/infrastructure/database/schema.ts'
import { expenseFixture, expectError } from '../helpers/expense-fixture.ts'

test('SCRUM-30 checks the disposition plan under the project lock and preserves prior contributions', async (t) => {
  const s = await expenseFixture(t)
  const reason = 'Dự án không thể tiếp tục theo lịch đã công bố.'
  const dispositionPlan = 'Hoàn lại số tiền đã nhận theo sao kê.'
  const make = (name: string) => s.makeProject(name, 100_000, false)
  const cancel = (target: { path: string }, plan?: string) => s.post(target.path + '/cancel', { reason: ' ' + reason + ' ', dispositionPlan: plan }, s.owner)
  async function required(response: Response) {
    assert.equal(response.status, 422, await response.clone().text())
    const { error } = await response.json() as { error: { code: string; details: Record<string, string> } }
    assert.equal(error.code, 'VALIDATION_FAILED')
    assert.ok(error.details.dispositionPlan)
  }
  async function legacy(target: Awaited<ReturnType<typeof make>>, kind: 'money' | 'goods' | 'labor', status: 'confirmed' | 'committed' | 'delivered', ownerDeclared = false) {
    const [need] = await s.db.insert(needItems).values({ projectId: target.id, label: randomUUID(), kind,
      unit: kind === 'money' ? 'VND' : kind === 'goods' ? 'hộp' : 'giờ', targetQty: 10, position: 1 }).returning()
    const [row] = await s.db.insert(contributions).values({ projectId: target.id, needItemId: need.id,
      contributorId: ownerDeclared ? s.owner.id : s.donor.id, ownerDeclarationKey: ownerDeclared ? randomUUID() : null,
      quantity: 1, status }).returning()
    return row
  }
  async function bill(target: Awaited<ReturnType<typeof make>>, status: 'submitted' | 'needs_info' | 'confirmed') {
    const [row] = await s.db.insert(moneyContributions).values({ projectId: target.id, needItemId: target.needId,
      contributorId: s.donor.id, amountVnd: 125_000, anonymous: true, status, idempotencyKey: randomUUID(), requestFingerprint: 'test',
      ...(status === 'confirmed' ? { confirmedBy: s.owner.id, confirmedAt: new Date() } : {}) }).returning()
    return row
  }
  const confirm = (id: string) => s.patch(`/api/money-contributions/${id}`, { action: 'confirm' }, s.owner)

  await t.test('all three confirmed money sources and received goods require a plan', async () => {
    for (const source of ['bill', 'owner', 'legacy', 'goods']) {
      const target = await make('Confirmed ' + source)
      if (source === 'bill') await bill(target, 'confirmed')
      else await legacy(target, source === 'goods' ? 'goods' : 'money', 'confirmed', source === 'owner')
      await required(await cancel(target))
      await required(await cancel(target, '   '))
      await required(await cancel(target, 'a'.repeat(9)))
      await required(await cancel(target, 'a'.repeat(1001)))
      const response = await cancel(target, '  ' + dispositionPlan + '  ')
      assert.equal(response.status, 200, await response.clone().text())
      const detail = await response.json() as ProjectDetail
      assert.equal(detail.dispositionPlan, dispositionPlan)
      assert.equal(detail.status, 'cancelled')
      const guest = await s.detail(target.path)
      assert.equal(guest.dispositionPlan, dispositionPlan)
      assert.equal(guest.auditLog.find((row) => row.entityType === 'project' && row.toState === 'cancelled')?.reason, reason)
      await expectError(await cancel(target, dispositionPlan), 409, 'PROJECT_NOT_CANCELLABLE')
    }
  })

  await t.test('labor and pending bills do not require a plan, even if an old bill settles later', async () => {
    const target = await make('Pending bill only')
    const awaiting = await bill(target, 'submitted')
    const needsInfo = await bill(target, 'needs_info')
    const labor = await legacy(target, 'labor', 'confirmed')
    const commitment = await legacy(target, 'goods', 'committed')
    const delivered = await legacy(target, 'goods', 'delivered')
    const response = await cancel(target)
    assert.equal(response.status, 200, await response.clone().text())
    const detail = await response.json() as ProjectDetail
    assert.equal(detail.dispositionPlan, null)
    assert.equal(detail.contributions.find((row) => row.id === labor.id)?.status, 'confirmed')
    assert.equal(detail.contributions.find((row) => row.id === commitment.id)?.status, 'cancelled')
    assert.equal(detail.contributions.find((row) => row.id === delivered.id)?.status, 'delivered')
    assert.equal(detail.auditLog.find((row) => row.entityId === commitment.id && row.toState === 'cancelled')?.fromState, 'committed')
    await expectError(await s.post(`/api/money-contributions/${needsInfo.id}/proofs`, {}, s.donor), 409, 'PROJECT_NOT_ACCEPTING')
    const json = { needItemId: target.needId, quantity: 1 }
    await expectError(await s.post(target.path + '/contributions', json, s.donor), 409, 'PROJECT_NOT_ACCEPTING')
    assert.equal((await confirm(awaiting.id)).status, 200)
    assert.equal((await s.patch(`/api/money-contributions/${needsInfo.id}`, { action: 'withdraw' }, s.donor)).status, 200)
    const publicDetail = await s.detail(target.path)
    assert.equal(publicDetail.dispositionPlan, null)
    assert.equal(publicDetail.needs.find((need) => need.id === target.needId)?.confirmedQty, 125_000)
  })

  await t.test('permission matrix and optional plan boundaries', async () => {
    const target = await make('Optional plan')
    await expectError(await s.post(target.path + '/cancel', { reason }, s.donor), 403, 'NOT_COORDINATOR')
    for (const actor of [s.admin, s.verifier])
      await expectError(await s.post(target.path + '/cancel', { reason }, actor), 403, 'USER_ROLE_REQUIRED')
    await expectError(await s.post(target.path + '/cancel', { reason }), 401, 'AUTH_REQUIRED')
    await expectError(await s.post(target.path + '/cancel', { reason, dispositionPlan: null }, s.owner), 400, 'BAD_REQUEST')
    await required(await cancel(target, 'a'.repeat(9)))
    assert.equal((await cancel(target, 'a'.repeat(10))).status, 200)
    const second = await make('Hidden optional plan')
    await s.hide(second.id)
    await expectError(await s.post(second.path + '/cancel', { reason }, s.donor), 404, 'PROJECT_NOT_FOUND')
    assert.equal((await cancel(second, 'a'.repeat(1000))).status, 200)
    await expectError(await s.get(second.path), 404, 'PROJECT_NOT_FOUND')
    assert.equal((await s.detail(second.path, s.owner)).dispositionPlan?.length, 1000)
  })

  await t.test('failure during audit rolls back plan, status and released commitments', async () => {
    const target = await make('Rollback')
    const commitment = await legacy(target, 'goods', 'committed')
    await s.db.execute(sql.raw("create function fail_cancel_audit() returns trigger language plpgsql as $$ begin if new.entity_type = 'contribution' then raise exception 'TEST_CANCELLATION_AUDIT'; end if; return new; end $$"))
    await s.db.execute(sql.raw('create trigger fail_cancel_audit before insert on audit_log for each row execute function fail_cancel_audit()'))
    try {
      assert.equal((await cancel(target, dispositionPlan)).status, 500)
    } finally {
      await s.db.execute(sql.raw('drop trigger fail_cancel_audit on audit_log'))
    }
    const [stored] = await s.db.select().from(projects).where(eq(projects.id, target.id))
    assert.equal(stored.status, 'in_progress')
    assert.equal(stored.dispositionPlan, null)
    assert.equal((await s.db.select().from(contributions).where(eq(contributions.id, commitment.id)))[0].status, 'committed')
    assert.equal((await s.db.select().from(auditLog).where(eq(auditLog.entityId, target.id))).length, 0)
  })

  await t.test('concurrent cancel and confirmation honor the order of the shared lock', async () => {
    const target = await make('Concurrent confirmation')
    const awaiting = await bill(target, 'submitted')
    const [decision, cancellation] = await Promise.all([confirm(awaiting.id), cancel(target)])
    assert.equal(decision.status, 200)
    if (cancellation.status === 422) await required(cancellation)
    else assert.equal(cancellation.status, 200, await cancellation.text())
    const [row] = await s.db.select().from(projects).where(eq(projects.id, target.id))
    assert.equal(row.status, cancellation.status === 422 ? 'in_progress' : 'cancelled')
    assert.equal(row.dispositionPlan, null)
  })
})
