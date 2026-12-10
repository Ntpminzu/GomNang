'use client'

import Link from 'next/link'
import type { AdminPage } from '@gomnang/domain/admin.ts'
import { REPORT_CATEGORIES, REPORT_STATUSES, type ProjectReport } from '@gomnang/domain/project-reports.ts'
import { request } from '@/libs/api/client.ts'
import { cn } from '@/libs/utils/cn.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ApiErrorState, EmptyState, Field, LoadingState, PageHeader, TextDialog, linkClass, toneClass } from '@/presentation/components/index.ts'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { AdminGate, AdminLoading, AdminPageHeader, AdminToolbar, Pager } from '../components/AdminParts.tsx'
import { toQuery, useUrlFilters } from '../hooks/use-url-filters.ts'

type Filters = { status: string; category: string; page: string }
const DEFAULTS: Filters = { status: 'pending', category: '', page: '1' }
const clean = (f: Filters): Filters => ({
  status: f.status in REPORT_STATUSES ? f.status : '',
  category: f.category in REPORT_CATEGORIES ? f.category : '',
  page: /^[1-9]\d*$/.test(f.page) ? f.page : '1',
})

export function AdminReportsPage() {
  return <AdminGate><ReportsPage admin /></AdminGate>
}

export function ReportsPage({ admin = false }: { admin?: boolean }) {
  const { filters, change, ready } = useUrlFilters(DEFAULTS, clean)
  const base = admin ? '/api/admin/reports' : '/api/me/reports'
  const query = admin ? filters : { page: filters.page }
  const { state, reload } = useLoad(
    () => ready ? request<AdminPage<ProjectReport>>(`${base}${toQuery(query)}`) : new Promise<never>(() => {}),
    [base, ready, JSON.stringify(query)],
  )

  if (!admin) {
    return (
      <div className="space-y-4">
        <PageHeader title="Báo cáo của tôi" description="Theo dõi kết quả các báo cáo đã gửi." />
        {state.status === 'loading' ? <LoadingState label="Đang tải báo cáo…" /> : state.status === 'error' ? <ApiErrorState error={state.error} onRetry={reload} /> : <>
          {state.data.items.length ? <ul className="space-y-3">{state.data.items.map((item) => <li key={item.id} className="space-y-2 rounded-xl border bg-card p-4 [overflow-wrap:anywhere]">
            <p className="font-semibold">{item.projectName}</p>
            <p className="text-sm">{REPORT_CATEGORIES[item.category]} · {REPORT_STATUSES[item.status]} · <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time></p>
            <p className="whitespace-pre-wrap">{item.description}</p>
          </li>)}</ul> : <EmptyState title="Chưa có báo cáo" />}
          <Pager page={state.data.page} totalPages={state.data.totalPages} busy={false} label="Phân trang báo cáo" onPage={(page) => change({ page: String(page) })} />
        </>}
      </div>
    )
  }

  const pending = filters.status === 'pending'
  const filtered = filters.status !== DEFAULTS.status || Boolean(filters.category)

  return (
    <div className="min-w-0 space-y-5">
      <AdminPageHeader title="Báo cáo dự án" description="Xem nội dung người dùng gửi và xử lý báo cáo đang chờ." />
      <AdminToolbar>
        <div className="grid w-full min-w-0 grid-cols-2 items-end gap-3 sm:max-w-lg">
          <Field id="report-status" label="Trạng thái" className="min-w-0 gap-1.5">
            <NativeSelect id="report-status" className="h-11 w-full md:h-10" value={filters.status} onChange={(event) => change({ status: event.target.value })}>
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              {Object.entries(REPORT_STATUSES).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          <Field id="report-category-filter" label="Loại" className="min-w-0 gap-1.5">
            <NativeSelect id="report-category-filter" className="h-11 w-full md:h-10" value={filters.category} onChange={(event) => change({ category: event.target.value })}>
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              {Object.entries(REPORT_CATEGORIES).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
        </div>
      </AdminToolbar>

      {state.status === 'loading' && <AdminLoading label="Đang tải báo cáo…" />}
      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'ok' && (
        <>
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground">
              <strong className="font-semibold text-foreground">{state.data.total.toLocaleString('vi-VN')}</strong> báo cáo{pending ? ' chờ xử lý' : ''}
            </p>
            {filtered && (
              <Button variant="ghost" className="min-h-11 text-primary md:min-h-8" onClick={() => change(DEFAULTS)}>
                Đặt lại bộ lọc
              </Button>
            )}
          </div>
          {state.data.items.length ? (
            <ReportTable items={state.data.items} onChanged={reload} />
          ) : (
            <EmptyState title={pending ? 'Không có báo cáo chờ xử lý' : 'Chưa có báo cáo phù hợp'} />
          )}
          <Pager page={state.data.page} totalPages={state.data.totalPages} busy={false} label="Phân trang báo cáo" onPage={(page) => change({ page: String(page) })} />
        </>
      )}
    </div>
  )
}

const reportCell = 'block min-w-0 p-0 align-top whitespace-normal [overflow-wrap:anywhere] xl:table-cell xl:px-4 xl:py-3'
const mobileLabel = 'mb-1 block text-xs font-medium text-muted-foreground xl:hidden'
const reportTone = { pending: 'warning', dismissed: 'neutral', resolved: 'success' } as const

function ReportTable({ items, onChanged }: { items: ProjectReport[]; onChanged: () => Promise<void> }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <Table role="table" aria-label="Danh sách báo cáo dự án" className="block xl:table xl:table-fixed">
        <TableHeader role="rowgroup" className="sr-only bg-muted/50 xl:not-sr-only xl:table-header-group">
          <TableRow role="row" className="hover:bg-transparent">
            <TableHead scope="col" className="w-[30%] px-4 text-muted-foreground">Dự án</TableHead>
            <TableHead scope="col" className="w-[18%] px-4 text-muted-foreground">Loại báo cáo</TableHead>
            <TableHead scope="col" className="w-[14%] px-4 text-muted-foreground">Trạng thái</TableHead>
            <TableHead scope="col" className="w-[16%] px-4 text-muted-foreground">Ngày gửi</TableHead>
            <TableHead scope="col" className="w-[22%] px-4 text-right text-muted-foreground">Thao tác</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody role="rowgroup" className="block xl:table-row-group">
          {items.map((item) => (
            <TableRow key={item.id} role="row" className="grid grid-cols-2 gap-3 p-4 xl:table-row">
              <TableCell role="cell" className={cn(reportCell, 'col-span-2')}>
                <Link href={`/projects/${encodeURIComponent(item.projectId)}`} className={cn(linkClass, 'font-semibold')}>
                  {item.projectName}
                </Link>
                <details className="mt-1">
                  <summary className={cn(linkClass, 'w-fit cursor-pointer rounded-sm py-3 text-xs focus-visible:outline-2 focus-visible:outline-ring xl:py-0.5')}>
                    Xem nội dung
                  </summary>
                  <p className="mt-1 text-sm whitespace-pre-wrap">{item.description}</p>
                </details>
              </TableCell>
              <TableCell role="cell" className={reportCell}>
                <span className={mobileLabel} aria-hidden="true">Loại báo cáo</span>
                {REPORT_CATEGORIES[item.category]}
              </TableCell>
              <TableCell role="cell" className={reportCell}>
                <span className={mobileLabel} aria-hidden="true">Trạng thái</span>
                <Badge className={cn('h-auto max-w-full whitespace-normal', toneClass[reportTone[item.status]])}>{REPORT_STATUSES[item.status]}</Badge>
              </TableCell>
              <TableCell role="cell" className={cn(reportCell, 'text-muted-foreground')}>
                <span className={mobileLabel} aria-hidden="true">Ngày gửi</span>
                <time dateTime={item.createdAt} className="tabular-nums">{formatTime(item.createdAt)}</time>
              </TableCell>
              <TableCell role="cell" className={cn(reportCell, 'col-span-2')}>
                {item.status === 'pending' && <ReportActions id={item.id} onChanged={onChanged} />}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function ReportActions({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  return (
    <div className="flex flex-wrap gap-2 xl:justify-end">
      {(['dismiss', 'hide_project'] as const).map((action) => {
        const hide = action === 'hide_project'
        const label = hide ? 'Ẩn dự án' : 'Bỏ qua'
        return (
          <TextDialog
            key={action}
            id={`${action}-${id}`}
            title={`${label}?`}
            description={
              hide ? <p>Dự án sẽ bị ẩn khỏi trang công khai. Báo cáo chuyển sang “Đã xử lý”.</p>
                : <p>Đóng báo cáo với kết quả “Bỏ qua”. Lý do sẽ được lưu cùng báo cáo.</p>
            }
            label="Lý do"
            minLength={10}
            maxLength={1000}
            submitLabel={label}
            variant={hide ? 'destructive' : 'default'}
            success="Đã xử lý báo cáo."
            onSubmit={(reason) => request(`/api/admin/reports/${id}`, { method: 'PATCH', body: { action, reason } })}
            onDone={onChanged}
          >
            <Button type="button" variant="outline" className={cn('min-h-11 xl:min-h-8', hide && 'text-destructive hover:text-destructive')}>{label}</Button>
          </TextDialog>
        )
      })}
    </div>
  )
}
