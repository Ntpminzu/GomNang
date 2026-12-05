import { loadConfig } from '../src/config/env.ts'
import { openDb } from '../src/infrastructure/database/client.ts'
import { purgeExpiredChatContent } from '../src/modules/chat/chat.retention.ts'

try {
  const config = loadConfig()
  const opened = await openDb(config.dataDir, config.databaseUrl)
  try {
    console.log(JSON.stringify({ deleted: await purgeExpiredChatContent(opened.db) }))
  } finally {
    await opened.close()
  }
} catch {
  console.error('CHAT_CONTENT_PURGE_FAILED')
  process.exitCode = 1
}
