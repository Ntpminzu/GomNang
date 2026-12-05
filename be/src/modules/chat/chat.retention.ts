import { lte } from 'drizzle-orm'
import type { Db } from '../../infrastructure/database/client.ts'
import { chatRequestContents } from '../../infrastructure/database/schema.ts'
import { log } from '../../infrastructure/logging/logger.ts'

const DAY_MS = 86_400_000
const CONTENT_RETENTION_DAYS = 90

export function chatContentExpiry(startedAt: Date) {
  return new Date(startedAt.getTime() + CONTENT_RETENTION_DAYS * DAY_MS)
}

export async function purgeExpiredChatContent(db: Db, now = new Date()) {
  const rows = await db.delete(chatRequestContents).where(lte(chatRequestContents.expiresAt, now))
    .returning({ requestId: chatRequestContents.requestId })
  return rows.length
}

export function scheduleChatContentPurge(db: Db) {
  let active: Promise<void> | undefined
  const tick = () => {
    if (active) return
    active = purgeExpiredChatContent(db)
      .then(deleted => log('info', 'expired chat content purged', { deleted }))
      .catch(() => log('error', 'chat content purge failed', { code: 'CHAT_CONTENT_PURGE_FAILED' }))
      .finally(() => { active = undefined })
  }
  const timer = setInterval(tick, DAY_MS)
  timer.unref()
  tick()
  return async () => {
    clearInterval(timer)
    await active
  }
}
