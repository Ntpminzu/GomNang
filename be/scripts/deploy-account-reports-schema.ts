import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPool } from '../src/infrastructure/database/postgres.ts'
import { localMigrations, migrationCount } from '../src/infrastructure/database/migration-status.ts'

const TARGET = { index: 37, tag: '0037_account-lock-and-project-reports' } as const

export function accountReportsDeploymentState(count: number) {
  const migrations = localMigrations()
  assert.ok(migrations.length > TARGET.index, 'GUARD_LOCAL_BASELINE_MISMATCH')
  assert.equal(migrations[TARGET.index].tag, TARGET.tag, 'GUARD_LOCAL_BASELINE_MISMATCH')
  assert.ok(count >= TARGET.index && count <= migrations.length, 'GUARD_DATABASE_BASELINE_MISMATCH')
  return count === TARGET.index ? 'pending' : 'current'
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) throw new Error('DATABASE_URL_REQUIRED')
  const target = new URL(databaseUrl)
  const apply = process.argv.includes('--apply')
  const ephemeral = process.argv.includes('--ephemeral')
  if (ephemeral && (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !target.pathname.startsWith('/gomnang_guard_'))) throw new Error('EPHEMERAL_TARGET_REJECTED')
  const pool = createPool(databaseUrl)
  const client = await pool.connect()
  let committed = false
  const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"'
  try {
    await client.query('BEGIN')
    await client.query("SET LOCAL lock_timeout='5s'")
    await client.query("SET LOCAL statement_timeout='60s'")
    await client.query('select pg_advisory_xact_lock(71502026)')
    const count = await migrationCount(client)
    if (accountReportsDeploymentState(count) === 'current') {
      console.log(JSON.stringify({ status: 'already_current', migrations: count })); return
    }
    const tables = (await client.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' order by tablename")).rows.map(row => row.tablename)
    async function snapshot() {
      const result: Record<string, { count: number; digest: string }> = {}
      for (const table of tables) {
        // 0037 chỉ thêm cột users.locked_at (null) và bảng project_reports mới.
        const expression = table === 'users' ? "to_jsonb(t) - 'locked_at'" : 'to_jsonb(t)'
        const rows = (await client.query(`select ${expression} as row from public.${quote(table)} t order by (${expression})::text`)).rows
        result[table] = { count: rows.length, digest: createHash('sha256').update(JSON.stringify(rows)).digest('hex') }
      }
      return result
    }
    if (!apply) {
      console.log(JSON.stringify({ status: 'preview', migration: TARGET.tag, before: await snapshot(), requiresApply: true, requiresBackup: !ephemeral })); return
    }
    await client.query('LOCK TABLE ' + tables.map(t => `public.${quote(t)}`).concat(['drizzle.__drizzle_migrations']).join(',') + ' IN SHARE MODE')
    const before = await snapshot()
    let backupPath: string | null = null
    if (!ephemeral) {
      const directory = fileURLToPath(new URL('../.data/khanh-0037-backups/' + new Date().toISOString().replace(/[:.]/g, '-') + '/', import.meta.url))
      mkdirSync(directory, { recursive: true }); backupPath = join(directory, 'application.dump')
      const bin = process.env.PG_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '')
      const executable = (name: string) => bin ? join(bin, name + (process.platform === 'win32' ? '.exe' : '')) : name
      const env = { ...process.env, PGHOST: target.hostname, PGPORT: target.port || '5432', PGUSER: decodeURIComponent(target.username),
        PGPASSWORD: decodeURIComponent(target.password), PGDATABASE: decodeURIComponent(target.pathname.slice(1)),
        PGSSLMODE: target.hostname.endsWith('.supabase.com') || target.hostname.endsWith('.supabase.co') ? 'verify-full' : 'prefer',
        PGSSLROOTCERT: fileURLToPath(new URL('../certs/prod-ca-2021.crt', import.meta.url)) }
      const id = (await client.query('select pg_export_snapshot() as id')).rows[0].id
      // PG_DUMP_DOCKER=<image> chạy pg_dump/pg_restore trong container khi máy không cài PostgreSQL; mật khẩu đi qua biến môi trường, không nằm trong tham số.
      const image = process.env.PG_DUMP_DOCKER
      const tool = (name: string, args: string[], timeout: number) => image
        ? spawnSync('docker', ['run', '--rm', ...['PGHOST', 'PGPORT', 'PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGSSLMODE'].flatMap((key) => ['-e', key]),
          '-e', 'PGSSLROOTCERT=/certs/prod-ca-2021.crt', '-v', fileURLToPath(new URL('../certs/', import.meta.url)) + ':/certs:ro', '-v', directory + ':/backup',
          image, name, ...args.map((arg) => arg.replace(backupPath!, '/backup/application.dump'))], { env, windowsHide: true, encoding: 'utf8', timeout })
        : spawnSync(executable(name), args, { env, windowsHide: true, encoding: 'utf8', timeout })
      const dump = tool('pg_dump', ['--no-password', '--format=custom', '--schema=public', '--schema=drizzle', '--snapshot=' + id, '--file=' + backupPath], 180_000)
      if (dump.status !== 0) console.error('pg_dump failed:', (dump.stderr ?? '').replace(/postgres(ql)?:\/\/\S+/g, '<url>').slice(0, 400))
      assert.equal(dump.status, 0, 'GUARD_BACKUP_FAILED')
      assert.ok(statSync(backupPath).size > 0, 'GUARD_BACKUP_EMPTY')
      const inspect = tool('pg_restore', ['--list', backupPath], 60_000)
      assert.equal(inspect.status, 0, 'GUARD_BACKUP_LIST_FAILED')
      for (const table of [...tables, '__drizzle_migrations']) assert.ok(inspect.stdout.split('\n').some(line => line.includes('TABLE DATA ') && line.includes(' ' + table + ' ')), 'GUARD_BACKUP_INCOMPLETE')
      writeFileSync(join(directory, 'manifest.json'), JSON.stringify({ before, archiveListValidated: true, restoreRehearsed: false }, null, 2))
    }
    const migration = localMigrations()[TARGET.index]
    for (const statement of migration.sql) if (statement.trim()) await client.query(statement)
    await client.query('insert into drizzle.__drizzle_migrations(hash,created_at) values($1,$2)', [migration.hash, migration.folderMillis])
    assert.deepEqual(await snapshot(), before, 'GUARD_EXISTING_DATA_CHANGED')
    assert.equal(await migrationCount(client), count + 1)
    assert.equal((await client.query("select relrowsecurity from pg_class where oid='public.project_reports'::regclass")).rows[0].relrowsecurity, true)
    await client.query('COMMIT'); committed = true
    console.log(JSON.stringify({ status: 'committed', migrations: count + 1, backupPath, existingDataPreserved: true }))
  } finally {
    if (!committed) await client.query('ROLLBACK')
    client.release(); await pool.end()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => { console.error('ACCOUNT_REPORTS_SCHEMA_DEPLOY_FAILED:', /^[A-Z_]+/.exec(String(error?.message))?.[0] ?? 'see preview/baseline/backup', '(no database URL or row data logged)'); process.exitCode = 1 })
}
