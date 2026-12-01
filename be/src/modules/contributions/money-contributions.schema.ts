import { z } from 'zod'
import { HttpError } from '../../common/errors/http-error.ts'

const metadataSchema = z.strictObject({
  needItemId: z.uuid(),
  amountVnd: z.number(),
  anonymous: z.boolean().default(false),
  transactionCode: z.string().trim().min(1).max(100).optional(),
  transferTime: z.iso.datetime({ offset: true }).optional(),
})

export function parseMoneyMetadata(metadata: string) {
  let value: unknown
  try { value = JSON.parse(metadata) } catch {
    throw new HttpError(400, 'BAD_REQUEST', 'Metadata phải là JSON hợp lệ.')
  }
  const result = metadataSchema.safeParse(value)
  if (!result.success) {
    const details = Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.') || 'metadata', issue.message]))
    throw new HttpError(400, 'BAD_REQUEST', 'Dữ liệu khai báo chưa hợp lệ.', details)
  }
  const { amountVnd, transferTime } = result.data
  if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0) {
    throw new HttpError(422, 'VALIDATION_FAILED', 'Số tiền phải là số nguyên dương tính theo VND.', { amountVnd: 'Số nguyên dương VND.' })
  }
  return { ...result.data, transferTime: transferTime ? new Date(transferTime) : null }
}
