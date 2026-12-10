import assert from 'node:assert/strict'
import test from 'node:test'
import { runAgent, type AgentRunDeps } from '../../src/modules/chat/chat.agent.ts'
import { createOllamaAgent } from '../../src/modules/chat/chat.model.ts'
import { HttpError } from '../../src/common/errors/http-error.ts'
import { agentFixtures, fixtureToolCall } from '../helpers/agent-fixture.ts'
import { openDb } from '../../src/infrastructure/database/client.ts'
import { seedIfEmpty } from '../../src/infrastructure/database/seed.ts'
import { needItems, projects as projectsTable, users } from '../../src/infrastructure/database/schema.ts'
import { createReadTools } from '../../src/modules/chat/chat.tools.ts'
import { fixtureEmbedder } from '../helpers/chat-fixture.ts'
import { eq } from 'drizzle-orm'
import { DEMO_PROJECTS, DEMO_USERS } from '@gomnang/domain/demo-data.ts'
import { PUBLIC_PROJECT_STATUSES } from '@gomnang/domain/types.ts'

const input = { message: 'Tìm dự án', history: [] }
const knowledge = fixtureToolCall('searchKnowledge', { query: 'tìm dự án' })
const projects = fixtureToolCall('findProjects', { keyword: 'Gom Nắng' })
const own = fixtureToolCall('getMyContributions', {})
function fixture(calls: Array<ReturnType<typeof fixtureToolCall>[]>, decision: Awaited<ReturnType<AgentRunDeps['guard']['evaluate']>> = {
  kind: 'allow', contextMode: 'standalone', context: { question: input.message, history: [], historyOmitted: 0 },
}) {
  let turn = 0
  const offered: string[][] = []
  const executed: string[] = []
  const deps: AgentRunDeps = {
    guard: { async evaluate() { return decision } },
    model: { async next(_messages, tools) {
      offered.push(tools.map(tool => tool.function.name))
      return { role: 'assistant', content: '', tool_calls: calls[turn++] ?? [] }
    } },
    tools: {
      async searchKnowledge() { executed.push('searchKnowledge'); return { data: [], count: 0 } },
      async findProjects() { executed.push('findProjects'); return { data: [], count: 0, message: 'Không tìm thấy dự án phù hợp.' } },
      async getMyContributions() { executed.push('getMyContributions'); return { data: [], count: 0, message: 'Không có khoản góp.' } },
    },
  }
  return { deps, offered, executed }
}

test('guard blocks and clarifies before model, and its failure becomes 503', async () => {
  const blocked = fixture([], { kind: 'block', reasonCode: 'PRIVATE_DATA_REQUEST' })
  assert.equal((await runAgent(blocked.deps, input, null)).kind, 'refused')
  assert.deepEqual(blocked.offered, [])
  const clarify = fixture([], { kind: 'clarify', clarificationKind: 'PROJECT_REFERENCE' })
  assert.equal((await runAgent(clarify.deps, input, null)).kind, 'clarification')
  assert.deepEqual(clarify.offered, [])
  clarify.deps.guard.evaluate = async () => { throw new Error('offline') }
  await assert.rejects(runAgent(clarify.deps, input, null), { code: 'AGENT_GUARD_UNAVAILABLE', status: 503 })
})

test('guest and Admin use RAG only, and user combines RAG and current contributions', async () => {
  for (const actor of [agentFixtures.guest, agentFixtures.admin]) {
    const f = fixture([[knowledge, projects]])
    const result = await runAgent(f.deps, input, actor)
    assert.deepEqual(f.offered[0], ['searchKnowledge'])
    assert.deepEqual(f.executed, ['searchKnowledge'])
    assert.deepEqual(result.steps.map(s => s.status), ['ok', 'denied'])
  }
  const f = fixture([[knowledge], [own]])
  const result = await runAgent(f.deps, input, agentFixtures.user)
  assert.deepEqual(f.executed, ['searchKnowledge', 'getMyContributions'])
  assert.match(result.message, /Không có khoản góp/)
})

test('invalid and forbidden calls never execute, and the fourth read returns partial', async () => {
  const f = fixture([
    [fixtureToolCall('confirmAgentDraft', {}), fixtureToolCall('getMyContributions', { userId: agentFixtures.admin.id })],
    [projects, projects, projects, projects],
  ])
  const result = await runAgent(f.deps, input, agentFixtures.user)
  assert.equal(result.kind, 'partial')
  assert.deepEqual(f.executed, ['findProjects', 'findProjects', 'findProjects'])
  assert.equal(result.kind === 'partial' && result.reasonCode, 'AGENT_READ_LIMIT')
  assert.equal(result.steps[0]?.status, 'denied')
})

test('cancellation ignores a tool result that resolves after the client stops', async () => {
  const f = fixture([[own]])
  const abort = new AbortController()
  const cancelled = new HttpError(499, 'CHAT_CANCELLED', 'cancelled')
  f.deps.tools.getMyContributions = async () => {
    abort.abort(cancelled)
    return { data: [], count: 0, message: 'late' }
  }
  await assert.rejects(runAgent(f.deps, input, agentFixtures.user, abort.signal), { code: 'CHAT_CANCELLED' })
  assert.equal(f.offered.length, 1)
})

