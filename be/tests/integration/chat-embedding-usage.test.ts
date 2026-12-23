import { knowledgeTurn } from '../helpers/knowledge-agent.ts'
import { fixtureGuard } from '../helpers/chat-fixture.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOllamaEmbedder } from '../../src/modules/chat/chat.embedding.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { buildChatChunks, createIndex } from '../../src/modules/chat/chat.retrieval.ts'
import { fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('embedding usage accepts nonnegative integers and preserves vector-only document contract', async () => {
  for (const usage of [15, 0, undefined, null, -1, 1.5, '15', Number.MAX_SAFE_INTEGER + 1]) {
    const vector = Array(1024).fill(0)
    const embedder = createOllamaEmbedder('http://fixture', 'test', async () => Response.json({ embeddings: [vector], prompt_eval_count: usage }))
    const result = await embedder.embedQuery('Question')
    assert.deepEqual(result.embedding, vector)
    assert.equal(result.tokens, usage === 15 || usage === 0 ? usage : null)
    assert.deepEqual(await embedder.embedDocuments(['Document']), [vector])
    assert.deepEqual(await embedder.embedDocuments([]), [])
  }
})
test('failed query embedding is recorded as a failed Agent tool without evidence', async () => {
  const opened = await openDb(null)
  try {
    await createIndex(opened.db, fixtureEmbedder, buildChatChunks([]))
    const result = await knowledgeTurn(opened.db, { message: 'Cách tạo dự án?', history: [] }, () => '', {
      ...fixtureEmbedder, async embedQuery() { throw new Error('embedding failed') },
    })
    assert.equal(result.steps[0].status, 'error')
    assert.deepEqual(result.sources, [])
  } finally { await opened.close() }
})
