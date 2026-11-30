import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { openPglite } from '../../src/infrastructure/database/pglite.ts'

const migration = readFileSync(new URL('../../drizzle/0017_normalize_money_units.sql', import.meta.url), 'utf8')
const conversion = migration.split('--> statement-breakpoint')[0]

async function legacyDb() {
  const db = new PGlite()
  await db.exec(`
    create table need_items (id text primary key, kind text, unit text, target_qty bigint, money_unit_review_required boolean default false);
    create table contributions (need_item_id text, quantity bigint);
    create table expenses (need_item_id text, amount bigint);
    insert into need_items values ('thousand', 'money', 'nghìn đồng', 100, false),
      ('million', 'money', 'triệu đồng', 3000, false), ('unknown', 'money', 'USD', 20, false),
      ('goods', 'goods', 'hop', 10, false);
    insert into contributions values ('thousand', 40), ('million', 1000);
    insert into expenses values ('thousand', 15), ('million', 200);
  `)
  return db
}

test('legacy money conversion preserves ratios, balance, flags and is repeat-safe', async () => {
  const db = await legacyDb()
  try {
    await db.exec(conversion)
    const needs = await db.query<{ id: string; unit: string; target_qty: number; money_unit_review_required: boolean }>('select * from need_items order by id')
    const byId = new Map(needs.rows.map((row) => [row.id, row]))
    assert.equal(Number(byId.get('thousand')!.target_qty), 100_000)
    assert.equal(Number(byId.get('million')!.target_qty), 3_000_000_000)
    assert.equal(byId.get('million')!.unit, 'VND')
    assert.equal(byId.get('unknown')!.money_unit_review_required, true)
    assert.equal(byId.get('goods')!.money_unit_review_required, false)
    const { rows } = await db.query<{ balance: number }>(`
      select c.quantity - e.amount as balance from contributions c
      join expenses e using (need_item_id) where c.need_item_id = 'thousand'
    `)
    assert.equal(Number(rows[0].balance), 25_000)
    await db.exec(conversion)
    const again = await db.query('select * from need_items order by id')
    assert.deepEqual(again.rows, needs.rows)
  } finally { await db.close() }
})

test('overflow fails atomically before converting any legacy quantities', async () => {
  const db = await legacyDb()
  try {
    await db.exec("update contributions set quantity = 9007199254740 where need_item_id = 'million'")
    await assert.rejects(db.exec(conversion), /MONEY_UNIT_OVERFLOW/)
    const { rows } = await db.query<{ unit: string; target_qty: number }>("select unit, target_qty from need_items where id = 'thousand'")
    assert.equal(rows[0].unit, 'nghìn đồng')
    assert.equal(Number(rows[0].target_qty), 100)
  } finally { await db.close() }
})

test('populated 0015 database upgrades through full journal once, preserving old rows', async () => {
  const originalFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))
  const folder = mkdtempSync(join(tmpdir(), 'gomnang-migration-'))
  mkdirSync(join(folder, 'meta'))
  const journal = JSON.parse(readFileSync(join(originalFolder, 'meta', '_journal.json'), 'utf8'))
  for (const entry of journal.entries.slice(0, 16))
    copyFileSync(join(originalFolder, entry.tag + '.sql'), join(folder, entry.tag + '.sql'))
  writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: journal.entries.slice(0, 16) }))
  const { client, close } = await openPglite(null)
  try {
    const db = drizzle(client)
    await migrate(db, { migrationsFolder: folder })
    await client.exec(`
      insert into users(id,email,display_name) values ('00000000-0000-4000-8000-000000000001','test@example.test','Test');
      insert into projects(id,name,goal,beneficiary_group,location,start_date,end_date,coordinator_id)
      values ('00000000-0000-4000-8000-000000000002','Test project','Test goal','People','Here','2027-01-01','2027-01-02','00000000-0000-4000-8000-000000000001');
      insert into need_items(id,project_id,label,unit,kind,target_qty,position)
      values ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','Money','triệu đồng','money',3000,0);
      insert into contributions(project_id,need_item_id,contributor_id,quantity,status)
      values ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',1000,'confirmed');
      insert into expenses(project_id,need_item_id,recorded_by,amount,description)
      values ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',200,'Old receipt');
    `)
    await migrate(db, { migrationsFolder: originalFolder })
    const values = await client.query<{ unit: string; target_qty: string }>('select unit,target_qty from need_items')
    assert.equal(Number(values.rows[0].target_qty), 3_000_000_000)
    assert.equal(values.rows[0].unit, 'VND')
    assert.equal(Number((await client.query<{ quantity: string }>('select quantity from contributions')).rows[0].quantity), 1_000_000_000)
    assert.equal(Number((await client.query<{ amount: string }>('select amount from expenses')).rows[0].amount), 200_000_000)
    assert.equal(Number((await client.query<{ n: string }>('select count(*) as n from drizzle.__drizzle_migrations')).rows[0].n), journal.entries.length)
    const oldUser = await client.query<{ bio: string; email: string }>('select bio,email from users')
    assert.equal(oldUser.rows[0].bio, '')
    assert.equal(oldUser.rows[0].email, 'test@example.test')
    await migrate(db, { migrationsFolder: originalFolder })
    assert.deepEqual((await client.query('select unit,target_qty from need_items')).rows, values.rows)
    assert.equal(Number((await client.query<{ n: string }>('select count(*) as n from projects')).rows[0].n), 1)
    assert.equal((await client.query<{ payout: unknown }>('select payout from projects')).rows[0].payout, null)
    assert.equal((await client.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid='verification_submissions'::regclass")).rows[0].relrowsecurity, true)
  } finally {
    await close()
    rmSync(folder, { recursive: true, force: true })
  }
})
