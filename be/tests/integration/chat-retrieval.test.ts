import { knowledgeTurn } from '../helpers/knowledge-agent.ts'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { before, after, test } from 'node:test'
import { buildChatChunks, createIndex, retrieve } from '../../src/modules/chat/chat.retrieval.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { projects, users } from '../../src/infrastructure/database/schema.ts'
import { fixtureEmbedder } from '../helpers/chat-fixture.ts'

let opened: Awaited<ReturnType<typeof openDb>>
let coordinatorId: string
before(async () => {
  opened = await openDb(null)
  coordinatorId = (await opened.db.insert(users).values({ email: 'retrieval@fixture.test', displayName: 'Fixture' }).returning())[0].id
})
after(async () => { await opened?.close() })

test('pgvector finds a source outside top 12 using the async embedder contract', async () => {
  const rows = await opened.db.insert(projects).values(Array.from({ length: 15 }, (_, i) => ({
    name: i === 0 ? 'Mùa Sen Tím' : 'Vườn Cây ' + i,
    goal: i === 0 ? 'Trồng sen cho học sinh.' : 'Trồng cây xanh.',
    status: 'published' as const, beneficiaryGroup: 'Học sinh', location: 'Thủ Đức',
    startDate: '2026-09-01', endDate: '2026-10-01', coordinatorId,
  }))).returning()
  const chunks = buildChatChunks(rows.map((row) => ({ ...row, needs: [] })))
  await createIndex(opened.db, fixtureEmbedder, chunks)
  const sources = await retrieve(opened.db, fixtureEmbedder, 'Mục tiêu dự án Mua Sen Tim là gì?')
  assert.equal(sources[0]?.id, 'project:' + rows[0].id + ':chunk-1')
  assert.equal(sources[0]?.url, '/projects/' + rows[0].id)
  assert.ok(sources[0]?.excerpt.includes('Trồng sen cho học sinh'))
})

test('long document chunks retain stable IDs and overlap without truncation', () => {
  const id = randomUUID()
  const chunks = buildChatChunks([{ id, name: 'Dự án Hoa Sáng', goal: 'Trồng cây cho học sinh. '.repeat(70),
    status: 'published', beneficiaryGroup: 'Học sinh', location: 'Thủ Đức',
    startDate: '2026-09-01', endDate: '2026-10-01', needs: [],
  }]).filter((chunk) => chunk.projectId === id)
  assert.ok(chunks.length > 1)
  assert.deepEqual(chunks.map((chunk) => chunk.id), chunks.map((_, i) => 'project:' + id + ':chunk-' + (i + 1)))
  assert.ok(chunks.every((chunk) => chunk.content.length < 1000 && chunk.url === '/projects/' + id))
})

test('guide retrieval uses persisted vectors without any project recheck', async (t) => {
  await createIndex(opened.db, fixtureEmbedder, buildChatChunks([]))
  const sources = await retrieve(opened.db, fixtureEmbedder, 'Cách tạo dự án trên GOM NẮNG?')
  assert.equal(sources[0]?.id, 'guide:create-project')
  const selects = t.mock.method(opened.db, 'select')
  let beforeSynthesis = 0
  const result = await knowledgeTurn(opened.db, { message: 'Cách tạo dự án?', history: [] }, () => {
    beforeSynthesis = selects.mock.callCount()
    return 'Bạn có thể tạo dự án theo hướng dẫn [1].'
  })
  assert.equal(beforeSynthesis, 2)
  assert.equal(selects.mock.callCount(), 2)
  assert.equal(result.kind, 'reply')
  assert.equal(result.sources[0]?.id, 'guide:create-project')
})

test('the indexed contribution FAQ includes its answer and links to its own help anchor', async () => {
  const question = 'Vì sao khoản góp chưa hiện trong tiến độ?'
  const vector = (text: string) => Array.from({ length: 1024 }, (_, i) =>
    i === (text.startsWith(question) ? 0 : 1) ? 1 : 0)
  const embedder = {
    ...fixtureEmbedder,
    model: 'help-faq-fixture',
    async embedDocuments(texts: string[]) { return texts.map(vector) },
    async embedQuery(text: string) { return { embedding: vector(text), tokens: null } },
  }
  await createIndex(opened.db, embedder, buildChatChunks([]))
  const sources = await retrieve(opened.db, embedder, question)
  assert.equal(sources[0]?.id, 'guide:faq-tien-chua-len-tien-do')
  assert.equal(sources[0]?.url, '/help#faq-tien-chua-len-tien-do')
  assert.match(sources[0]?.excerpt ?? '', /xác nhận đã nhận/)
})

test('listing requests use retrieval and call the model with bounded sources', async () => {
  let called = false
  const publicProjects = Array.from({ length: 7 }, (_, i) => ({
    id: randomUUID(), name: 'Dự án công khai ' + (i + 1), goal: 'Mục tiêu ' + (i + 1),
    status: 'published' as const, beneficiaryGroup: 'Học sinh', location: 'Thủ Đức',
    startDate: '2026-09-01', endDate: '2026-10-01', needs: [],
  }))
  await opened.db.insert(projects).values(publicProjects.map(({ needs: _needs, ...project }) => ({ ...project, coordinatorId })))
  await createIndex(opened.db, fixtureEmbedder, buildChatChunks(publicProjects))
  const result = await knowledgeTurn(opened.db, { message: 'cho tôi thông tin về các dự án hiện có đi', history: [] }, data => {
    called = true
    assert.ok(JSON.parse(data).length <= 5)
    return 'Một kết quả tìm được [1].'
  })
  assert.equal(result.kind, 'reply')
  assert.equal(result.sources.length, 1)
  assert.equal(called, true)
})
test('no relevant vector cannot generate an unsupported answer or a project recheck', async (t) => {
  await createIndex(opened.db, fixtureEmbedder, buildChatChunks([]))
  const selects = t.mock.method(opened.db, 'select')
  let beforeSynthesis = 0
  const result = await knowledgeTurn(opened.db, { message: 'Giá vàng quốc tế hôm nay là bao nhiêu?', history: [] }, () => {
    beforeSynthesis = selects.mock.callCount()
    return 'Sai [1].'
  })
  assert.equal(beforeSynthesis, 2)
  assert.equal(selects.mock.callCount(), 2)
  assert.equal(result.kind, 'clarification')
  assert.deepEqual(result.sources, [])
  assert.doesNotMatch(result.message, /Sai/)
})
test('invalid model citations are not published', async () => {
  const result = await knowledgeTurn(opened.db, { message: 'Cách tạo dự án?', history: [] }, () => 'Hãy tạo dự án [99].')
  assert.equal(result.kind, 'partial')
  assert.equal(result.reasonCode, 'CHAT_CITATION_INVALID')
  assert.doesNotMatch(result.message, /99/)
})
