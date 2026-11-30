// Preview mặc định; --apply chỉ triển khai bộ 0019/0020 trên nền 0018.
import assert from 'node:assert/strict'
import { createPool } from '../src/infrastructure/database/postgres.ts'
import { localMigrations, migrationCount } from '../src/infrastructure/database/migration-status.ts'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED')
const migrations = localMigrations()
assert.ok(migrations.length >= 21)
assert.equal(migrations[19].tag, '0019_majestic_carnage')
assert.equal(migrations[20].tag, '0020_admin_actions_append_only')
const pool = createPool(process.env.DATABASE_URL)
const client = await pool.connect()
const tables = ['users', 'projects', 'need_items', 'contributions', 'expenses', 'audit_log', 'assessments',
  'auth_sessions', 'oauth_identities', 'project_updates', 'files', 'chat_chunks', 'chat_requests', 'ai_requests', 'verification_submissions']
async function rowCounts() {
  const result: Record<string, number> = {}
  for (const table of tables) result[table] = Number((await client.query(`select count(*) as n from "${table}"`)).rows[0].n)
  return result
}
try {
  await client.query('BEGIN')
  await client.query('select pg_advisory_xact_lock(221124)')
  const count = await migrationCount(client)
  assert.ok(count === 19 || count >= 21, 'Expected 0018 baseline or already applied 0020')
  const pending = migrations.slice(count, 21)
  const before = await rowCounts()
  if (process.argv.includes('--apply')) {
    for (const migration of pending) {
      for (const statement of migration.sql) await client.query(statement)
      await client.query('insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)', [migration.hash, migration.folderMillis])
    }
    assert.deepEqual(await rowCounts(), before, 'Existing rows must be preserved')
    const triggerCount = Number((await client.query("select count(*) as n from pg_trigger where tgrelid='admin_actions'::regclass and not tgisinternal")).rows[0].n)
    assert.equal(triggerCount, 2)
    await client.query('COMMIT')
    console.log(JSON.stringify({ status: 'committed', applied: pending.map((m) => m.tag), rows: before }))
  } else {
    await client.query('ROLLBACK')
    console.log(JSON.stringify({ status: 'preview', pending: pending.map((m) => m.tag), rows: before }))
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error(JSON.stringify({ status: 'failed', message: (error as Error).message }))
  process.exitCode = 1
} finally { client.release(); await pool.end() }
