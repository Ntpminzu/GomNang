import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openPglite } from '../../src/infrastructure/database/pglite.ts'
import { localMigrations } from '../../src/infrastructure/database/migration-status.ts'

test('tracking migration adds separate content storage with RLS while preserving older chat rows', async () => {
  const { client, close } = await openPglite(null)
  try {
    const migrations = localMigrations()
    const index = migrations.findIndex(m => m.tag.endsWith('_chat_admin_tracking'))
    assert.ok(index > 0, 'The tracking migration must be in the journal')
    for (const migration of migrations.slice(0, index)) {
      for (const statement of migration.sql) if (statement.trim()) await client.exec(statement)
    }
    await client.exec(`INSERT INTO chat_requests (embedding_model, prompt_version, query_prompt_version, status, reason_code, http_status, started_at, finished_at, latency_ms)
      VALUES ('base-embed','base-prompt','base-query','answered','RAG_ANSWERED',200,now(),now(),10)`)
    const before = (await client.query('select to_jsonb(t) as row from chat_requests t')).rows
    await client.exec('create role anon; create role authenticated; alter default privileges grant all on tables to public, anon, authenticated')
    for (const statement of migrations[index].sql) if (statement.trim()) await client.exec(statement)
    assert.deepEqual((await client.query("select to_jsonb(t) - 'stage_timings_ms' as row from chat_requests t")).rows, before)
    assert.deepEqual((await client.query('select stage_timings_ms from chat_requests')).rows, [{ stage_timings_ms: null }])
    assert.deepEqual((await client.query('select request_id from chat_request_contents')).rows, [])
    const rls = await client.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid = 'chat_request_contents'::regclass")
    assert.deepEqual(rls.rows.map(r => r.relrowsecurity), [true])
    const privileges = await client.query<{ permitted: boolean }>(`
      select has_table_privilege(role_name, 'chat_request_contents', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as permitted
      from (values ('anon'), ('authenticated')) as roles(role_name)
    `)
    assert.deepEqual(privileges.rows.map(row => row.permitted), [false, false])
  } finally { await close() }
})
