import { z } from 'zod'

export const updateProfileBody = z.object({
  displayName: z.string().trim().min(2).max(100)
    .refine((value) => !/[\x00-\x1f\x7f-\x9f]/.test(value), 'Tên không chứa ký tự điều khiển.').optional(),
  bio: z.string()
    .transform((value) => value.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ''))
    .pipe(z.string().max(500)).optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Cần gửi tên hoặc giới thiệu.')
