import { fixtureGuard } from '../helpers/chat-fixture.ts'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import type { Request, Response } from 'express'
import type { ChatDeps } from '../../src/modules/chat/chat.service.ts'
import { beginChatRequest, newChatRun, saveChatRequest } from '../../src/modules/chat/chat.telemetry.ts'
import { withAbort } from '../../src/modules/chat/chat.runtime.ts'
import { fixtureEmbedder } from '../helpers/chat-fixture.ts'
import { createChatGuard } from '../../src/modules/chat/chat.guard-policy.ts'
import { DEFAULT_GUARD_RUNTIME } from '../../src/modules/chat/chat.guard-runtime.ts'
import { answer as answerController } from '../../src/modules/chat/chat.controller.ts'
import { HttpError } from '../../src/common/errors/http-error.ts'

// Chỉ fake repository I/O; không mở DB hoặc nạp .env.
function fixture(fail = false) {
  const rows: Record<string, unknown>[] = []
  const db = { insert() { return { async values(row: Record<string, unknown>) {
    if (fail) throw new Error('fixture database failure with private content')
    rows.push(row)
  } } } } as unknown as ChatDeps['db']
  const deps: ChatDeps = { guard: fixtureGuard, db, model: { name: 'fixture-qwen', client: null }, embedder: fixtureEmbedder }
  const response = Object.assign(new EventEmitter(), {
    locals: {} as Record<string, unknown>, writableFinished: true, statusCode: 200,
    headers: {} as Record<string, unknown>,
    setHeader(name: string, value: unknown) { this.headers[name] = value },
  })
  return { rows, deps, response }
}

test('chat writes no pending row and saves one metadata summary after response close', () => {
  const { rows, deps, response } = fixture()
  let nextCalled = false
  beginChatRequest(deps)({} as Request, response as unknown as Response, () => { nextCalled = true })
  assert.equal(nextCalled, true)
  assert.equal(rows.length, 0)
  response.locals.chatOutcome = { status: 'answered', reasonCode: 'RAG_ANSWERED' }
  response.emit('close')
  response.emit('close')
  assert.equal(rows.length, 1)
  assert.equal('lifecycle' in rows[0], false)
  assert.equal('embeddedDocuments' in rows[0], false)
  assert.equal('requestId' in rows[0] || 'id' in rows[0], false)
  assert.equal(rows[0].status, 'answered')
  assert.equal(rows[0].requestedModel, 'fixture-qwen')
  assert.equal(rows[0].embeddingTokens, null)
  assert.ok(rows[0].finishedAt instanceof Date)
  assert.equal('message' in rows[0] || 'history' in rows[0] || 'reply' in rows[0], false)
})

test('chat correlation is server-generated and matches logged summary even on failure', () => {
  const { rows, deps, response } = fixture()
  beginChatRequest(deps)({ get: () => 'client-forged-correlation' } as unknown as Request, response as unknown as Response, () => {})
  const id = response.headers['X-Chat-Run-Id']
  assert.match(String(id), /^[a-f0-9-]{36}$/)
  assert.notEqual(id, 'client-forged-correlation')
  response.locals.chatOutcome = { status: 'failed', reasonCode: 'GUARD_UNAVAILABLE' }
  response.emit('close')
  assert.equal(rows[0].correlationId, id)
  assert.equal(rows[0].status, 'failed')
})

test('metadata saves measured embedding tokens including zero', async () => {
  const { deps, rows } = fixture()
  for (const tokens of [0, 7]) {
    const run = newChatRun(deps); run.embeddingTokens = tokens
    await saveChatRequest(deps, run, 'failed', 'CHAT_TIMEOUT', 504)
  }
  assert.deepEqual(rows.map((row) => row.embeddingTokens), [0, 7])
})

test('disconnect aborts pending chat work and saves a failed summary', async () => {
  const { rows, deps, response } = fixture()
  response.writableFinished = false
  beginChatRequest(deps)({} as Request, response as unknown as Response, () => {})
  const pending = withAbort(response.locals.chatSignal as AbortSignal, () => new Promise<void>(() => {}))
  const rejected = assert.rejects(pending,
    (error: unknown) => error instanceof Error && 'code' in error && error.code === 'CHAT_CANCELLED')
  response.emit('close')
  await rejected
  assert.equal(rows[0].status, 'failed')
  assert.equal(rows[0].httpStatus, 499)
  assert.equal(rows[0].reasonCode, 'CHAT_CANCELLED')
})

test('metadata database failure does not reject the chat result or expose the database error', async (t) => {
  const { deps } = fixture(true)
  const errors: string[] = []
  t.mock.method(console, 'error', (line: string) => { errors.push(line) })
  await assert.doesNotReject(saveChatRequest(deps, newChatRun(deps), 'answered', 'RAG_ANSWERED', 200))
  assert.ok(errors.every((line) => !line.includes('private content')))
})

test('disconnect telemetry waits for guard stage finalization before snapshot', async () => {
  const { rows, deps, response } = fixture()
  const guard = createChatGuard({ classifier: { async classify() { return new Promise(() => {}) } },
    judge: { async judge() { throw new Error('must not run') } } }, DEFAULT_GUARD_RUNTIME)
  response.writableFinished = false
  beginChatRequest(deps)({} as Request, response as unknown as Response, () => {})
  const run = response.locals.chatRun as ReturnType<typeof newChatRun>
  const work = guard.evaluate({ message: 'Cách tạo dự án?', history: [] }, run.guardMetadata, response.locals.chatSignal as AbortSignal)
  response.locals.chatWork = work
  const rejected = assert.rejects(work)
  await new Promise(r => setImmediate(r))
  response.emit('close'); await rejected
  await new Promise(r => setImmediate(r))
  const metadata = rows[0].guardMetadata as typeof run.guardMetadata
  assert.equal(metadata.classifier.status, 'failed')
  assert.equal(metadata.classifier.errorCode, 'CHAT_CANCELLED')
  assert.equal(metadata.judge.calls, 0)
  assert.ok(metadata.durationMs !== null)
})
test('already aborted controller never creates an unobserved rejected chatWork', async () => {
  const { deps, response } = fixture()
  response.locals.chatSignal = AbortSignal.abort(new HttpError(499,'CHAT_CANCELLED','cancelled'))
  response.locals.chatRun = newChatRun(deps)
  response.locals.input = {message:'Cách tạo dự án?',history:[]}
  const handled = answerController(deps)({} as Request,response as unknown as Response,()=>{})
  const work = response.locals.chatWork as Promise<unknown> | undefined
  void work?.catch(()=>{}) // Observe the old failure so the regression itself does not crash Node.
  await assert.rejects(Promise.resolve(handled),{code:'CHAT_CANCELLED'})
  assert.equal(work,undefined)
})
