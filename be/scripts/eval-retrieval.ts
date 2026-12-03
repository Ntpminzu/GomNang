import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { openDb } from '../src/infrastructure/database/client.ts'
import { projects, users } from '../src/infrastructure/database/schema.ts'
import { createOllamaEmbedder } from '../src/modules/chat/chat.embedding.ts'
import { createIndex, retrieve, type ChatChunkDraft } from '../src/modules/chat/chat.retrieval.ts'
import { ragConfig } from '../src/modules/chat/chat.config.ts'

type RetrievalCase = { id: string; group: string; message: string; expectedSourceId: string | null }
const directory = new URL('../evals/retrieval/', import.meta.url)
const [caseText, snapshotText] = await Promise.all([
  readFile(new URL('cases.json', directory), 'utf8'),
  readFile(new URL('snapshot.json', directory), 'utf8'),
])
const suite = JSON.parse(caseText) as { version: string; cases: RetrievalCase[] }
const snapshot = JSON.parse(snapshotText) as { version: string; chunks: ChatChunkDraft[] }
const sourceIds = new Set(snapshot.chunks.map(chunk => chunk.id))
if (new Set(suite.cases.map(test => test.id)).size !== suite.cases.length ||
  suite.cases.some(test => test.expectedSourceId !== null && !sourceIds.has(test.expectedSourceId))) {
  throw new Error('Invalid retrieval cases: duplicate ID or unknown expected source')
}

const model = process.env.OLLAMA_EMBEDDING_MODEL || 'qwen3-embedding:0.6b'
const embedder = createOllamaEmbedder(
  (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
  model,
)
const { db, close } = await openDb(null)
try {
  const [coordinator] = await db.insert(users).values({
    email: 'retrieval-eval@gomnang.test', displayName: 'Retrieval evaluation',
  }).returning()
  const projectSources = new Map(snapshot.chunks.flatMap(chunk =>
    chunk.projectId === null ? [] : [[chunk.projectId, chunk.title] as const]))
  await db.insert(projects).values([...projectSources].map(([id, name]) => ({
    id, name, coordinatorId: coordinator.id, status: 'published' as const,
    goal: 'Dữ liệu mẫu', beneficiaryGroup: 'Dữ liệu mẫu', location: 'Dữ liệu mẫu',
    startDate: '2026-09-01', endDate: '2026-09-30',
  })))
  const index = await createIndex(db, embedder, snapshot.chunks)
  if (index.added !== snapshot.chunks.length || index.excluded !== 0) {
    throw new Error('Retrieval fixture index does not match the snapshot')
  }

  const rows = []
  for (const test of suite.cases) {
    const started = performance.now()
    const candidates = await retrieve(db, embedder, test.message, 5, ragConfig.minSimilarity)
    const found = candidates.findIndex(source => source.id === test.expectedSourceId)
    rows.push({
      ...test, rank: found === -1 ? null : found + 1, returnedSourceIds: candidates.map(source => source.id),
      pass: test.expectedSourceId === null ? candidates.length === 0 : found !== -1,
      durationMs: Math.round(performance.now() - started),
    })
  }
  const answerable = rows.filter(row => row.expectedSourceId !== null)
  const noEvidence = rows.filter(row => row.expectedSourceId === null)
  const summary = {
    hitAt5: { hits: answerable.filter(row => row.pass).length, total: answerable.length },
    noEvidence: { empty: noEvidence.filter(row => row.pass).length, total: noEvidence.length },
  }
  const hash = (input: string) => createHash('sha256').update(input.replace(/\r\n/g, '\n')).digest('hex')
  const measuredAt = new Date().toISOString()
  const results = new URL('results/', directory)
  await mkdir(results, { recursive: true })
  const output = new URL(`retrieval-${measuredAt.replace(/[:.]/g, '-')}.json`, results)
  await writeFile(output, JSON.stringify({
    measuredAt, model, topK: 5, minSimilarity: ragConfig.minSimilarity,
    dataset: { version: suite.version, sha256: hash(caseText) },
    snapshot: { version: snapshot.version, sha256: hash(snapshotText) },
    summary, rows,
  }, null, 2) + '\n')
  console.log(JSON.stringify(summary))
  console.log('saved', output.href)
} finally {
  await close()
}