test('the fourth RAG read returns the verified excerpt without calling retrieval again', async () => {
  const f = fixture([[knowledge, knowledge, knowledge, knowledge]])
  let searches = 0
  f.deps.tools.searchKnowledge = async () => {
    searches += 1
    return { data: [], count: 1, sources: [{
      id: 'guide:contribute', title: 'Góp sức', url: '/help#contribute', excerpt: 'Chọn hạng mục cần góp.', citation: '[1]',
    }] }
  }
  const result = await runAgent(f.deps, input, null)
  assert.equal(searches, 3)
  assert.equal(result.kind, 'partial')
  assert.match(result.message, /Chọn hạng mục cần góp/)
})

test('two preparation tools in the same model response ask for one operation first', async () => {
  const id = agentFixtures.hidden.id
  const f = fixture([[
    fixtureToolCall('prepareHandover', { contributionId: id }),
    fixtureToolCall('prepareContribution', { projectId: id, needItemId: id, quantity: 1 }),
  ]])
  const noPreparation = async () => { assert.fail('no preparation may run') }
  f.deps.tools.prepareHandover = noPreparation
  f.deps.tools.prepareContribution = noPreparation
  const result = await runAgent(f.deps, input, agentFixtures.user)
  assert.equal(result.kind, 'clarification')
  assert.deepEqual(result.steps, [])
})

test('a contribution request with two matching projects returns backend choices', async () => {
  const [first, second] = [agentFixtures.hidden.id, agentFixtures.legacy.projectId]
  const choices = [{ id: first, label: 'Dự án A' }, { id: second, label: 'Dự án B' }]
  const f = fixture([[projects], [fixtureToolCall('prepareContribution', { projectId: first, needItemId: first, quantity: 1 })]])
  f.deps.tools.findProjects = async () => ({ data: choices, choices })
  f.deps.tools.prepareContribution = async () => { assert.fail('user has not selected a project') }
  const result = await runAgent(f.deps, input, agentFixtures.user)
  assert.equal(result.kind, 'clarification')
  assert.deepEqual(result.kind === 'clarification' && result.choices, choices)
})

test('Ollama accepts a tool call with empty text and forwards the named tool result', async () => {
  const bodies: Array<Record<string, unknown>> = []
  const model = createOllamaAgent('http://localhost:11434', 'fixture', async (_url, init) => {
    bodies.push(JSON.parse(String(init?.body)))
    return Response.json({ message: { role: 'assistant', content: '<think>private reasoning</think> Visible', tool_calls: [knowledge] } })
  })
  assert.deepEqual(await model.next([], []), { role: 'assistant', content: 'Visible', tool_calls: [knowledge] })
  await model.next([{ role: 'tool', tool_name: 'searchKnowledge', content: '[]' }], [])
  assert.equal(bodies[0]?.think, true)
  assert.equal(bodies[1]?.think, true)
  assert.deepEqual(bodies[1]?.messages, [{ role: 'tool', tool_name: 'searchKnowledge', content: '[]' }])
})

