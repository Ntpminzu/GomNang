import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { eq } from 'drizzle-orm'
import type { ChatSource } from '@gomnang/domain/types.ts'
import { HttpError } from '../../src/common/errors/http-error.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { chatChunks, projects, users } from '../../src/infrastructure/database/schema.ts'
import { runAgent } from '../../src/modules/chat/chat.agent.ts'
import { buildChatChunks, createIndex, retrieve } from '../../src/modules/chat/chat.retrieval.ts'
import { createReadTools } from '../../src/modules/chat/chat.tools.ts'
import { listPublicChatSources } from '../../src/modules/projects/projects.repository.ts'
import { agentFixtures, fixtureToolCall } from '../helpers/agent-fixture.ts'
import { fixtureGuard, fixtureEmbedder } from '../helpers/chat-fixture.ts'
import { knowledgeTurn } from '../helpers/knowledge-agent.ts'

const input = { message: 'Mùa sen tím làm gì?', history: [] }
const answer = 'Dự án Mùa sen tím tặng sách đến trường. [1]'
const search = fixtureToolCall('searchKnowledge', { query: 'Mùa sen tím' })

async function projectFixture(t: TestContext) {
  const { db, close } = await openDb(null)
  t.after(close)
  const [user] = await db.insert(users).values({ displayName: 'Admin', email: 'rag-admin@test.test', role: 'admin' }).returning()
  const [project] = await db.insert(projects).values({ name: 'Mùa sen tím', goal: 'Tặng sách đến trường',
    beneficiaryGroup: 'Trẻ em', location: 'Huế', startDate: '2027-01-01', endDate: '2027-01-02',
    status: 'published', coordinatorId: user.id }).returning()
  const index = () => listPublicChatSources(db).then((rows) => createIndex(db, fixtureEmbedder, buildChatChunks(rows)))
  const query = () => retrieve(db, fixtureEmbedder, 'Mùa sen tím')
  const hide = () => db.update(projects).set({ hiddenAt: new Date(), hiddenBy: user.id, hiddenReason: 'Cần kiểm tra hồ sơ.' }).where(eq(projects.id, project.id))
  const restore = () => db.update(projects).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projects.id, project.id))
  await index()
  return { db, project, index, query, hide, restore }
}

function assertNoProject(result: { message: string; sources: ChatSource[] }, projectId: string) {
  assert.deepEqual(result.sources, [])
  assert.doesNotMatch(result.message, /Mùa sen tím|tặng sách đến trường|\/projects\//i)
  assert.ok(!result.message.includes(projectId))
}

test('RAG checks hidden/deleted at retrieval and after model, restoring retained chunks only', async (t) => {
  const { db, project, index, query, hide, restore } = await projectFixture(t)
  assert.ok((await query()).some((s) => s.projectId === project.id))
  await hide()
  assert.equal((await query()).length, 0)
  assert.equal((await listPublicChatSources(db)).length, 0)
  assert.ok((await db.select().from(chatChunks).where(eq(chatChunks.projectId, project.id))).length > 0)
  await restore()
  assert.ok((await query()).length > 0)
  const result = await knowledgeTurn(db, input, async () => {
    await hide()
    return answer
  })
  assert.equal(result.kind, 'refused')
  assert.equal(result.reasonCode, 'NO_EVIDENCE')
  assertNoProject(result, project.id)
  await index()
  assert.equal((await db.select().from(chatChunks).where(eq(chatChunks.projectId, project.id))).length, 0)
  await restore()
  assert.equal((await query()).length, 0)
  await index()
  assert.ok((await query()).length > 0)
  await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id))
  assert.equal((await query()).length, 0)
  assert.equal((await listPublicChatSources(db)).length, 0)
})

test('searchKnowledge uses two selects before synthesis and rechecks projects once at the end', async (t) => {
  const { db, project } = await projectFixture(t)
  const selects = t.mock.method(db, 'select')
  let beforeSynthesis = 0
  const result = await knowledgeTurn(db, input, () => {
    beforeSynthesis = selects.mock.callCount()
    return answer
  })
  assert.equal(beforeSynthesis, 2)
  assert.equal(selects.mock.callCount(), 3)
  assert.equal(result.kind, 'reply')
  assert.equal(result.sources.length, 1)
  assert.equal(result.sources[0].url, '/projects/' + project.id)
  assert.equal(result.sources[0].citation, '[1]')
})

