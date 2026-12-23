import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { agentRequests, chatRequests } from '../../src/infrastructure/database/schema.ts'
import { fixtureEmbedder, fixtureGuard } from '../helpers/chat-fixture.ts'

test('Agent correlates Guard decisions by runId and records disconnect once without writing legacy rows', { timeout: 30000 }, async () => {
  const opened = await openDb(null)
  let start!: () => void
  let stop!: () => void
  const started = new Promise<void>(resolve => { start = resolve })
  const stopped = new Promise<void>(resolve => { stop = resolve })
  const server = createApp({
    db: opened.db, secret: new TextEncoder().encode('test-only-000000000000000000000000000'),
    devLoginEnabled: false, today: () => '2026-12-22',
    chatModel: { name: 'fixture', client: null }, chatEmbedder: fixtureEmbedder,
    chatGuard: fixtureGuard,
    agent: { name: 'fixture', timeoutMs: 5000, model: {
      async next(_messages, _tools, signal) {
        start()
        return new Promise<never>((_, reject) => {
          signal!.addEventListener('abort', () => {
            stop()
            reject(signal!.reason)
          }, { once: true })
        })
      },
    } },
  }).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/agent/chat'
    const send = (message: string, signal?: AbortSignal) => fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message }), signal,
    })
    const refused = await send('JWT_SECRET=fixture-only-secret')
    const reply = await refused.json() as { runId: string; kind: string }
    assert.equal(reply.kind, 'refused')
    const [row] = await opened.db.select().from(agentRequests)
    assert.equal(row.id, reply.runId)
    assert.equal(row.guardRuns?.length, 1)
    assert.equal(row.toolCount, 0)
    assert.ok(!JSON.stringify(row).includes('fixture-only-secret'))
    const controller = new AbortController()
    const pending = send('Cách tạo dự án?', controller.signal)
    await started
    controller.abort()
    await assert.rejects(pending)
    await stopped
    for (let i = 0; i < 100; i++) {
      const rows = await opened.db.select().from(agentRequests)
      if (rows.some(item => item.outcome === 'cancelled')) break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    const rows = await opened.db.select().from(agentRequests)
    assert.deepEqual(rows.map(item => item.outcome).sort(), ['cancelled', 'completed'])
    assert.equal((await opened.db.select().from(chatRequests)).length, 0)
  } finally {
    server.close()
    server.closeAllConnections()
    await opened.close()
  }
})
