'use client'

import { useRef, useState } from 'react'
import { ChevronRight, CircleCheck, LockKeyhole, Search } from 'lucide-react'
import type { AdminPage, AdminUserDetail, AdminUserSummary } from '@gomnang/domain/admin.ts'
import { ROLES } from '@gomnang/domain/types.ts'
import { request } from '@/libs/api/client.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ApiErrorState, EmptyState, Field, TextDialog } from '@/presentation/components/index.ts'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { AdminGate, AdminLoading, AdminPageHeader, AdminToolbar, Pager } from '../components/AdminParts.tsx'
import { toQuery, useUrlFilters } from '../hooks/use-url-filters.ts'

const roleLabels = { user: 'Người dùng', verifier: 'Người xác minh', admin: 'Quản trị viên' }
type Filters = { q: string; role: string; status: string; page: string }
const DEFAULTS: Filters = { q: '', role: '', status: '', page: '1' }
const clean = (f: Filters): Filters => ({ q: f.q.trim().slice(0, 100), role: (ROLES as readonly string[]).includes(f.role) ? f.role : '',
  status: ['active', 'locked'].includes(f.status) ? f.status : '', page: /^[1-9]\d*$/.test(f.page) ? f.page : '1' })

export default function AdminUsersPage() {
  return <AdminGate><UserList /></AdminGate>
}

