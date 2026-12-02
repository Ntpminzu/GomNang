import { z } from 'zod'
import { MAX_UPDATE_LENGTH, MIN_EXPENSE_DESCRIPTION_LENGTH } from '@gomnang/domain/rules.ts'
import type { NewExpenseInput } from '@gomnang/domain/types.ts'
import { HttpError } from '../../common/errors/http-error.ts'
import { parseBody } from '../../common/middleware/validation.ts'

export const updateBody = z.object({ body: z.string().max(MAX_UPDATE_LENGTH) })
const expenseBody = z.strictObject({
  needItemId: z.uuid(),
  amount: z.number(),
  description: z.string().trim(),
  receiptFileId: z.unknown().optional(),
})

export const invalidExpenseReceipt = () => new HttpError(422, 'INVALID_RECEIPT_FILE',
  'Chứng từ không hợp lệ hoặc đã gắn vào khoản chi khác. Hãy tải lại file.', { receiptFileId: 'Chọn chứng từ hợp lệ.' })

export function parseExpenseBody(value: unknown): NewExpenseInput {
  const input = parseBody(expenseBody, value)
  const amount = z.number().int().min(1).max(1_000_000_000).safeParse(input.amount)
  const description = z.string().min(MIN_EXPENSE_DESCRIPTION_LENGTH).max(500).safeParse(input.description)
  const details: Record<string, string> = {}
  if (!amount.success) details.amount = 'Nhập số nguyên từ 1 đến 1.000.000.000 VND.'
  if (!description.success) details.description = 'Nhập mục đích từ 10 đến 500 ký tự.'
  if (Object.keys(details).length) throw new HttpError(422, 'VALIDATION_FAILED', 'Dữ liệu khoản chi chưa hợp lệ.', details)
  const receiptFileId = z.uuid().safeParse(input.receiptFileId)
  if (!receiptFileId.success) throw invalidExpenseReceipt()
  return { ...input, needItemId: input.needItemId.toLowerCase(), receiptFileId: receiptFileId.data.toLowerCase() }
}
export const expenseReviewBody = z.object({ decision: z.enum(['approve', 'reject']), reason: z.string().max(1000).optional() })
