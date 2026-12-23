import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEMO_USERS } from '@gomnang/domain/demo-data.ts'
import type { Db } from '../../src/infrastructure/database/client.ts'
import { resolveChatHistory } from '../../src/modules/chat/agent.service.ts'

test('resolveChatHistory uses the transaction snapshot for User and client turns for Guest and Verifier', async () => {
  const db = new Proxy({} as Db, { get() { throw Error('must not re-query session') } })
  const input = { message: 'Còn ở Huế?', history: [{ role: 'user' as const, content: 'client' }] }
  const tracked = { requestId: crypto.randomUUID(), history: [{ role: 'user' as const, content: 'server' }] }
  for (const actor of [null, DEMO_USERS.find(u => u.role === 'verifier')!, DEMO_USERS.find(u => u.role === 'user')!]) {
    const resolved = await resolveChatHistory(db, input, actor, tracked)
    assert.deepEqual(resolved.history, actor?.role === 'user' ? tracked.history : input.history)
    assert.equal(input.history[0].content, 'client')
  }
})
