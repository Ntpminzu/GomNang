// Preview mặc định, --apply ghi migration bio sau nền 0017.
import assert from 'node:assert/strict'
import { createPool } from '../src/infrastructure/database/postgres.ts'
import { localMigrations, migrationCount } from '../src/infrastructure/database/migration-status.ts'

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED')
const migrations = localMigrations()
assert.equal(migrations.length, 19)
assert.equal(migrations[18].tag, '0018_slow_ultimates')
const pool = createPool(process.env.DATABASE_URL)
const client = await pool.connect()
try {
  await client.query('BEGIN')
  await client.query('select pg_advisory_xact_lock(221124)')
  const count = await migrationCount(client)
  assert.ok(count === 18 || count === 19, 'Expected 0017 baseline or already applied 0018')
  const before = (await client.query('select count(*)::integer as n from users')).rows[0].n
  if (process.argv.includes('--apply')) {
    for (const migration of migrations.slice(count)) {
      for (const statement of migration.sql) await client.query(statement)
      await client.query('insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)', [migration.hash, migration.folderMillis])
    }
    assert.equal((await client.query('select count(*)::integer as n from users')).rows[0].n, before)
    assert.equal((await client.query('select count(*)::integer as n from users where bio is null')).rows[0].n, 0)
    await client.query('COMMIT')
    console.log(JSON.stringify({ status: 'committed', applied: migrations.slice(count).map((m) => m.tag), users: before }))
  } else {
    await client.query('ROLLBACK')
    console.log(JSON.stringify({ status: 'preview', pending: migrations.slice(count).map((m) => m.tag), users: before }))
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {})
  console.error(JSON.stringify({ status: 'failed', message: (error as Error).message }))
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
