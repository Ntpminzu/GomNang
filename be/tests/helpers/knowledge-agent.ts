import type { Db } from '../../src/infrastructure/database/client.ts'
import type { AgentChatInput } from '../../src/modules/chat/agent.schema.ts'
import type { ChatEmbedder } from '../../src/modules/chat/chat.embedding.ts'
import type { OllamaAgent } from '../../src/modules/chat/chat.model.ts'
import { runAgent } from '../../src/modules/chat/chat.agent.ts'
import { createReadTools } from '../../src/modules/chat/chat.tools.ts'
import { fixtureGuard, fixtureEmbedder } from './chat-fixture.ts'

// Only the model is scripted. Guard, permissions, tool execution and source checks are real.
export function knowledgeModel(
  reply: (toolData: string) => string | Promise<string>,
  query?: string
): OllamaAgent {
  return {
    async next(messages) {
      const last = messages.at(-1)!
      if (last.role === 'tool') {
        return { role: 'assistant', content: await reply(last.content) }
      }
      const args = { query: query ?? JSON.parse(last.content).message }
      return {
        role: 'assistant', content: '',
        tool_calls: [{ function: { name: 'searchKnowledge', arguments: args } }],
      }
    },
  }
}

export function knowledgeTurn(
  db: Db,
  input: AgentChatInput,
  reply: (data: string) => string | Promise<string>,
  embedder: ChatEmbedder = fixtureEmbedder,
  query?: string
) {
  return runAgent({
    chatDb: db, guard: fixtureGuard, model: knowledgeModel(reply, query),
    tools: createReadTools({ db, chatDb: db, embedder, today: () => '2026-12-22' }),
  }, input, null)
}
