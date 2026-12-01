import { z } from 'zod'
import { MAX_SUBMISSION_NO, VERIFICATION_DECISIONS } from '@gomnang/domain/verification.ts'

const expectedSubmissionNo = z.number().int().positive().max(MAX_SUBMISSION_NO).nullable().optional()
export const reviewBody = z.object({
  decision: z.enum(VERIFICATION_DECISIONS),
  reason: z.string().trim().max(1000).optional(),
  expectedSubmissionNo,
})
// Từ US-7 app chỉ còn một model chat (Ollama); trường `model` giữ cho client cũ, chỉ nhận 'ollama'.
export const aiAssessmentBody = z.object({ model: z.literal('ollama').default('ollama'), expectedSubmissionNo })
export type AiAssessmentInput = z.output<typeof aiAssessmentBody>
