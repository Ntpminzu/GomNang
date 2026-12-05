import type { Db } from '../../infrastructure/database/client.ts'
import { chatRequestContents, chatRequests } from '../../infrastructure/database/schema.ts'

type RequestContent = Omit<typeof chatRequestContents.$inferInsert, 'requestId'>

export async function saveRequest(db: Db, row: typeof chatRequests.$inferInsert, content?: RequestContent) {
  if (!content) {
    await db.insert(chatRequests).values(row)
    return
  }
  await db.transaction(async tx => {
    const [stored] = await tx.insert(chatRequests).values(row).returning({ requestId: chatRequests.requestId })
    await tx.insert(chatRequestContents).values({ ...content, requestId: stored.requestId })
  })
}
