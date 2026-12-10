import { z } from 'zod'
import { MAX_PAGE, MAX_QUERY_LENGTH, PAGE_SIZE, PROJECT_SORTS } from '@gomnang/domain/catalog.ts'
import { NEED_KINDS, PROJECT_STATUSES } from '@gomnang/domain/types.ts'
import { MAX_GOAL_LENGTH } from '@gomnang/domain/validate-project.ts'
import { ADDRESS_DETAIL_MAX, PROVINCE_CODE, WARD_CODE } from '@gomnang/domain/project-address.ts'
const str = (max: number) => z.string().trim().max(max)

// Chỉ kiểm định dạng (400). Độ dài tối thiểu của báo cáo / lý do là quy tắc nghiệp vụ trong packages/domain (422).
export const completeBody = z.object({ report: z.string().max(5000) })
export const cancelBody = z.object({ reason: z.string().max(1000), dispositionPlan: z.string().optional() })
export const projectDetailQuery = z.object({ view: z.literal('verification').optional() })
export type ProjectDetailQuery = z.output<typeof projectDetailQuery>

/** Query của danh sách công khai. Trạng thái không công khai không lỗi nhưng không trả dòng nào (lọc ở domain). */
export const listQuery = z.object({
  q: str(MAX_QUERY_LENGTH).optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  kind: z.enum(NEED_KINDS).optional(),
  sort: z.enum(PROJECT_SORTS).default('soon'),
  page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
  pageSize: z.coerce.number().int().min(1).max(PAGE_SIZE.max).default(PAGE_SIZE.default),
})

export const projectAddressBody = z.object({
  provinceCode: z.string().regex(PROVINCE_CODE, 'Mã tỉnh/thành phố phải có 2 chữ số.'),
  wardCode: z.string().regex(WARD_CODE, 'Mã phường/xã phải có 5 chữ số.'),
  detail: str(ADDRESS_DETAIL_MAX).min(1, 'Hãy nhập địa chỉ chi tiết.'),
})

export const projectBody = z.object({
  name: str(150),
  goal: str(MAX_GOAL_LENGTH),
  beneficiaryGroup: str(200),
  address: projectAddressBody,
  startDate: z.iso.date(),
  endDate: z.iso.date(),
  payout: z.object({
    bankCode: str(30).default(''),
    accountName: str(100).default(''),
    accountNumber: str(50).default(''),
  }).nullish(),
  treasurerId: z
    .uuid()
    .nullish()
    .transform((v) => v ?? null),
  needItems: z
    .array(
      z.object({
        label: str(100),
        unit: z.string().default(''),
        kind: z.enum(NEED_KINDS),
        targetQty: z.number(),
        shift: z
          .object({ date: z.string().max(10), start: z.string().max(5), end: z.string().max(5), place: str(200) })
          .nullish()
          .transform((v) => v ?? null),
      }).transform((item) => ({ ...item, unit: item.kind === 'money' ? 'VND' : item.unit.trim() }))
        .superRefine((item, ctx) => {
          if (item.unit.length > 30)
            ctx.addIssue({ code: 'custom', path: ['unit'], message: 'Đơn vị tối đa 30 ký tự.' })
        }),
    )
    .max(30),
}).transform((input) => ({
  ...input,
  payout: input.needItems.some((item) => item.kind === 'money') ? input.payout ?? null : null,
}))
