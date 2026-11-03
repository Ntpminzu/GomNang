import { drizzle } from 'drizzle-orm/node-postgres'
import { createPool } from '../src/infrastructure/database/postgres.ts'

/** Dedicated read-only session pool: the polling deadline cannot leave an unbounded SQL query. */
export function openEvaluationDatabase(databaseUrl: string, poolFactory: typeof createPool = createPool) {
  const target = new URL(databaseUrl)
  if (target.port === '6543' || target.searchParams.get('pgbouncer') === 'true') throw new Error('EVAL_DATABASE_SESSION_REQUIRED')
  const pool = poolFactory(databaseUrl, { max: 1, connectionTimeoutMillis: 1000, query_timeout: 2000, application_name: 'gomnang-guard-eval',
    async onConnect(client) {
      await client.query("SET statement_timeout = '1500ms'")
      await client.query('SET default_transaction_read_only = on')
    },
  })
  pool.on('error', () => {}) // Lookup failure becomes inconclusive; never print a raw DB error/URL.
  return { db: drizzle(pool), close: () => pool.end() }
}