function UserList() {
  const { filters: query, change, ready } = useUrlFilters(DEFAULTS, clean)
  const [selected, setSelected] = useState<AdminUserSummary | null>(null)
  const detailTrigger = useRef<HTMLButtonElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const { state, reload } = useLoad(() => ready ? request<AdminPage<AdminUserSummary>>(`/api/admin/users${toQuery(query)}`) : new Promise<never>(() => {}), [ready, query])
  return (
    <div className="space-y-5">
      <AdminPageHeader title="Quản lý tài khoản" description="Tìm tài khoản và xem tác động trước khi khóa." />
      {ready && (
        <AdminToolbar>
          <form
            key={JSON.stringify(query)}
            className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              change({ q: String(form.get('q')).trim(), role: String(form.get('role')), status: String(form.get('status')) })
            }}
          >
            <Field id="user-search" label="Tên hoặc email">
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="user-search" name="q" maxLength={100} defaultValue={query.q} className="h-11 pl-9" />
              </div>
            </Field>
            <Field id="user-role" label="Vai trò">
              <NativeSelect id="user-role" name="role" className="h-11 w-full" defaultValue={query.role}>
                <NativeSelectOption value="">Tất cả</NativeSelectOption>
                {ROLES.map((role) => <NativeSelectOption key={role} value={role}>{roleLabels[role]}</NativeSelectOption>)}
              </NativeSelect>
            </Field>
            <Field id="user-status" label="Trạng thái">
              <NativeSelect id="user-status" name="status" className="h-11 w-full" defaultValue={query.status}>
                <NativeSelectOption value="">Tất cả</NativeSelectOption>
                <NativeSelectOption value="active">Hoạt động</NativeSelectOption>
                <NativeSelectOption value="locked">Bị khóa</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Button size="xl" type="submit">Tìm tài khoản</Button>
          </form>
        </AdminToolbar>
      )}
      <section aria-labelledby="admin-users-list-title" className="min-w-0 overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-5">
          <h2 id="admin-users-list-title" ref={listHeading} tabIndex={-1} className="scroll-mt-24 font-semibold">Danh sách tài khoản</h2>
          {state.status === 'ok' && <p className="text-sm text-muted-foreground tabular-nums">{state.data.total} tài khoản</p>}
        </div>
        {state.status === 'loading' ? (
          <div className="border-t p-4"><AdminLoading label="Đang tải tài khoản…" /></div>
        ) : state.status === 'error' ? (
          <div className="border-t p-4"><ApiErrorState error={state.error} onRetry={reload} /></div>
        ) : (
          <>
            {state.data.items.length ? (
              <Table aria-labelledby="admin-users-list-title" className="table-fixed border-t">
                <TableHeader className="bg-muted/65">
                  <TableRow className="hover:bg-transparent">
                    <TableHead scope="col" className="pl-4 text-muted-foreground sm:pl-5">Tài khoản</TableHead>
                    <TableHead scope="col" className="hidden w-36 text-muted-foreground lg:table-cell">Vai trò</TableHead>
                    <TableHead scope="col" className="hidden w-32 text-muted-foreground lg:table-cell">Trạng thái</TableHead>
                    <TableHead scope="col" className="w-32 pr-4 text-right text-muted-foreground sm:w-40 sm:pr-5">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {state.data.items.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell className="py-3 pl-4 whitespace-normal sm:pl-5">
                        <p className="font-semibold [overflow-wrap:anywhere]">{user.displayName}</p>
                        <p className="mt-0.5 text-muted-foreground [overflow-wrap:anywhere]">{user.email}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 lg:hidden">
                          <span className="text-xs text-muted-foreground">{roleLabels[user.role]}</span>
                          <AccountStatus status={user.status} />
                        </div>
                      </TableCell>
                      <TableCell className="hidden whitespace-normal lg:table-cell">{roleLabels[user.role]}</TableCell>
                      <TableCell className="hidden lg:table-cell"><AccountStatus status={user.status} /></TableCell>
                      <TableCell className="pr-4 text-right sm:pr-5">
                        <Button
                          size="lg"
                          variant="ghost"
                          className="min-h-11 text-primary"
                          aria-label={`Xem tài khoản ${user.displayName}`}
                          aria-haspopup="dialog"
                          onClick={(event) => {
                            detailTrigger.current = event.currentTarget
                            setSelected(user)
                          }}
                        >
                          Xem chi tiết <ChevronRight aria-hidden="true" className="hidden sm:block" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="border-t p-4"><EmptyState title="Không tìm thấy tài khoản"><p>Thử đổi từ khóa hoặc bộ lọc.</p></EmptyState></div>
            )}
            {state.data.totalPages > 1 && (
              <div className="border-t px-4 py-3 sm:px-5">
                <Pager page={state.data.page} totalPages={state.data.totalPages} busy={false} label="Phân trang tài khoản" onPage={(page) => change({ page: String(page) })} />
              </div>
            )}
          </>
        )}
      </section>
      {selected && (
        <Dialog open onOpenChange={(open) => { if (!open) setSelected(null) }}>
          <DialogContent
            className="max-h-[90dvh] overflow-y-auto p-5 sm:max-w-xl sm:p-6"
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              const trigger = detailTrigger.current
              if (trigger?.isConnected) trigger.focus()
              else listHeading.current?.focus()
            }}
          >
            <DialogHeader className="pr-7">
              <DialogTitle className="text-xl [overflow-wrap:anywhere]">{selected.displayName}</DialogTitle>
              <DialogDescription>Chi tiết và lịch sử trạng thái tài khoản.</DialogDescription>
            </DialogHeader>
            <UserDetail id={selected.id} onUpdated={reload} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function AccountStatus({ status }: { status: AdminUserSummary['status'] }) {
  if (status === 'locked') return <Badge variant="destructive" className="h-6"><LockKeyhole aria-hidden="true" />Bị khóa</Badge>
  return <Badge className="h-6 bg-success/10 text-success"><CircleCheck aria-hidden="true" />Hoạt động</Badge>
}

function UserDetail({ id, onUpdated }: { id: string; onUpdated: () => void }) {
  const base = `/api/admin/users/${encodeURIComponent(id)}`
  const { state, reload } = useLoad(() => request<AdminUserDetail>(base), [base])
  if (state.status === 'loading') return <AdminLoading label="Đang tải chi tiết…" />
  if (state.status === 'error') return <ApiErrorState error={state.error} onRetry={reload} />
  const user = state.data
  const lock = user.status === 'active'
  const action = lock ? 'Khóa tài khoản' : 'Mở khóa tài khoản'
  return <div className="space-y-4">
    <div className="space-y-2">
      <p className="text-muted-foreground [overflow-wrap:anywhere]">{user.email}</p>
      <div className="flex flex-wrap items-center gap-2"><Badge variant="outline" className="h-6">{roleLabels[user.role]}</Badge><AccountStatus status={user.status} /></div>
    </div>
    <dl className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border bg-muted/40 p-3"><dt className="text-muted-foreground">Dự án đang hoạt động</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{user.activeProjectCount}</dd></div>
      <div className="rounded-lg border bg-muted/40 p-3"><dt className="text-muted-foreground">Khoản tiền đang chờ</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{user.pendingMoneyCount}</dd></div>
    </dl>
    <div className="space-y-2">
      <h3 className="font-medium">Lịch sử khóa và mở khóa</h3>
      {user.lockHistory.length ? <ul className="divide-y rounded-lg border">{user.lockHistory.map((entry) => <li key={entry.id} className="space-y-1 p-3 text-sm [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="font-medium">{entry.action === 'user_locked' ? 'Khóa' : 'Mở khóa'}</span><time dateTime={entry.at} className="text-xs text-muted-foreground">{formatTime(entry.at)}</time></div>
        <p>{entry.reason}</p>
      </li>)}</ul> : <p className="text-sm text-muted-foreground">Chưa có thao tác.</p>}
    </div>
    {user.role !== 'admin' && <TextDialog id={`account-reason-${id}`} title={`${action}?`} label="Lý do" minLength={10} maxLength={500}
      description={<p>{lock ? `Thu hồi các phiên đăng nhập. ${user.pendingMoneyCount} khoản tiền đang chờ được giữ nguyên.` : 'Người dùng cần đăng nhập lại.'}</p>}
      variant={lock ? 'destructive' : 'default'} submitLabel={action} success={lock ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.'}
      onSubmit={(reason) => request(`${base}/${lock ? 'lock' : 'unlock'}`, { method: 'POST', body: { reason } })} onDone={() => { reload(); onUpdated() }}>
      <Button size="xl" variant={lock ? 'destructive' : 'outline'}>{action}</Button>
    </TextDialog>}
  </div>
}
