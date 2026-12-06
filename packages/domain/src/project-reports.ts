export const REPORT_CATEGORIES = { lua_dao: 'Lừa đảo', thong_tin_sai: 'Thông tin sai', khong_phu_hop: 'Nội dung không phù hợp', khac: 'Khác' } as const
export const REPORT_STATUSES = { pending: 'Chờ xử lý', dismissed: 'Bỏ qua', resolved: 'Đã xử lý' } as const
export type ProjectReport = { id: string; projectId: string; projectName: string; category: keyof typeof REPORT_CATEGORIES; description: string; status: keyof typeof REPORT_STATUSES; createdAt: string }
