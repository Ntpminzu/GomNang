import { z } from 'zod'
import { VERIFICATION_DECISIONS } from '@gomnang/domain/verification.ts'
import { MAX_GOAL_LENGTH } from '@gomnang/domain/validate-project.ts'
import { projectAddressBody } from './projects.schema.ts'

export const changeRequestBody = z.strictObject({
  goal: z.string().trim().max(MAX_GOAL_LENGTH).optional(),
  address: projectAddressBody.optional(),
  needItems: z.array(z.strictObject({ id: z.uuid(), targetQty: z.number() })).min(1).max(30).optional(),
  payout: z.strictObject({
    bankCode: z.string().trim().max(30),
    accountName: z.string().trim().max(100),
    accountNumber: z.string().trim().max(50),
  }).optional(),
})
export const reviewChangeBody = z.strictObject({
  decision: z.enum(VERIFICATION_DECISIONS), reason: z.string().trim().max(1000).optional(),
})
export const withdrawChangeBody = z.strictObject({})
export const changeQueueQuery = z.strictObject({ status: z.literal('pending').optional() })
