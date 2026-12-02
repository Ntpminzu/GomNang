import { z } from 'zod'
import { MONEY_CONTRIBUTION_STATUSES, OPEN_MONEY_CONTRIBUTION_STATUSES, type MoneyContributionStatus } from '@gomnang/domain/money-contributions.ts'
import type { ConfirmMoneyInput } from '@gomnang/domain/money.ts'
import { HttpError } from '../../common/errors/http-error.ts'

const moneyStatuses = z.array(z.enum(MONEY_CONTRIBUTION_STATUSES)).nonempty()
const confirmMoney = z.strictObject({ action: z.literal('confirm') })

export function parseMoneyQueueStatuses(value: unknown): MoneyContributionStatus[] {
  if (value === undefined) return [...OPEN_MONEY_CONTRIBUTION_STATUSES]
  const result = moneyStatuses.safeParse(typeof value === 'string' ? value.split(',') : undefined)
  if (!result.success) throw new HttpError(400, 'BAD_REQUEST', 'Bộ lọc trạng thái khoản tiền không hợp lệ.')
  return [...new Set(result.data)]
}

export function parseConfirmMoney(value: unknown): ConfirmMoneyInput {
  const result = confirmMoney.safeParse(value)
  if (!result.success) throw new HttpError(400, 'BAD_REQUEST', 'Thao tác này chỉ nhận action confirm.')
  return result.data
}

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
  const timestamp = transferTime ? new Date(transferTime) : null
  if (timestamp && Number.isNaN(timestamp.getTime())) {
    throw new HttpError(422, 'VALIDATION_FAILED', 'Thời điểm chuyển khoản không hợp lệ.', { transferTime: 'Nhập thời điểm ISO có múi giờ.' })
  }
  return { ...result.data, needItemId: result.data.needItemId.toLowerCase(), transferTime: timestamp }
}
