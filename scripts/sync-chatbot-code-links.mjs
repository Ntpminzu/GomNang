// Chạy từ thư mục gốc khi mã nguồn thay đổi: node scripts/sync-chatbot-code-links.mjs [--check]
// HTML mở trực tiếp qua file:// nên trình duyệt không thể tự đọc các file TypeScript bên cạnh.
import { readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const html = new URL('docs/chatbot-flow-3d.html', root)
const points = new Map()
function index(file, names, lines = {}) {
  const path = file.includes('/') ? file : 'be/src/modules/chat/' + file
  const source = readFileSync(new URL(path, root), 'utf8').split(/\r?\n/)
  const add = (key, needle, symbol) => {
    const hits = source.flatMap((row, i) =>
      !row.trimStart().startsWith('//') && row.includes(needle) ? [i] : [])
    if (hits.length !== 1 || points.has(key)) {
      throw Error(path + ' · ' + key + ' · cần một vị trí duy nhất, tìm thấy ' + hits.length)
    }
    const i = hits[0], col = source[i].indexOf(symbol || needle, source[i].indexOf(needle))
    points.set(key, [path, i + 1, col + 1])
  }
  for (const key of names.split(' ').filter(Boolean)) {
    const name = key.split('.').at(-1)
    const declaration = 'function ' + name
    add(key, declaration + (source.some(line => line.includes(declaration + '<')) ? '<' : '('), name)
  }
  for (const [key, text] of Object.entries(lines)) add(key, text, text.includes(key) ? key : null)
}

index('fe/src/presentation/modules/chat/ChatWidget.tsx', 'sendMessage', {
  context: 'const effectiveContext = retry', request: 'const request: AgentChatRequest',
  activeCard: 'const activeCard =', projectChoices: 'const projectChoices =',
  syncConversation: 'setConversationId(answer.conversationId)', showMessage: 'content: answer.message',
  chooseProject: 'void sendMessage(choice.label', httpFailure: 'setError(failure)',
})
index('fe/src/presentation/modules/chat/AgentDraftCard.tsx', 'AgentDraftCard')
index('fe/src/libs/api/chat.ts', 'askAgent confirmAgentDraft')
index('packages/domain/src/agent.ts', '', {AgentChatRequest:'type AgentChatRequest =', AgentChatResult:'type AgentChatResult ='})
index('chat.route.ts', 'agentRoutes', {validateRequest:'validateBody(agentChatRequest)'})
index('be/src/modules/auth/auth.middleware.ts', 'optionalAuth', {maybeUser:'const maybeUser ='})
index('be/src/common/middleware/validation.ts', 'validateBody parseBody', {inputOf:'const inputOf ='})
index('be/src/common/middleware/error-handler.ts', '', {errorHandler:'const errorHandler:'})
index('be/src/config/env.ts', '', {AGENT_TIMEOUT_MS:"integer('AGENT_TIMEOUT_MS'"})
index('agent.schema.ts', '', {agentChatRequest:'const agentChatRequest =', checkChoice:'.superRefine((input, ctx)', agentChatResult:'const agentChatResult ='})
index('chat.schema.ts', '', {chatMessage:'const chatMessage ='})
index('agent.controller.ts', 'controller.chat edit confirm', {
  cancel:'const cancel = new AbortController()', close:"res.once('close', close)",
  callService:'await agentService.chat(', sendResponse:'if (!res.destroyed) res.json(result)', cleanup:"res.removeListener('close'",
})
index('agent.service.ts', 'agentService.chat resolveChatHistory')
index('agent-telemetry.repository.ts', 'replayAgentMessage beginAgentRequest finishAgentRequest')
index('agent-history.repository.ts', 'sessionHistory')
index('agent-interactions.repository.ts', 'checkExplicitTarget draftHistory resumeContext')
index('chat.input-guard.ts', 'guardTexts inputPrecheck containsStructuredSecret', {
  normalize:".normalize('NFKC')", detectSecret:'BEGIN (?:RSA', signals:'const signals: string[] =',
})
index('chat.guard-policy.ts', 'createChatGuard runClassifier runJudge resolveGuardDecision', {
  evaluate:'async evaluate(input', metrics:'metrics.durationMs =',
})
index('chat.guard-runtime.ts', 'guardDeadline guardAdmission', {acquire:'acquire(signal: AbortSignal)'})
index('chat.guard-types.ts', '', {GuardMetrics:'export type { GuardMetadata as GuardMetrics }'})
index('chat.classifier.ts', 'createClassifierClient', {checkClassifier:'schema.parse(await readProviderJson'})
index('services/prompt-guard/guard_service/inference.py', '', {classify:'def classify(', maxScore:'score = max(scores)'})
index('chat.guard-context.ts', 'prepareGuardContext fitJudgeContext')
index('chat.guard-prompt.ts', 'buildJudgeMessages')
index('chat.judge.ts', 'parseJudgeVerdict', {judge:'async judge(input'})
index('chat.guard.ts', '', {GUARD_REPLIES:'const GUARD_REPLIES:'})
index('chat.model.ts', 'createOllamaAgent', {toolMessage:'const toolMessage ='})
index('chat.agent.ts', 'runAgent', {
  multi:"const normalized = input.message.normalize('NFC')", messages:'const messages: AgentMessage[]',
  sources:'const sources: ChatSource[]', callModel:'deps.model.next(messages, tools', toolCalls:'if (!response.tool_calls?.length)',
  saveCall:'messages.push(response)', checkLimit:"if (tool.name === 'prepareContribution' && projectChoices.length",
  runTool:'tool.run(input, signal)', feedback:"messages.push({ role: 'tool'", chooseAnswer:'const rag = response.content.trim()',
  returnDraft:'if (value.draft)', receiveData:'data = addedSources ?? value.data',
  verifyReads:'const verifyReads =', publicSources:'const publicSources =', verifiedExtracts:'const verifiedExtracts =',
  partialWithEvidence:'const partialWithEvidence =', pack:'const result = (value: AgentChatResult)',
})
index('chat.output.ts', 'validateChatAnswer')
index('chat.retrieval.ts', 'retrieve')
index('chat.repository.ts', 'hasIndexForModel selectSources sourcesStillPublic', {
  cosineDistance:'const distance = cosineDistance(', minSimilarity:'lt(distance, 1 - minSimilarity)',
  rankTopK:'.orderBy(asc(distance)).limit(limit)', queryChunks:'const rows = await db.select({ id: chatChunks.id, projectId:',
})
index('chat.embedding.ts','queryEmbeddingInput createOllamaEmbedder',{
  embedQuery:'async embedQuery(question, options)', embedRequest:'fetchImpl(`${baseUrl}/api/embed`',
  checkVector:'value.length !== CHAT_EMBEDDING_DIMENSIONS',
})
index('chat.guard.ts','filterSafeChatSources filterSafeIndexChunks isSafeSource')
index('chat.rag.ts','citationWarnings')
index('chat.config.ts','',{ragConfig:'const ragConfig =', QUERY_INSTRUCTION:'const QUERY_INSTRUCTION ='})
index('chat.agent.ts','',{addedSources:'const addedSources = value.sources', citedSources:'sources.filter(source => used.has(source.citation))'})
index('chat.tools.ts', 'availableAgentTools resolveAgentTool agentGuardScope', {
  definitions:'const definitions =', AgentToolResult:'type AgentToolResult =',
  knowledgeQuery:'const candidates = await retrieve(', locationGate:'const area = location ?',
  projectsQuery:'const results = await listProjects(', progressGate:"if (input.context?.kind === 'project' && input.context.projectId",
  progressQuery:'const detail = await projects.loadVisibleDetail(deps.db, projectId, null)',
  mineGate:"if (actor?.role !== 'user')", mineQuery:'dashboard.sourceFor(tx, actor)',
})
index('agent-actions.service.ts', 'ownDraft pendingDraft readSelectedDraft changeDraft confirmDraft', {
  contributionGate:"if (input.context && (input.context.kind !== 'project'", contributionQuery:'const project = await deps.projects.findProject(deps.db, projectId)',
  handoverGate:"if (context?.kind === 'verification' ||", handoverQuery:'const row = await deps.contributions.findContribution(',
})
index('agent-verifier.ts', 'verificationContext explicitDecision', {
  dossierQuery:'const dossier = await deps.db.transaction(', reviewQuery:'const project = await deps.db.transaction(tx => current(',
})
const tools = ['searchKnowledge','findProjects','getProjectProgress','getMyContributions','prepareContribution','prepareHandover','getVerificationDossier','prepareReview']
for (const [i, name] of tools.entries()) {
  index('chat.tools.ts', '', {[name+'Args']: name+': { roles:'})
  index(i<4?'chat.tools.ts':i<6?'agent-actions.service.ts':'agent-verifier.ts', '', {[name]:'async '+name+'('})
}

const page = readFileSync(html, 'utf8')
const block = /const sourceIndex = \{\r?\n[\s\S]*?\r?\n\};/
if (!block.test(page)) throw Error('Thiếu sourceIndex trong sơ đồ')
const entries = Array.from(points, ([key, value]) => '  '+JSON.stringify(key)+':'+JSON.stringify(value)+',')
const next = page.replace(block, ['const sourceIndex = {', ...entries, '};'].join(page.includes('\r\n') ? '\r\n' : '\n'))
if (next !== page) {
  if (process.argv.includes('--check')) throw Error('Số dòng đã thay đổi. Chạy node scripts/sync-chatbot-code-links.mjs')
  writeFileSync(html, next)
}
console.log(points.size + ' vị trí mã nguồn · ' + (next === page ? 'đã khớp' : 'đã cập nhật'))
