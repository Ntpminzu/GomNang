'use client'
import Link from 'next/link'
import type { AdminPage } from '@gomnang/domain/admin.ts'
import { REPORT_CATEGORIES, REPORT_STATUSES, type ProjectReport } from '@gomnang/domain/project-reports.ts'
import { request } from '@/libs/api/client.ts'
import { ApiErrorState, EmptyState, Field, LoadingState, PageHeader, TextDialog } from '@/presentation/components/index.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { AdminGate, Pager } from '../components/AdminParts.tsx'
import { toQuery, useUrlFilters } from '../hooks/use-url-filters.ts'

type Filters = { status: string; category: string; page: string }
const DEFAULTS: Filters = { status: 'pending', category: '', page: '1' }
const clean = (f: Filters): Filters => ({ status: f.status in REPORT_STATUSES ? f.status : '', category: f.category in REPORT_CATEGORIES ? f.category : '',
  page: /^[1-9]\d*$/.test(f.page) ? f.page : '1' })

export function AdminReportsPage() { return <AdminGate><ReportsPage admin /></AdminGate> }
export function ReportsPage({ admin = false }: { admin?: boolean }) {
  const { filters, change, ready } = useUrlFilters(DEFAULTS, clean)
  const base = admin ? '/api/admin/reports' : '/api/me/reports'
  const query = admin ? filters : { page: filters.page }
  const { state, reload } = useLoad(() => ready ? request<AdminPage<ProjectReport>>(`${base}${toQuery(query)}`) : new Promise<never>(() => {}), [base, ready, JSON.stringify(query)])
  return <div className="space-y-4">
    <PageHeader title={admin ? 'Báo cáo dự án' : 'Báo cáo của tôi'} description={admin ? 'Xem và xử lý nội dung được báo cáo.' : 'Theo dõi kết quả các báo cáo đã gửi.'} />
    {admin && <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
      <Field id="report-status" label="Trạng thái"><NativeSelect id="report-status" className="h-10 w-full" value={filters.status} onChange={(event) => change({ status: event.target.value })}>
        <NativeSelectOption value="">Tất cả</NativeSelectOption>
        {Object.entries(REPORT_STATUSES).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
      </NativeSelect></Field>
      <Field id="report-category-filter" label="Loại"><NativeSelect id="report-category-filter" className="h-10 w-full" value={filters.category} onChange={(event) => change({ category: event.target.value })}>
        <NativeSelectOption value="">Tất cả</NativeSelectOption>
        {Object.entries(REPORT_CATEGORIES).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
      </NativeSelect></Field>
    </div>}
    {state.status === 'loading' ? <LoadingState label="Đang tải báo cáo…" /> : state.status === 'error' ? <ApiErrorState error={state.error} onRetry={reload} /> : <>
      {state.data.items.length ? <ul className="space-y-3">{state.data.items.map((item) => <li key={item.id} className="space-y-2 rounded-xl border bg-card p-4 [overflow-wrap:anywhere]">
        {admin ? <Link href={`/projects/${encodeURIComponent(item.projectId)}`} className="font-semibold underline">{item.projectName}</Link> : <p className="font-semibold">{item.projectName}</p>}
        <p className="text-sm">{REPORT_CATEGORIES[item.category]} · {REPORT_STATUSES[item.status]} · <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time></p>
        <p className="whitespace-pre-wrap">{item.description}</p>
        {admin && item.status === 'pending' && <div className="flex flex-wrap gap-2">{(['dismiss', 'hide_project'] as const).map((action) => {
          const label = action === 'dismiss' ? 'Bỏ qua' : 'Ẩn dự án';
          return <TextDialog key={action} id={`${action}-${item.id}`} title={`${label}?`} label="Lý do" minLength={10} maxLength={1000} submitLabel={label}
            variant={action === 'dismiss' ? 'default' : 'destructive'} success="Đã xử lý báo cáo."
            onSubmit={(reason) => request(`${base}/${item.id}`, { method: 'PATCH', body: { action, reason } })} onDone={reload}>
            <Button size="lg" variant="outline">{label}</Button>
          </TextDialog>
        })}</div>}
      </li>)}</ul> : <EmptyState title="Chưa có báo cáo" />}
      <Pager page={state.data.page} totalPages={state.data.totalPages} busy={false} label="Phân trang báo cáo" onPage={(page) => change({ page: String(page) })} />
    </>}
  </div>
}