test('the live tools omit a hidden project and scope contribution reads to the actor', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  await seedIfEmpty(db)
  const visible = DEMO_PROJECTS.find(project => PUBLIC_PROJECT_STATUSES.includes(project.status) && project.status !== 'cancelled')!
  const actor = DEMO_USERS.find(user => user.role === 'user')!
  const tools = createReadTools({ db, chatDb: db, embedder: fixtureEmbedder, today: () => '2026-12-05' })
  const args = { projectId: visible.id }
  assert.ok((await tools.getProjectProgress!(args, input, actor)).count! > 0)
  const admin = agentFixtures.admin
  await db.insert(users).values(admin)
  await db.update(projectsTable).set({ hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Fixture moderation' }).where(eq(projectsTable.id, visible.id))
  await assert.rejects(tools.getProjectProgress!(args, input, actor), { code: 'AGENT_TARGET_UNAVAILABLE' })
  const found = await tools.findProjects!({ keyword: visible.name }, input, actor)
  assert.equal((found.data as { projectId: string }[]).some(row => row.projectId === visible.id), false)
  const own = await tools.getMyContributions!({ projectId: visible.id }, input, actor)
  assert.deepEqual(own.data, [])
})

test('location search uses administrative scope and keeps public catalog filters', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  const { user, admin } = agentFixtures
  await db.insert(users).values([user, admin])
  const base = {
    coordinatorId: user.id, name: 'Tủ sách cộng đồng', goal: 'Tặng sách', beneficiaryGroup: 'Học sinh',
    startDate: '2026-12-06', endDate: '2026-12-10', status: 'published' as const,
  }
  const linhXuanAddress = { location: 'Nhà văn hóa cộng đồng', wardCode: '26800', addressDetail: 'Nhà văn hóa cộng đồng' }
  const [linhXuan, legacy, legacyWard] = await db.insert(projectsTable).values([
    { ...base, ...linhXuanAddress },
    { ...base, name: 'Hỗ trợ Gò Vấp', location: 'Quận Gò Vấp, TP.HCM' },
    { ...base, location: 'Nhà thiếu nhi, Phường Linh Xuân, TP.HCM' },
    { ...base, location: 'Quận Gò Vấp, Hà Nội' },
    { ...base, location: 'Phường Hòa Bình' },
    { ...base, ...linhXuanAddress, status: 'draft' },
    { ...base, ...linhXuanAddress, status: 'cancelled' },
    { ...base, ...linhXuanAddress, hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Fixture moderation' },
    { ...base, ...linhXuanAddress, deletedAt: new Date() },
    ...Array.from({ length: 49 }, () => ({ ...base, startDate: '2026-12-05', location: 'Thành phố Hà Nội' })),
  ]).returning()
  await db.insert(needItems).values({ projectId: linhXuan.id, label: 'Chuyển sách', unit: 'người', kind: 'labor', targetQty: 2, position: 0 })
  const tools = createReadTools({ db, chatDb: db, embedder: fixtureEmbedder, today: () => '2026-12-05' })
  const ids = (data: unknown) => (data as { projectId: string }[]).map(row => row.projectId).sort()

  await t.test('aliases select the same city projects, even past the first catalog page', async () => {
    for (const location of ['HCM', 'Hồ Chí Minh', 'TP.HCM']) {
      const result = await tools.findProjects!({ location }, input, user)
      assert.deepEqual(ids(result.data), [linhXuan.id, legacy.id, legacyWard.id].sort(), location)
      assert.equal(result.count, 3)
    }
  })

  await t.test('ward searches require the stored code, and keyword and need kind still filter', async () => {
    const ward = await tools.findProjects!({ location: 'phường Linh Xuân' }, input, user)
    assert.deepEqual(ids(ward.data), [linhXuan.id])
    const withKeyword = await tools.findProjects!({ location: 'HCM', keyword: 'Tủ sách' }, input, user)
    assert.deepEqual(ids(withKeyword.data), [linhXuan.id, legacyWard.id].sort())
    const withNeedKind = await tools.findProjects!({ location: 'HCM', keyword: 'Tủ sách', needKind: 'labor' }, input, user)
    assert.deepEqual(ids(withNeedKind.data), [linhXuan.id])
  })

  await t.test('former districts and duplicate ward names ask for location clarification after the Guard allows the question', async () => {
    for (const [location, question] of [
      ['Gò Vấp', /phường\/xã.*toàn.*Hồ Chí Minh/],
      ['quận Gò Vấp cũ', /phường\/xã.*toàn.*Hồ Chí Minh/],
      ['phường Hòa Bình', /tên phường\/xã kèm tỉnh\/thành phố/],
    ] as const) {
      const f = fixture([[fixtureToolCall('findProjects', { location })]])
      f.deps.tools = tools
      const result = await runAgent(f.deps, { ...input, message: `Tìm dự án ở ${location}` }, user)
      assert.equal(result.kind, 'clarification', location)
      assert.match(result.message, question)
      assert.equal(result.choices, undefined)
      assert.equal(result.steps[0]?.tool, 'findProjects')
      assert.equal(f.offered.length, 1)
    }
  })

  await t.test('revalidation rejects a city match hidden after the tool read', async () => {
    const result = await tools.findProjects!({ location: 'HCM', needKind: 'labor' }, input, user)
    assert.deepEqual(ids(result.data), [linhXuan.id])
    await db.update(projectsTable).set({ hiddenAt: new Date(), hiddenBy: admin.id, hiddenReason: 'Fixture moderation' }).where(eq(projectsTable.id, linhXuan.id))
    await assert.rejects(result.verify!(), { code: 'AGENT_TARGET_UNAVAILABLE' })
  })
})

test('findProjects matches a full city name against an abbreviated stored location', async t => {
  const { db, close } = await openDb(null)
  t.after(close)
  await seedIfEmpty(db)
  const visible = DEMO_PROJECTS.find(project => PUBLIC_PROJECT_STATUSES.includes(project.status) && project.status !== 'cancelled')!
  await db.update(projectsTable).set({ location: 'Quận 3, TP.HCM', wardCode: null, addressDetail: null }).where(eq(projectsTable.id, visible.id))
  const tools = createReadTools({ db, chatDb: db, embedder: fixtureEmbedder, today: () => '2026-12-05' })
  const actor = DEMO_USERS.find(user => user.role === 'user')!
  const ids = async (location: string) => ((await tools.findProjects!({ keyword: visible.name, location }, input, actor)).data as { projectId: string }[]).map(row => row.projectId)
  assert.deepEqual(await ids('Hồ Chí Minh'), [visible.id])
  assert.deepEqual(await ids('TP HCM'), [visible.id])
  assert.deepEqual(await ids('Hà Nội'), [])
})
