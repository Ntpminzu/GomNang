'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Eye, EyeOff, Search } from 'lucide-react'
import type { AdminPage, AdminProjectItem } from '@gomnang/domain/admin.ts'
import { PROJECT_STATUSES, STATUS_LABEL, type ProjectStatus } from '@gomnang/domain/types.ts'
import { request } from '@/libs/api/client.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { cn } from '@/libs/utils/cn.ts'
import { ApiErrorState, EmptyState, Field, TextDialog, linkClass, toneClass } from '@/presentation/components/index.ts'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { StatusBadge } from '@/presentation/modules/projects/components/status.tsx'
import { AdminGate, AdminLoading, AdminPageHeader, AdminToolbar, Pager } from '../components/AdminParts.tsx'
import { toQuery, useUrlFilters } from '../hooks/use-url-filters.ts'

/** Khớp moderationBody ở be/src/modules/admin/admin.schema.ts. */
const MODERATION_REASON = { min: 10, max: 1000 } as const

type Filters = { q: string; status: string; hidden: string; page: string }
const DEFAULTS: Filters = { q: '', status: '', hidden: '', page: '1' }
const clean = (f: Filters): Filters => ({
  q: f.q.slice(0, 100),
  status: PROJECT_STATUSES.includes(f.status as ProjectStatus) ? f.status : '',
  hidden: f.hidden === 'true' || f.hidden === 'false' ? f.hidden : '',
  page: /^[1-9]\d*$/.test(f.page) ? f.page : '1',
})

export default function AdminProjectsPage() {
  return (
    <AdminGate>
      <ProjectModeration />
    </AdminGate>
  )
}

