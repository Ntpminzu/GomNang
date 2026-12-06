import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { chatChunks, projects, users } from '../../src/infrastructure/database/schema.ts'
import { listPublicChatSources } from '../../src/modules/projects/projects.repository.ts'
import { buildChatChunks, createIndex, retrieve } from '../../src/modules/chat/chat.retrieval.ts'
import { answerQuestion } from '../../src/modules/chat/chat.service.ts'
import { fixtureGuard, fixtureCompletion, fixtureEmbedder } from '../helpers/chat-fixture.ts'

test('RAG checks hidden/deleted at retrieval and after model, restoring retained chunks only', async () => {
  const { db, close } = await openDb(null)
  try {
    const [user] = await db.insert(users).values({ displayName: 'Admin', email: 'rag-admin@test.test', role: 'admin' }).returning()
    const [project] = await db.insert(projects).values({ name: 'Mùa sen tím', goal: 'Tặng sách đến trường',
      beneficiaryGroup: 'Trẻ em', location: 'Huế', startDate: '2027-01-01', endDate: '2027-01-02',
      status: 'published', coordinatorId: user.id }).returning()
    const index = () => listPublicChatSources(db).then((rows) => createIndex(db, fixtureEmbedder, buildChatChunks(rows)))
    const query = () => retrieve(db, fixtureEmbedder, 'Mùa sen tím')
    const hide = () => db.update(projects).set({ hiddenAt: new Date(), hiddenBy: user.id, hiddenReason: 'Cần kiểm tra hồ sơ.' }).where(eq(projects.id, project.id))
    const restore = () => db.update(projects).set({ hiddenAt: null, hiddenBy: null, hiddenReason: null }).where(eq(projects.id, project.id))
    await index()
    assert.ok((await query()).some((s) => s.projectId === project.id))
    await hide()
    assert.equal((await query()).length, 0)
    assert.equal((await listPublicChatSources(db)).length, 0)
    assert.ok((await db.select().from(chatChunks).where(eq(chatChunks.projectId, project.id))).length > 0)
    await restore()
    assert.ok((await query()).length > 0)
    const result = await answerQuestion({ db, guard: fixtureGuard, embedder: fixtureEmbedder, model: { name: 'fixture', client: {
      async complete() { await hide(); return fixtureCompletion('Dự án Mùa sen tím tặng sách đến trường. [1]') },
    } } }, { message: 'Mùa sen tím làm gì?', history: [] })
    assert.equal(result.status, 'refused')
    assert.equal(result.reasonCode, 'NO_EVIDENCE')
    assert.deepEqual(result.sources, [])
    assert.equal(result.reply.includes('Mùa sen tím'), false)
    await index()
    assert.equal((await db.select().from(chatChunks).where(eq(chatChunks.projectId, project.id))).length, 0)
    await restore()
    assert.equal((await query()).length, 0)
    await index()
    assert.ok((await query()).length > 0)
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id))
    assert.equal((await query()).length, 0)
    assert.equal((await listPublicChatSources(db)).length, 0)
  } finally { await close() }
})
