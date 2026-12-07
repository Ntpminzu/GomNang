import { z } from 'zod'
import { passwordValue } from '../auth/auth.schema.ts'
import { ADMIN_ACTIONS } from '@gomnang/domain/admin.ts'
import { PROJECT_STATUSES, ROLES } from '@gomnang/domain/types.ts'

const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}
export const adminChatRequestId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().max(2_147_483_647))
export const moderationBody = z.strictObject({ reason: z.string().trim()
  .refine((value) => [...value].length >= 10 && [...value].length <= 1000, 'Lý do cần 10–1000 ký tự.')
  .refine((value) => !value.includes('\u0000'), 'Lý do không được chứa ký tự null.') })
export const adminProjectsQuery = z.strictObject({
  ...pagination,
  q: z.string().trim().max(100).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  hidden: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
})
export const adminUsersQuery = z.strictObject({
  ...pagination, pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(), role: z.enum(ROLES).optional(), status: z.enum(['active', 'locked']).optional(),
})
export const accountReasonBody = z.strictObject({ reason: z.string().trim().min(10).max(500).refine((value) => !value.includes('\u0000')) })
export type AdminUsersQuery = z.output<typeof adminUsersQuery>
const calendarDate = z.iso.date().refine((value) => !value.startsWith('0000-'), 'Năm phải từ 0001 đến 9999.')
export const adminActionsQuery = z.strictObject({
  ...pagination,
  action: z.enum(ADMIN_ACTIONS).optional(),
  targetType: z.enum(['project', 'user']).optional(),
  targetId: z.uuid().optional(),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
}).refine((input) => (input.from === undefined) === (input.to === undefined), {
  message: 'Cần cả from và to.', path: ['from'],
}).refine((input) => !input.from || !input.to || input.from <= input.to, {
  message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.', path: ['from'],
})
export type AdminProjectsQuery = z.output<typeof adminProjectsQuery>
export type AdminActionsQuery = z.output<typeof adminActionsQuery>
export const createVerifierBody = z.strictObject({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().regex(/^0\d{9}$/).optional(),
  password: passwordValue,
  confirmPassword: z.string(),
}).refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'Mật khẩu xác nhận không khớp.' })

export const adminAiActivityQuery = z.strictObject({
  period: z.enum(['24h', '7d', '30d']).optional(),
  from: z.iso.date().optional(), to: z.iso.date().optional(),
  kind: z.enum(['agent', 'rag', 'assessment']).optional(),
  role: z.enum(['guest', 'user', 'verifier', 'admin', 'unknown']).optional(),
  status: z.enum(['running', 'awaiting_input', 'awaiting_confirmation', 'answered', 'committed', 'completed', 'partial', 'refused', 'failed', 'cancelled', 'expired']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  cursor: z.string().min(1).max(1024).optional(),
})
