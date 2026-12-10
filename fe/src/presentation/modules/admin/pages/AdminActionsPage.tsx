'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Eye, EyeOff, Lock, LockOpen, UserPlus, type LucideIcon } from 'lucide-react'
import { ADMIN_ACTIONS, type AdminAction, type AdminActionEntry, type AdminPage } from '@gomnang/domain/admin.ts'
import { request } from '@/libs/api/client.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { cn } from '@/libs/utils/cn.ts'
import { ApiErrorState, EmptyState, Field, linkClass, toneClass, type Tone } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { AdminGate, AdminLoading, AdminPageHeader, AdminToolbar, Pager } from '../components/AdminParts.tsx'
import { toQuery, useUrlFilters } from '../hooks/use-url-filters.ts'

type TargetType = AdminActionEntry['target']['type']
const ACTION: Record<AdminAction, { label: string; Icon: LucideIcon; tone: Tone }> = {
  project_hidden: { label: 'Ẩn dự án', Icon: EyeOff, tone: 'danger' },
  project_restored: { label: 'Khôi phục dự án', Icon: Eye, tone: 'success' },
  verifier_created: { label: 'Cấp tài khoản kiểm duyệt', Icon: UserPlus, tone: 'primary' },
  user_locked: { label: 'Khóa tài khoản', Icon: Lock, tone: 'danger' },
  user_unlocked: { label: 'Mở khóa tài khoản', Icon: LockOpen, tone: 'success' },
}
const TARGET_LABEL: Record<TargetType, string> = { project: 'Dự án', user: 'Tài khoản' }
const TARGET_TYPES = Object.keys(TARGET_LABEL) as TargetType[]
const DATE = /^\d{4}-\d{2}-\d{2}$/

type Filters = { action: string; targetType: string; from: string; to: string; page: string }
const DEFAULTS: Filters = { action: '', targetType: '', from: '', to: '', page: '1' }
const clean = (f: Filters): Filters => ({
  action: ADMIN_ACTIONS.includes(f.action as AdminAction) ? f.action : '',
  targetType: TARGET_TYPES.includes(f.targetType as TargetType) ? f.targetType : '',
  from: DATE.test(f.from) ? f.from : '',
  to: DATE.test(f.to) ? f.to : '',
  page: /^[1-9]\d*$/.test(f.page) ? f.page : '1',
})

export default function AdminActionsPage() {
  return (
    <AdminGate>
      <ActionLog />
    </AdminGate>
  )
}

