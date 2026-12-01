'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Eye, EyeOff, Search } from 'lucide-react'
import type { AdminPage, AdminProjectItem } from '@gomnang/domain/admin.ts'
import { PROJECT_STATUSES, STATUS_LABEL, type ProjectStatus } from '@gomnang/domain/types.ts'
import { request } from '@/libs/api/client.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { cn } from '@/libs/utils/cn.ts'
import { ApiErrorState, EmptyState, LoadingState, PageHeader, TextDialog, linkClass, toneClass } from '@/presentation/components/index.ts'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { StatusBadge } from '@/presentation/modules/projects/components/status.tsx'
import { AdminGate, Pager } from '../components/AdminParts.tsx'
import { AssignDialog } from '../components/AssignDialog.tsx'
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
    <div className="space-y-6">
      <PageHeader eyebrow="Quản trị" title="Quản lý dự án" description="Tìm dự án ở mọi trạng thái. Ẩn dự án có dấu hiệu sai phạm, khôi phục khi đã làm rõ. Mỗi thao tác cần lý do và được ghi vào lịch sử quản trị." />

      <div role="search" className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_180px]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Tìm theo tên hoặc mã dự án"
            placeholder="Tìm theo tên hoặc mã dự án"
            className="h-10 pl-9"
            maxLength={100}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <NativeSelect aria-label="Trạng thái" className="h-10 w-full" value={filters.status} onChange={(e) => change({ status: e.target.value })}>
          <NativeSelectOption value="">Mọi trạng thái</NativeSelectOption>
          {PROJECT_STATUSES.map((s) => (
            <NativeSelectOption key={s} value={s}>
              {STATUS_LABEL[s]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Hiển thị" className="h-10 w-full" value={filters.hidden} onChange={(e) => change({ hidden: e.target.value })}>
          <NativeSelectOption value="">Ẩn và không ẩn</NativeSelectOption>
          <NativeSelectOption value="true">Đang bị ẩn</NativeSelectOption>
          <NativeSelectOption value="false">Đang hiển thị</NativeSelectOption>
        </NativeSelect>
      </div>

      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'loading' && !result && <LoadingState label="Đang tải dự án…" />}
      {state.status !== 'error' && result && (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {result.total.toLocaleString('vi-VN')} dự án{filtered ? ' khớp điều kiện lọc' : ''}
          </p>
          {result.items.length === 0 ? (
            <EmptyState title="Không có dự án phù hợp">
              {filtered && (
                <Button variant="outline" onClick={() => { setTyped(''); change({ q: '', status: '', hidden: '' }) }}>
                  Xoá bộ lọc
                </Button>
              )}
            </EmptyState>
          ) : (
            <div aria-busy={refreshing} className={cn('overflow-hidden rounded-xl border bg-card transition-opacity', refreshing && 'opacity-60')}>
              {/* Một bố cục cho mọi màn: dưới md mỗi dòng là một thẻ, từ md trở lên thành hàng của bảng. */}
              <div aria-hidden="true" className="hidden gap-4 border-b bg-muted/50 px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_220px]">
                <span>Dự án</span>
                <span>Người điều phối</span>
                <span>Trạng thái</span>
                <span className="text-right">Thao tác</span>
              </div>
              <ul className="divide-y">
                {result.items.map((p) => (
                  <ProjectRow key={p.id} project={p} onChanged={reload} />
                ))}
              </ul>
            </div>
          )}
          <Pager page={result.page} totalPages={result.totalPages} busy={refreshing} label="Phân trang danh sách dự án" onPage={(page) => change({ page: String(page) })} />
        </>
      )}
    </div>
  )
}

function ProjectRow({ project: p, onChanged }: { project: AdminProjectItem; onChanged: () => Promise<void> }) {
  const hide = !p.moderation
  return (
    <li className={cn('grid gap-3 p-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_220px] md:items-center md:gap-4', p.moderation && 'bg-destructive/5')}>
      <div className="min-w-0">
        <Link href={`/projects/${p.id}`} className={cn(linkClass, 'line-clamp-2 break-words')}>
          {p.name}
        </Link>
        <p className="truncate font-mono text-xs text-muted-foreground" title={p.id}>
          {p.id}
        </p>
        {p.moderation && (
          <p className="mt-1 text-xs break-words text-destructive">
            Ẩn lúc {formatTime(p.moderation.hiddenAt)}: {p.moderation.reason}
          </p>
        )}
        {p.pendingMoneyCount > 0 && <p className="mt-1 text-xs text-muted-foreground">{p.pendingMoneyCount} khoản tiền đang chờ xử lý</p>}
      </div>
      <p className="min-w-0 truncate text-sm">
        <span className="text-muted-foreground md:hidden">Điều phối: </span>
        {p.coordinator.name}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <StatusBadge status={p.status} />
        {p.moderation && (
          <Badge className={cn('gap-1', toneClass.danger)}>
            <EyeOff aria-hidden="true" />
            Đang bị ẩn
          </Badge>
        )}
      </div>
      <div className="flex flex-wrap gap-2 md:justify-end">
        {p.status === 'pending_verification' && !p.moderation && <AssignDialog projectId={p.id} projectName={p.name} onDone={onChanged} />}
        <TextDialog
          id={`moderation-reason-${p.id}`}
          title={hide ? `Ẩn “${p.name}”?` : `Khôi phục “${p.name}”?`}
          description={
            hide ? (
              <p>Dự án biến mất khỏi danh sách và trang công khai; người ngoài mở link sẽ thấy “Không tìm thấy”. Chủ dự án vẫn thấy lý do và đối soát được các khoản cũ.</p>
            ) : (
              <p>Dự án hiện lại theo đúng trạng thái vòng đời hiện tại.</p>
            )
          }
          label="Lý do"
          placeholder={hide ? 'Ví dụ: Nhiều báo cáo về thông tin người nhận không đúng sự thật.' : 'Ví dụ: Đã xác minh lại với chủ dự án, thông tin đúng.'}
          minLength={MODERATION_REASON.min}
          maxLength={MODERATION_REASON.max}
          submitLabel={hide ? 'Ẩn dự án' : 'Khôi phục'}
          variant={hide ? 'destructive' : 'default'}
          success={hide ? 'Đã ẩn dự án.' : 'Đã khôi phục dự án.'}
          onSubmit={(reason) => request(`/api/admin/projects/${encodeURIComponent(p.id)}/${hide ? 'hide' : 'restore'}`, { method: 'POST', body: { reason } })}
          onDone={onChanged}
        >
          <Button variant={hide ? 'outline' : 'secondary'} className={cn(hide && 'text-destructive hover:text-destructive')}>
            {hide ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            {hide ? 'Ẩn' : 'Khôi phục'}
          </Button>
        </TextDialog>
      </div>
    </li>
  )
}
