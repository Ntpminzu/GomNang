import assert from 'node:assert/strict'
import test from 'node:test'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { openPglite } from '../../src/infrastructure/database/pglite.ts'

test('0018 data upgrades through moderation schema and immutable log without data loss, repeat-safe', async () => {
  const source = fileURLToPath(new URL('../../drizzle', import.meta.url))
  const folder = mkdtempSync(join(tmpdir(), 'gomnang-moderation-'))
  mkdirSync(join(folder, 'meta'))
  const journal = JSON.parse(readFileSync(join(source, 'meta/_journal.json'), 'utf8'))
  for (const entry of journal.entries.slice(0, 19)) copyFileSync(join(source, entry.tag + '.sql'), join(folder, entry.tag + '.sql'))
  writeFileSync(join(folder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 19) }))
  const { client, close } = await openPglite(null)
  try {
    const db = drizzle(client)
    await migrate(db, { migrationsFolder: folder })
    await client.exec(`
      insert into users(id,email,display_name,bio) values ('00000000-0000-4000-8000-000000000001','old@test.test','Old owner','Preserved bio');
      insert into projects(id,name,goal,beneficiary_group,location,start_date,end_date,coordinator_id,status)
      values ('00000000-0000-4000-8000-000000000002','Old project','Old goal','People','Here','2027-01-01','2027-01-02','00000000-0000-4000-8000-000000000001','published');
    `)
    const beforeUsers = (await client.query('select * from users')).rows
    const beforeProjects = (await client.query('select * from projects')).rows
    await migrate(db, { migrationsFolder: source })
    await migrate(db, { migrationsFolder: source })
    assert.deepEqual((await client.query<Record<string, unknown>>('select * from users')).rows,
      beforeUsers.map((row) => ({ ...(row as Record<string, unknown>), locked_at: null })))
    const after = (await client.query<Record<string, unknown>>('select * from projects')).rows
    assert.deepEqual(after.map(({ hidden_at, hidden_by, hidden_reason, disposition_plan, ward_code, address_detail, ...row }) => row), beforeProjects)
    assert.equal(after[0].hidden_at, null)
    assert.equal(after[0].hidden_by, null)
    assert.equal(after[0].hidden_reason, null)
    assert.equal(after[0].disposition_plan, null)
    assert.equal(after[0].ward_code, null)
    assert.equal(after[0].address_detail, null)
    for (const table of ['project_transfer_codes', 'user_transfer_codes']) {
      assert.equal((await client.query(`select code_number from ${table}`)).rows.length, 1)
    }
    assert.equal((await client.query('select * from admin_actions')).rows.length, 0)
    const rls = (await client.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid='admin_actions'::regclass")).rows[0]
    assert.equal(rls.relrowsecurity, true)
    assert.equal(Number((await client.query<{ n: number }>('select count(*) as n from drizzle.__drizzle_migrations')).rows[0].n), journal.entries.length)
    await assert.rejects(client.exec('update projects set hidden_at = now()'), /projects_moderation_consistent/)
    assert.equal((await client.query<{ hidden_at: null }>('select hidden_at from projects')).rows[0].hidden_at, null)
  } finally { await close(); rmSync(folder, { recursive: true, force: true }) }
})
