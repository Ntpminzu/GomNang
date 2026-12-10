import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/pglite'
import { openPglite } from '../../src/infrastructure/database/pglite.ts'
import { projects, verificationSubmissions } from '../../src/infrastructure/database/schema.ts'
import { backfillProjectAddresses, fillLegacyProjectAddress } from '../../src/modules/projects/project-address.backfill.ts'
import { listSummaries } from '../../src/modules/projects/projects.repository.ts'

test('0041 preserves published projects and historic snapshots, and conservative backfill can be retried', async (t) => {
  const { client, close } = await openPglite(null)
  t.after(close)
  const db = drizzle(client)
  const folder = fileURLToPath(new URL('../../drizzle', import.meta.url))
  const migrations = readMigrationFiles({ migrationsFolder: folder })
  for (const migration of migrations.slice(0, 41)) await client.exec(migration.sql.join('\n'))

  const { rows: [owner] } = await client.query<{ id: string }>(
    "insert into users (email, display_name) values ('legacy_address@example.test', 'Owner') returning id",
  )
  const { rows: [certain, partial, province, unknown] } = await client.query<{ id: string; location: string }>(
    "insert into projects (name,goal,beneficiary_group,location,start_date,end_date,coordinator_id,status)" +
    " select 'Legacy project','Legacy goal','Students',v.location,'2027-01-01','2027-01-02',$1,'published'" +
    " from unnest($2::text[]) as v(location) returning id,location",
    [owner.id, ['Trường UTE, Phường Linh Xuân, HCM', 'Phường Linh Xuân, HCM', 'Quận Gò Vấp, HCM', 'Trường mang tên HCM']],
  )
  const [historic] = await db.insert(verificationSubmissions).values({
    projectId: certain.id, submittedBy: owner.id, submissionNo: 1,
    snapshot: {
      name: 'Legacy project', goal: 'Legacy goal', beneficiaryGroup: 'Students', location: certain.location,
      startDate: '2027-01-01', endDate: '2027-01-02', treasurerId: null, payout: null, bankName: null, needItems: [],
    },
    ruleAssessment: { verdict: 'PASS', signals: [], similarProjects: [] },
  }).returning()
  for (const migration of migrations.slice(41)) await client.exec(migration.sql.join('\n'))
  const before = await listSummaries(db, ['published'])
  assert.equal(before.length, 4)
  assert.ok(before.every((item) => item.address === null))
  await assert.rejects(db.update(projects).set({ wardCode: '123' }).where(eq(projects.id, certain.id)))
  await assert.rejects(db.update(projects).set({ addressDetail: 'New detail' }).where(eq(projects.id, certain.id)))
  await assert.rejects(db.update(projects).set({ addressDetail: ' ', wardCode: '26800' }).where(eq(projects.id, certain.id)))

  const preview = await backfillProjectAddresses(db)
  assert.deepEqual([preview.scanned, preview.ward_known, preview.province_only, preview.unknown], [4, 2, 1, 1])
  assert.equal(preview.incompleteDetail, 1)
  assert.equal(preview.updated, 0)
  t.diagnostic('Preview on four fixtures: ' + JSON.stringify(preview))
  assert.deepEqual(await listSummaries(db, ['published']), before)

  await db.update(projects).set({ location: 'Vừa sửa địa chỉ' }).where(eq(projects.id, unknown.id))
  assert.equal(await fillLegacyProjectAddress(db, unknown, '26800', 'Địa chỉ đã đọc'), false)
  const applied = await backfillProjectAddresses(db, true)
  assert.equal(applied.updated, 2)
  assert.equal((await backfillProjectAddresses(db, true)).updated, 0)

  const after = new Map((await listSummaries(db, ['published'])).map((item) => [item.id, item]))
  assert.equal(after.get(certain.id)?.location, certain.location)
  assert.equal(after.get(certain.id)?.address?.detail, 'Trường UTE')
  assert.equal(after.get(partial.id)?.address?.detail, null)
  assert.equal(after.get(partial.id)?.address?.wardCode, '26800')
  assert.equal(after.get(province.id)?.address, null)
  assert.equal(after.get(unknown.id)?.location, 'Vừa sửa địa chỉ')
  assert.equal(after.get(unknown.id)?.address, null)
  assert.deepEqual(await db.select().from(verificationSubmissions), [historic])
})
