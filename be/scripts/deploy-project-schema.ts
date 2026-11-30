// Mặc định preview. --apply ghi migration 0016/0017 trong cùng transaction.
import assert from 'node:assert/strict'
import { createPool } from '../src/infrastructure/database/postgres.ts'
import { localMigrations, migrationCount } from '../src/infrastructure/database/migration-status.ts'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL_REQUIRED')
const migrations = localMigrations()
assert.ok(migrations.length >= 18, 'Expected reviewed migrations through 0017')
assert.equal(migrations[16].tag, '0016_handy_sphinx')
assert.equal(migrations[17].tag, '0017_normalize_money_units')
const apply = process.argv.includes('--apply')
const tables = [
  'users', 'projects', 'need_items', 'contributions', 'expenses', 'audit_log',
  'assessments', 'auth_sessions', 'oauth_identities', 'project_updates',
  'files', 'chat_chunks', 'chat_requests', 'ai_requests',
] as const
const pool = createPool(databaseUrl)
const client = await pool.connect()

async function rowCounts() {
  const counts: Record<string, number> = {}
  for (const table of tables)
    counts[table] = Number((await client.query(`select count(*) as n from "${table}"`)).rows[0].n)
  return counts
}

try {
  await client.query('BEGIN')
  await client.query('select pg_advisory_xact_lock(221124)')
  const count = await migrationCount(client)
  assert.ok(count === 16 || count >= 18, 'Expected baseline 0015 or already applied 0017')
  const pending = migrations.slice(count, 18)
  const before = await rowCounts()
  if (!apply) {
    console.log(JSON.stringify({ status: 'preview', pending: pending.map((m) => m.tag), rows: before }))
    await client.query('ROLLBACK')
  } else {
    for (const migration of pending) {
      for (const statement of migration.sql) await client.query(statement)
      await client.query('insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)', [migration.hash, migration.folderMillis])
    }
    assert.deepEqual(await rowCounts(), before, 'Existing row counts must be preserved')
    await client.query('COMMIT')
    console.log(JSON.stringify({ status: 'committed', applied: pending.map((m) => m.tag), rows: before }))
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error(JSON.stringify({ status: 'failed', message: (error as Error).message }))
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