/** QT-10 (SCRUM-72): nhật ký thao tác quản trị, chỉ đọc — không có nút sửa hay xoá. */
function ActionLog() {
  const { filters, change, ready } = useUrlFilters(DEFAULTS, clean)
  // Máy chủ cần đủ cả from và to, from ≤ to (admin.schema.ts); sai thì báo ngay ở ô, không gọi API.
  const rangeError = (filters.from === '') !== (filters.to === '') ? 'Chọn đủ cả ngày bắt đầu và ngày kết thúc.' : filters.from > filters.to ? 'Ngày kết thúc phải sau ngày bắt đầu.' : undefined
  const badRange = !!rangeError
  const { state, reload } = useLoad(
    () =>
      ready && !badRange ? request<AdminPage<AdminActionEntry>>(`/api/admin/actions${toQuery(filters)}`) : new Promise<never>(() => {}),
    [ready, badRange, filters],
  )
  const [last, setLast] = useState<AdminPage<AdminActionEntry> | null>(null)
  useEffect(() => {
    if (state.status === 'ok') setLast(state.data)
  }, [state])

  const result = state.status === 'ok' ? state.data : last
  const refreshing = state.status === 'loading' && result !== null
  const filtered = Boolean(filters.action || filters.targetType || filters.from || filters.to)

  return (
    <div className="min-w-0 space-y-6">
      <AdminPageHeader title="Lịch sử quản trị" description="Mọi thao tác của quản trị viên đều được ghi lại kèm lý do và không sửa được. Mới nhất ở trên cùng." />

      <AdminToolbar>
        <div role="search" aria-label="Bộ lọc lịch sử quản trị" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field id="filter-action" label="Thao tác">
            <NativeSelect id="filter-action" className="h-11 w-full" value={filters.action} onChange={(e) => change({ action: e.target.value })}>
              <NativeSelectOption value="">Mọi thao tác</NativeSelectOption>
              {ADMIN_ACTIONS.map((a) => (
                <NativeSelectOption key={a} value={a}>
                  {ACTION[a].label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field id="filter-target" label="Đối tượng">
            <NativeSelect id="filter-target" className="h-11 w-full" value={filters.targetType} onChange={(e) => change({ targetType: e.target.value })}>
              <NativeSelectOption value="">Mọi đối tượng</NativeSelectOption>
              {TARGET_TYPES.map((t) => (
                <NativeSelectOption key={t} value={t}>
                  {TARGET_LABEL[t]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field id="filter-from" label="Từ ngày">
            <Input id="filter-from" type="date" className="h-11" value={filters.from} max={filters.to || undefined} onChange={(e) => change({ from: e.target.value })} />
          </Field>
          <Field id="filter-to" label="Đến ngày" error={rangeError}>
            <Input
              id="filter-to"
              type="date"
              className="h-11"
              aria-invalid={badRange || undefined}
              aria-describedby={rangeError ? 'filter-to-error' : undefined}
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => change({ to: e.target.value })}
            />
          </Field>
        </div>
      </AdminToolbar>

      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'loading' && !result && !badRange && <AdminLoading label="Đang tải lịch sử…" />}
      {state.status !== 'error' && result && !badRange && (
        <>
          {result.items.length === 0 ? (
            <EmptyState title={filtered ? 'Không có thao tác nào khớp điều kiện lọc' : 'Chưa có thao tác quản trị nào'}>
              {filtered && (
                <Button variant="outline" onClick={() => change({ action: '', targetType: '', from: '', to: '' })}>
                  Xoá bộ lọc
                </Button>
              )}
            </EmptyState>
          ) : (
            <div
              role="region"
              aria-label="Bảng lịch sử quản trị"
              aria-busy={refreshing}
              tabIndex={0}
              className={cn(
                'overflow-x-auto rounded-xl border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-opacity [&>[data-slot=table-container]]:overflow-visible',
                refreshing && 'opacity-60',
              )}
            >
              <Table aria-label="Thao tác quản trị" className="min-w-[48rem] table-fixed [&_td]:px-4 [&_td]:py-3 [&_td]:align-top [&_td]:whitespace-normal [&_th]:px-4">
                <TableHeader className="bg-muted/45">
                  <TableRow>
                    <TableHead scope="col" className="w-1/4">Thao tác</TableHead>
                    <TableHead scope="col" className="w-1/5">Đối tượng</TableHead>
                    <TableHead scope="col" className="w-[15%]">Người thực hiện</TableHead>
                    <TableHead scope="col" className="w-[15%]">Thời điểm</TableHead>
                    <TableHead scope="col" className="w-1/4">Lý do</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.items.map((a) => (
                    <ActionRow key={a.id} action={a} />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <Pager page={result.page} totalPages={result.totalPages} busy={refreshing} label="Phân trang lịch sử quản trị" onPage={(page) => change({ page: String(page) })} />
        </>
      )}
    </div>
  )
}

function ActionRow({ action: a }: { action: AdminActionEntry }) {
  const { label, Icon, tone } = ACTION[a.action]
  const changed = a.before || a.after
  return (
    <TableRow>
      <TableCell>
        <div className="flex items-start gap-2.5">
          <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-md', toneClass[tone])}>
            <Icon className="size-4" />
          </span>
          <span className="py-1.5 font-medium [overflow-wrap:anywhere]">{label}</span>
        </div>
      </TableCell>
      <TableCell>
        <Link href={a.target.type === 'project' ? `/projects/${encodeURIComponent(a.target.id)}` : `/u/${encodeURIComponent(a.target.id)}`} className={cn(linkClass, '[overflow-wrap:anywhere]')}>
          {a.target.name}
        </Link>
        <p className="mt-0.5 text-xs text-muted-foreground">{TARGET_LABEL[a.target.type]}</p>
      </TableCell>
      <TableCell className="[overflow-wrap:anywhere]">{a.actor.name}</TableCell>
      <TableCell className="text-muted-foreground tabular-nums">
        <time dateTime={a.at}>{formatTime(a.at)}</time>
      </TableCell>
      <TableCell>
        <p className="whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{a.reason || '—'}</p>
        {changed && (
          <details className="mt-1 text-xs">
            <summary className="cursor-pointer rounded-sm py-2 font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring">Xem trạng thái trước và sau</summary>
            <dl className="space-y-2">
              <div>
                <dt className="font-medium">Trước</dt>
                <dd><pre className="mt-1 rounded-md bg-muted p-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{JSON.stringify(a.before, null, 2)}</pre></dd>
              </div>
              <div>
                <dt className="font-medium">Sau</dt>
                <dd><pre className="mt-1 rounded-md bg-muted p-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{JSON.stringify(a.after, null, 2)}</pre></dd>
              </div>
            </dl>
          </details>
        )}
      </TableCell>
    </TableRow>
  )
}
