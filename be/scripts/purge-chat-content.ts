import { loadConfig } from '../src/config/env.ts'
import { openDb } from '../src/infrastructure/database/client.ts'
import { purgeExpiredAgentContent, purgeExpiredChatContent } from '../src/modules/chat/chat.retention.ts'

try {
  const config = loadConfig()
  const opened = await openDb(config.dataDir, config.databaseUrl)
  try {
    const deleted = await purgeExpiredChatContent(opened.db)
    console.log(JSON.stringify({ deleted, agentDeleted: await purgeExpiredAgentContent(opened.db) }))
  } finally {
    await opened.close()
  }
} catch {
  console.error('CHAT_CONTENT_PURGE_FAILED')
  process.exitCode = 1
}