test('project hidden immediately after vector query reaches the model but is withheld from the response', async (t) => {
  const { db, project, hide } = await projectFixture(t)
  const client = db.$client
  assert.ok('exec' in client)
  const query = client.query.bind(client)
  // Interleave moderation after pgvector has selected the rows, before Drizzle returns them to the tool.
  let hidden = false
  t.mock.method(client, 'query', async (...args: Parameters<typeof client.query>) => {
    const result = await query(...args)
    if (args[0].includes('<=>')) {
      assert.equal(result.rows.length, 1)
      assert.ok(JSON.stringify(result.rows[0]).includes(project.id))
      await hide()
      hidden = true
    }
    return result
  })
  let seen: ChatSource[] = []
  const result = await knowledgeTurn(db, input, data => {
    seen = JSON.parse(data)
    return answer
  })
  assert.equal(hidden, true)
  assert.deepEqual(seen.map(source => source.url), ['/projects/' + project.id])
  assert.ok(!('projectId' in seen[0]))
  assert.equal(result.steps[0].resultCount, 1)
  assert.equal(result.kind, 'refused')
  assert.equal(result.reasonCode, 'NO_EVIDENCE')
  assertNoProject(result, project.id)
})

test('repeated mixed searches reuse citations and check all project chunks together at the end', async (t) => {
  const { db, project, hide } = await projectFixture(t)
  const [chunk] = await db.select().from(chatChunks).where(eq(chatChunks.projectId, project.id))
  await db.insert(chatChunks).values({ ...chunk, id: 'project:' + project.id + ':chunk-2' })
  await db.update(chatChunks).set({ embedding: chunk.embedding }).where(eq(chatChunks.id, 'guide:create-project'))
  const selects = t.mock.method(db, 'select')
  const batches: ChatSource[][] = []
  let beforeSynthesis = 0
  const result = await runAgent({
    chatDb: db, guard: fixtureGuard,
    tools: createReadTools({ db, chatDb: db, embedder: fixtureEmbedder, today: () => '2026-12-30' }),
    model: { async next(messages) {
      const last = messages.at(-1)!
      if (last.role === 'tool') batches.push(JSON.parse(last.content))
      if (batches.length < 2) return { role: 'assistant', content: '', tool_calls: [search] }
      beforeSynthesis = selects.mock.callCount()
      await hide()
      return { role: 'assistant', content: answer }
    } },
  }, input, null)
  assert.equal(beforeSynthesis, 4)
  assert.equal(selects.mock.callCount(), 5)
  assert.equal(batches.length, 2)
  assert.deepEqual(batches[0].map(s => s.id).sort(), [
    'guide:create-project', 'project:' + project.id + ':chunk-1', 'project:' + project.id + ':chunk-2',
  ])
  assert.deepEqual(batches[0].map(s => s.citation), ['[1]', '[2]', '[3]'])
  const citations = (batch: ChatSource[]) => Object.fromEntries(batch.map(s => [s.id, s.citation]))
  assert.deepEqual(citations(batches[1]), citations(batches[0]))
  assert.equal(result.kind, 'refused')
  assert.equal(result.reasonCode, 'NO_EVIDENCE')
  assertNoProject(result, project.id)
})

test('a hidden RAG project leaves only independently verified facts', async (t) => {
  const { db, project, hide } = await projectFixture(t)
  const tools = createReadTools({ db, chatDb: db, embedder: fixtureEmbedder, today: () => '2026-12-30' })
  let verified = false
  tools.getMyContributions = async () => ({
    data: [], message: 'Bạn chưa có khoản góp.', verify: async () => { verified = true },
  })
  const result = await runAgent({
    chatDb: db, guard: fixtureGuard, tools,
    model: { async next(messages) {
      if (messages.at(-1)!.role !== 'tool') {
        return { role: 'assistant', content: '', tool_calls: [fixtureToolCall('getMyContributions', {}), search] }
      }
      await hide()
      return { role: 'assistant', content: answer }
    } },
  }, input, agentFixtures.user)
  assert.equal(verified, true)
  assert.equal(result.kind, 'partial')
  assert.equal(result.reasonCode, 'NO_EVIDENCE')
  assert.match(result.message, /Bạn chưa có khoản góp/)
  assertNoProject(result, project.id)
})

test('model failure keeps its reason without exposing excerpts from a newly hidden project', async (t) => {
  const { db, project, hide } = await projectFixture(t)
  const result = await knowledgeTurn(db, input, async () => {
    await hide()
    throw new HttpError(504, 'AGENT_TIMEOUT', 'Timeout')
  })
  assert.equal(result.kind, 'partial')
  assert.equal(result.reasonCode, 'AGENT_TIMEOUT')
  assertNoProject(result, project.id)
})