/** QT-07/08 (SCRUM-70): admin tìm dự án ở mọi trạng thái, ẩn hoặc khôi phục kèm lý do. */
function ProjectModeration() {
  const { filters, change, ready } = useUrlFilters(DEFAULTS, clean)
  const [typed, setTyped] = useState('')
  const { state, reload } = useLoad(
    () => (ready ? request<AdminPage<AdminProjectItem>>(`/api/admin/projects${toQuery(filters)}`) : new Promise<never>(() => {})),
    [ready, filters],
  )
  // Giữ kết quả cũ khi đang tải trang mới, tránh nháy bảng.
  const [last, setLast] = useState<AdminPage<AdminProjectItem> | null>(null)
  useEffect(() => {
    if (state.status === 'ok') setLast(state.data)
  }, [state])
  useEffect(() => {
    if (ready) setTyped(filters.q)
    // Chỉ chép từ URL vào ô tìm một lần lúc đọc xong URL.
  }, [ready])
  useEffect(() => {
    const timer = setTimeout(() => {
      if (ready && typed !== filters.q) change({ q: typed })
    }, 300)
    return () => clearTimeout(timer)
  }, [typed, ready, filters.q, change])

  const result = state.status === 'ok' ? state.data : last
  const refreshing = state.status === 'loading' && result !== null
  const filtered = Boolean(filters.q || filters.status || filters.hidden)

  return (
    <div className="min-w-0 space-y-5">
      <AdminPageHeader title="Quản lý dự án" description="Theo dõi giai đoạn và kiểm duyệt hiển thị của dự án." />

      <AdminToolbar>
        <div role="search" className="grid w-full min-w-0 grid-cols-2 items-end gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <Field id="admin-project-search" label="Tìm theo tên hoặc mã dự án" className="col-span-2 gap-1.5 md:col-span-1">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                id="admin-project-search"
                type="search"
                placeholder="Nhập tên hoặc mã dự án"
                className="h-11 pl-9 md:h-10"
                maxLength={100}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
          </Field>
          <Field id="admin-project-status" label="Giai đoạn" className="min-w-0 gap-1.5">
            <NativeSelect id="admin-project-status" className="h-11 w-full md:h-10" value={filters.status} onChange={(e) => change({ status: e.target.value })}>
              <NativeSelectOption value="">Mọi giai đoạn</NativeSelectOption>
              {PROJECT_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>{STATUS_LABEL[status]}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field id="admin-project-moderation" label="Kiểm duyệt" className="min-w-0 gap-1.5">
            <NativeSelect id="admin-project-moderation" className="h-11 w-full md:h-10" value={filters.hidden} onChange={(e) => change({ hidden: e.target.value })}>
              <NativeSelectOption value="">Tất cả</NativeSelectOption>
              <NativeSelectOption value="true">Đang bị ẩn</NativeSelectOption>
              <NativeSelectOption value="false">Không bị ẩn</NativeSelectOption>
            </NativeSelect>
          </Field>
        </div>
      </AdminToolbar>

      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'loading' && !result && <AdminLoading label="Đang tải dự án…" />}
      {state.status !== 'error' && result && (
        <>
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground">
              <strong className="font-semibold text-foreground">{result.total.toLocaleString('vi-VN')}</strong> dự án{filtered ? ' khớp điều kiện lọc' : ''}
            </p>
            {filtered && (
              <Button variant="ghost" className="min-h-11 text-primary md:min-h-8" onClick={() => { setTyped(''); change({ q: '', status: '', hidden: '' }) }}>
                Xoá bộ lọc
              </Button>
            )}
          </div>
          {result.items.length === 0 ? (
            <EmptyState title="Không có dự án phù hợp" />
          ) : (
            <div aria-busy={refreshing} className={cn('min-w-0 overflow-hidden rounded-xl border bg-card transition-opacity', refreshing && 'opacity-60')}>
              <Table role="table" aria-label="Danh sách dự án" className="block xl:table xl:table-fixed">
                <TableHeader role="rowgroup" className="sr-only bg-muted/50 xl:not-sr-only xl:table-header-group">
                  <TableRow role="row" className="hover:bg-transparent">
                    <TableHead scope="col" className="w-[31%] px-4 text-muted-foreground">Dự án</TableHead>
                    <TableHead scope="col" className="w-[16%] px-4 text-muted-foreground">Người điều phối</TableHead>
                    <TableHead scope="col" className="w-[17%] px-4 text-muted-foreground">Giai đoạn</TableHead>
                    <TableHead scope="col" className="w-[21%] px-4 text-muted-foreground">Kiểm duyệt</TableHead>
                    <TableHead scope="col" className="w-[15%] px-4 text-right text-muted-foreground">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody role="rowgroup" className="block xl:table-row-group">
                  {result.items.map((project) => (
                    <ProjectRow key={project.id} project={project} onChanged={reload} />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pager page={result.page} totalPages={result.totalPages} busy={refreshing} label="Phân trang danh sách dự án" onPage={(page) => change({ page: String(page) })} />
        </>
      )}
    </div>
  )
}

const projectCell = 'block min-w-0 p-0 align-top whitespace-normal [overflow-wrap:anywhere] xl:table-cell xl:px-4 xl:py-3'
const mobileLabel = 'mb-1 block text-xs font-medium text-muted-foreground xl:hidden'

function ProjectRow({ project, onChanged }: { project: AdminProjectItem; onChanged: () => Promise<void> }) {
  const { id, name, coordinator, status, moderation, pendingMoneyCount } = project
  return (
    <TableRow role="row" className="grid grid-cols-2 gap-3 p-4 xl:table-row">
      <TableCell role="cell" className={cn(projectCell, 'col-span-2')}>
        <Link href={`/projects/${encodeURIComponent(id)}`} className={cn(linkClass, 'font-semibold')}>
          {name}
        </Link>
        <p className="mt-1 truncate font-mono text-xs text-muted-foreground" title={id}>
          {id}
        </p>
        {pendingMoneyCount > 0 && (
          <p className="mt-1 text-xs text-muted-foreground">
            {pendingMoneyCount.toLocaleString('vi-VN')} khoản tiền đang chờ xử lý
          </p>
        )}
      </TableCell>
      <TableCell role="cell" className={projectCell}>
        <span className={mobileLabel} aria-hidden="true">Người điều phối</span>
        {coordinator.name}
      </TableCell>
      <TableCell role="cell" className={projectCell}>
        <span className={mobileLabel} aria-hidden="true">Giai đoạn</span>
        <StatusBadge status={status} className="h-auto max-w-full whitespace-normal" />
      </TableCell>
      <TableCell role="cell" className={projectCell}>
        <span className={mobileLabel} aria-hidden="true">Kiểm duyệt</span>
        {moderation ? (
          <>
            <Badge variant="destructive">
              <EyeOff aria-hidden="true" />
              Đang bị ẩn
            </Badge>
            <details className="mt-1">
              <summary className={cn(linkClass, 'w-fit cursor-pointer rounded-sm py-2 text-xs focus-visible:outline-2 focus-visible:outline-ring xl:py-0.5')}>
                Lý do ẩn
              </summary>
              <p className="mt-1 text-xs text-muted-foreground"><time dateTime={moderation.hiddenAt}>{formatTime(moderation.hiddenAt)}</time></p>
              <p className="mt-1 text-sm whitespace-pre-wrap">{moderation.reason}</p>
            </details>
          </>
        ) : (
          <Badge variant="outline" className={toneClass.neutral}>Không bị ẩn</Badge>
        )}
      </TableCell>
      <TableCell role="cell" className={cn(projectCell, 'self-end text-right xl:align-top')}>
        <ProjectModerationAction project={project} onChanged={onChanged} />
      </TableCell>
    </TableRow>
  )
}

function ProjectModerationAction({ project, onChanged }: { project: AdminProjectItem; onChanged: () => Promise<void> }) {
  const hide = !project.moderation
  return (
    <TextDialog
      id={`moderation-reason-${project.id}`}
      title={hide ? `Ẩn “${project.name}”?` : `Khôi phục “${project.name}”?`}
      description={
        hide ? (
          <p>Dự án sẽ biến mất khỏi danh sách công khai. Khách mở liên kết sẽ thấy “Không tìm thấy”. Chủ dự án vẫn xem được lý do ẩn và đối soát các khoản đã nhận.</p>
        ) : (
          <p>Dự án sẽ được gỡ trạng thái ẩn. Giai đoạn hiện tại quyết định dự án có xuất hiện công khai hay không.</p>
        )
      }
      label="Lý do"
      placeholder={hide ? 'Nhập lý do cần ẩn dự án' : 'Nhập lý do khôi phục dự án'}
      minLength={MODERATION_REASON.min}
      maxLength={MODERATION_REASON.max}
      submitLabel={hide ? 'Ẩn dự án' : 'Khôi phục'}
      variant={hide ? 'destructive' : 'default'}
      success={hide ? 'Đã ẩn dự án.' : 'Đã khôi phục dự án.'}
      onSubmit={(reason) => request(`/api/admin/projects/${encodeURIComponent(project.id)}/${hide ? 'hide' : 'restore'}`, { method: 'POST', body: { reason } })}
      onDone={onChanged}
    >
      <Button type="button" variant={hide ? 'outline' : 'secondary'} className={cn('min-h-11 xl:min-h-8', hide && 'text-destructive hover:text-destructive')}>
        {hide ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        {hide ? 'Ẩn' : 'Khôi phục'}
      </Button>
    </TextDialog>
  )
}
