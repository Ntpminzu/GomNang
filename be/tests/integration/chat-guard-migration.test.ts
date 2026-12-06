import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('guard migration preserves old metadata, identity and RLS and accepts clarification', async () => {
  const file = new URL('../../drizzle/0032_chat_input_guard.sql', import.meta.url)
  assert.ok(existsSync(file), 'additive guard migration must exist')
  const db = new PGlite()
  try {
    for (const name of ['0012_us7_chat_requests', '0013_chat_log_sequence', '0014_chat_embedding_tokens']) {
      await db.exec(readFileSync(new URL(`../../drizzle/${name}.sql`, import.meta.url), 'utf8'))
    }
    const insert = (status: string, uuid: string | null = null) => db.query(`insert into chat_requests
      (embedding_model,prompt_version,query_prompt_version,status,reason_code,http_status,started_at,finished_at,latency_ms${uuid ? ',correlation_id' : ''})
      values ('fixture','v1','q1',$1,'fixture',200,now(),now(),1${uuid ? ',$2' : ''}) returning request_id`, uuid ? [status, uuid] : [status])
    await insert('answered')
    const before = await db.query('select to_jsonb(t) as row from chat_requests t order by request_id')
    await db.exec(readFileSync(file, 'utf8'))
    const after = await db.query("select to_jsonb(t) - ARRAY['correlation_id','guard_version','guard_metadata'] as row from chat_requests t order by request_id")
    assert.deepEqual(after.rows, before.rows)
    assert.deepEqual((await db.query('select guard_metadata,correlation_id from chat_requests')).rows, [{ guard_metadata: null, correlation_id: null }])
    assert.deepEqual((await insert('clarification', '00000000-0000-4000-8000-000000000001')).rows, [{ request_id: 2 }])
    await assert.rejects(insert('clarification', '00000000-0000-4000-8000-000000000001'))
    await assert.rejects(insert('invalid'))
    assert.equal((await db.query<{ enabled: boolean }>("select relrowsecurity as enabled from pg_class where oid='chat_requests'::regclass")).rows[0].enabled, true)
  } finally { await db.close() }
})
