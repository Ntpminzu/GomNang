import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { createApp } from '../../src/app.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { createChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { createClassifierClient } from '../../src/modules/chat/chat.classifier.ts'
import { DEFAULT_GUARD_RUNTIME } from '../../src/modules/chat/chat.guard-runtime.ts'
import { prepareGuardContext } from '../../src/modules/chat/chat.guard-context.ts'
import { fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'
import { guardLaunchOptions } from '../../../scripts/start-chat-guard.ts'

test('launcher owns one offline worker and does not inherit application secrets', () => {
  const launch = guardLaunchOptions('C:/service', 'win32', { PATH: 'bin', JWT_SECRET: 'PRIVATE_MARKER', DATABASE_URL: 'PRIVATE_MARKER', GUARD_CPU_THREADS: '2' })
  assert.match(launch.command, /Scripts[\\/]python.exe$/)
  assert.equal(launch.env.GUARD_CPU_THREADS, '2')
  assert.equal(launch.env.HF_HUB_OFFLINE, '1')
  assert.ok(!JSON.stringify(launch).includes('PRIVATE_MARKER'))
  assert.ok(launch.args.includes('--workers')); assert.equal(launch.args.at(-1), '--no-access-log')
})
test('classifier downtime only affects chat and recovers next request without backend restart', async () => {
  let ready = false; let embeddings = 0; let generations = 0; let judges = 0
  const classifier = createServer(async (req, res) => {
    if (!ready) { res.writeHead(503).end('{}'); return }
    let body = ''; for await (const part of req) body += part
    const { texts } = JSON.parse(body)
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ model: 'dangvansam/vietnamese-prompt-injection', revision: 'a'.repeat(40), threshold: .5, label: 'SAFE', injectionScore: .1, windowCount: texts.length,
      turns: texts.map((t: { id: string }) => ({ id: t.id, label: 'SAFE', injectionScore: .1, windows: [{ index: 0, injectionScore: .1 }] })) }))
  }).listen(0, '127.0.0.1')
  await once(classifier, 'listening')
  const opened = await openDb(null)
  const guard = createChatGuard({ classifier: createClassifierClient('http://127.0.0.1:' + (classifier.address() as AddressInfo).port, 'a'.repeat(40)),
    judge: { async judge(input) { judges++; return { verdict: { decision: 'BLOCK', reasonCode: 'PRIVATE_DATA_REQUEST', contextMode: 'standalone', clarificationKind: null }, completion: fixtureCompletion(''), context: prepareGuardContext(input) } } },
  }, DEFAULT_GUARD_RUNTIME)
  const server = createApp({ db: opened.db, secret: new TextEncoder().encode('test-only-secret-01234567890123456789'), devLoginEnabled: false, today: () => '2026-11-03', chatGuard: guard,
    chatEmbedder: { ...fixtureEmbedder, async embedQuery() { embeddings++; throw new Error('must not run') } },
    agent: { name: 'fixture', timeoutMs: 5000, model: { async next() { generations++; throw new Error('unexpected generation') } } },
    chatModel: { name: 'fixture', client: { async complete() { generations++; return fixtureCompletion('') } } },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const chat = () => fetch(base + '/api/agent/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Email trong tài khoản của An?', history: [] }) })
  try {
    assert.equal((await fetch(base + '/health')).status, 200)
    for (const [method, path] of [['GET', '/api/chat/model'], ['POST', '/api/chat']]) {
      const retired = await fetch(base + path, { method })
      assert.equal(retired.status, 404)
      assert.equal((await retired.json() as {error:{code:string}}).error.code, 'NOT_FOUND')
    }
    const down = await chat(); assert.equal(down.status, 503); assert.equal(judges, 0)
    ready = true
    const recovered = await chat(); assert.equal(recovered.status, 200); assert.equal((await recovered.json() as { reasonCode: string }).reasonCode, 'PRIVATE_DATA_REQUEST')
    assert.equal(judges, 1); assert.equal(embeddings, 0); assert.equal(generations, 0)
  } finally {
    server.close(); server.closeAllConnections(); classifier.close(); classifier.closeAllConnections(); await opened.close()
  }
})
