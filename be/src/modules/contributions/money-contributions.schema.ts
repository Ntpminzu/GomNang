import { z } from 'zod'
import { MONEY_CONTRIBUTION_STATUSES, OPEN_MONEY_CONTRIBUTION_STATUSES, type MoneyContributionStatus } from '@gomnang/domain/money-contributions.ts'
import type { MoneyActionInput } from '@gomnang/domain/money.ts'
import { HttpError } from '../../common/errors/http-error.ts'

const moneyStatuses = z.array(z.enum(MONEY_CONTRIBUTION_STATUSES)).nonempty()
const moneyAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('confirm'), publicImageFileId: z.uuid().optional(), redactionConfirmed: z.boolean().optional() }),
  z.strictObject({ action: z.literal('withdraw') }),
  z.strictObject({ action: z.enum(['request_info', 'reject']), reason: z.string().trim().optional() }),
])

export function parseMoneyQueueStatuses(value: unknown): MoneyContributionStatus[] {
  if (value === undefined) return [...OPEN_MONEY_CONTRIBUTION_STATUSES]
  const result = moneyStatuses.safeParse(typeof value === 'string' ? value.split(',') : undefined)
  if (!result.success) throw new HttpError(400, 'BAD_REQUEST', 'Bộ lọc trạng thái khoản tiền không hợp lệ.')
  return [...new Set(result.data)]
}

export function parseMoneyAction(value: unknown): MoneyActionInput {
  const result = moneyAction.safeParse(value)
  if (!result.success) throw new HttpError(400, 'BAD_REQUEST', 'Thao tác khoản tiền không hợp lệ.')
  const input = result.data
  if (input.action === 'confirm') {
    const { publicImageFileId, redactionConfirmed } = input
    if ((publicImageFileId !== undefined || redactionConfirmed !== undefined) && (!publicImageFileId || redactionConfirmed !== true))
      throw new HttpError(422, 'INVALID_PUBLIC_IMAGE', 'Chọn ảnh đã che và xác nhận đã che thông tin nhạy cảm.')
    return input
  }
  if (input.action === 'withdraw') return input
  const reason = input.reason
  if (!reason) throw new HttpError(422, 'REASON_REQUIRED', 'Ghi lý do để người góp biết cần làm gì.')
  if (reason.length < 5 || reason.length > 500)
    throw new HttpError(422, 'VALIDATION_FAILED', 'Lý do chưa hợp lệ.', { reason: 'Nhập từ 5 đến 500 ký tự.' })
  return { action: input.action, reason }
}

const transactionCode = z.string().trim().min(1).max(100).optional()
const transferTime = z.iso.datetime({ offset: true }).optional()
const metadataSchema = z.strictObject({
  needItemId: z.uuid(),
  amountVnd: z.number(),
  anonymous: z.boolean().default(false),
  transactionCode,
  transferTime,
})

function readMetadata(metadata: string): unknown {
  try { return JSON.parse(metadata) } catch {
    throw new HttpError(400, 'BAD_REQUEST', 'Metadata phải là JSON hợp lệ.')
  }
}

export function parseResubmitMetadata(metadata: string) {
  const result = z.strictObject({ transactionCode, transferTime }).safeParse(readMetadata(metadata))
  if (!result.success) throw new HttpError(400, 'BAD_REQUEST', 'Dữ liệu nộp lại chưa hợp lệ.')
  return { transactionCode: result.data.transactionCode ?? null, transferTime: transferTimestamp(result.data.transferTime) }
}

function transferTimestamp(value: string | undefined) {
  const timestamp = value ? new Date(value) : null
  if (timestamp && Number.isNaN(timestamp.getTime()))
    throw new HttpError(422, 'VALIDATION_FAILED', 'Thời điểm chuyển khoản không hợp lệ.', { transferTime: 'Nhập thời điểm ISO có múi giờ.' })
  return timestamp
}

export function parseMoneyMetadata(metadata: string) {
  const result = metadataSchema.safeParse(readMetadata(metadata))
  if (!result.success) {
    const details = Object.fromEntries(result.error.issues.map((issue) => [issue.path.join('.') || 'metadata', issue.message]))
    throw new HttpError(400, 'BAD_REQUEST', 'Dữ liệu khai báo chưa hợp lệ.', details)
  }
  const { amountVnd, transferTime } = result.data
  if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0) {
    throw new HttpError(422, 'VALIDATION_FAILED', 'Số tiền phải là số nguyên dương tính theo VND.', { amountVnd: 'Số nguyên dương VND.' })
  }
  return { ...result.data, needItemId: result.data.needItemId.toLowerCase(), transferTime: transferTimestamp(transferTime) }
}
