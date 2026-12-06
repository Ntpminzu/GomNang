'use client'

import { useState } from 'react'
import type { AdminPage, AdminUserDetail, AdminUserSummary } from '@gomnang/domain/admin.ts'
import { ROLES } from '@gomnang/domain/types.ts'
import { request } from '@/libs/api/client.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ApiErrorState, EmptyState, Field, LoadingState, PageHeader, TextDialog } from '@/presentation/components/index.ts'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { AdminGate, Pager } from '../components/AdminParts.tsx'
import { toQuery, useUrlFilters } from '../hooks/use-url-filters.ts'

const roleLabels = { user: 'Người dùng', verifier: 'Người xác minh', admin: 'Quản trị viên' }
const statusLabel = (status: AdminUserSummary['status']) => status === 'locked' ? 'Bị khóa' : 'Hoạt động'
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
  const { state, reload } = useLoad(() => ready ? request<AdminPage<AdminUserSummary>>(`/api/admin/users${toQuery(query)}`) : new Promise<never>(() => {}), [ready, query])
  return <div className="space-y-6">
    <PageHeader title="Quản lý tài khoản" description="Tìm tài khoản và xem tác động trước khi khóa." />
    {ready && <form key={JSON.stringify(query)} className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]" onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      change({ q: String(form.get('q')).trim(), role: String(form.get('role')), status: String(form.get('status')) })
    }}>
      <Field id="user-search" label="Tên hoặc email"><Input id="user-search" name="q" maxLength={100} defaultValue={query.q} /></Field>
      <Field id="user-role" label="Vai trò"><NativeSelect id="user-role" name="role" className="w-full" defaultValue={query.role}><NativeSelectOption value="">Tất cả</NativeSelectOption>{ROLES.map((role) => <NativeSelectOption key={role} value={role}>{roleLabels[role]}</NativeSelectOption>)}</NativeSelect></Field>
      <Field id="user-status" label="Trạng thái"><NativeSelect id="user-status" name="status" className="w-full" defaultValue={query.status}><NativeSelectOption value="">Tất cả</NativeSelectOption><NativeSelectOption value="active">Hoạt động</NativeSelectOption><NativeSelectOption value="locked">Bị khóa</NativeSelectOption></NativeSelect></Field>
      <Button size="lg" type="submit">Tìm tài khoản</Button>
    </form>}
    {state.status === 'loading' ? <LoadingState label="Đang tải tài khoản…" /> : state.status === 'error' ? <ApiErrorState error={state.error} onRetry={reload} /> : <>
      {!state.data.items.length && <EmptyState title="Không tìm thấy tài khoản"><p>Thử đổi từ khóa hoặc bộ lọc.</p></EmptyState>}
      <ul className="divide-y rounded-xl border bg-card">{state.data.items.map((user) => <li key={user.id} className="grid items-center gap-2 p-4 sm:grid-cols-[2fr_1fr_1fr_auto]">
        <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-medium">{user.displayName}</p><p className="text-sm text-muted-foreground">{user.email}</p></div>
        <span className="text-sm">{roleLabels[user.role]}</span><Badge variant="outline">{statusLabel(user.status)}</Badge>
        <Button size="lg" variant="outline" onClick={() => setSelected(user)} aria-label={`Xem tài khoản ${user.displayName}`}>Xem chi tiết</Button>
      </li>)}</ul>
      <Pager page={state.data.page} totalPages={state.data.totalPages} busy={false} label="Phân trang tài khoản" onPage={(page) => change({ page: String(page) })} />
    </>}
    {selected && <Dialog open onOpenChange={(open) => { if (!open) setSelected(null) }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle>{selected.displayName}</DialogTitle><DialogDescription>Chi tiết và lịch sử trạng thái tài khoản.</DialogDescription></DialogHeader>
      <UserDetail id={selected.id} onUpdated={reload} />
    </DialogContent></Dialog>}
  </div>
}

function UserDetail({ id, onUpdated }: { id: string; onUpdated: () => void }) {
  const base = `/api/admin/users/${encodeURIComponent(id)}`
  const { state, reload } = useLoad(() => request<AdminUserDetail>(base), [base])
  if (state.status === 'loading') return <LoadingState label="Đang tải chi tiết…" />
  if (state.status === 'error') return <ApiErrorState error={state.error} onRetry={reload} />
  const user = state.data
  const lock = user.status === 'active'
  const action = lock ? 'Khóa tài khoản' : 'Mở khóa tài khoản'
  return <div className="space-y-4">
    <p className="[overflow-wrap:anywhere]">{user.email} · {roleLabels[user.role]} · {statusLabel(user.status)}</p>
    <p>Dự án đang hoạt động: <strong>{user.activeProjectCount}</strong> · Khoản tiền đang chờ: <strong>{user.pendingMoneyCount}</strong></p>
    <h3 className="font-medium">Lịch sử khóa và mở khóa</h3>
    {user.lockHistory.length ? <ul className="space-y-2">{user.lockHistory.map((entry) => <li key={entry.id} className="text-sm [overflow-wrap:anywhere]">
      {entry.action === 'user_locked' ? 'Khóa' : 'Mở khóa'} · {formatTime(entry.at)} — {entry.reason}
    </li>)}</ul> : <p className="text-sm text-muted-foreground">Chưa có thao tác.</p>}
    {user.role !== 'admin' && <TextDialog id={`account-reason-${id}`} title={`${action}?`} label="Lý do" minLength={10} maxLength={500}
      description={<p>{lock ? `Thu hồi các phiên đăng nhập. ${user.pendingMoneyCount} khoản tiền đang chờ được giữ nguyên.` : 'Người dùng cần đăng nhập lại.'}</p>}
      variant={lock ? 'destructive' : 'default'} submitLabel={action} success={lock ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.'}
      onSubmit={(reason) => request(`${base}/${lock ? 'lock' : 'unlock'}`, { method: 'POST', body: { reason } })} onDone={() => { reload(); onUpdated() }}>
      <Button size="lg" variant={lock ? 'destructive' : 'outline'}>{action}</Button>
    </TextDialog>}
  </div>
}
