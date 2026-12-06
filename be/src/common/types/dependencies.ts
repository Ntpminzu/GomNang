import type { Db } from '../../infrastructure/database/client.ts'
import type { ConfiguredChatModel, OllamaAgent } from '../../modules/chat/chat.model.ts'
import type { ChatEmbedder } from '../../modules/chat/chat.embedding.ts'
import type { GoogleRuntime } from '../../modules/auth/auth.oauth.ts'
import type { ChatGuard } from '../../modules/chat/chat.guard-types.ts'
export type AppDeps = {
  chatGuard: ChatGuard
  db: Db
  chatDb?: Db
  secret: Uint8Array
  devLoginEnabled: boolean
  today: () => string
  chatModel: ConfiguredChatModel
  chatEmbedder: ChatEmbedder
  agent?: { name: string; model: OllamaAgent; timeoutMs: number }
  google?: GoogleRuntime
}
