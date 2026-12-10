'use client'

import { useRef, useState } from 'react'
import { Plus, RotateCw } from 'lucide-react'
import type { VerifierAccount } from '@gomnang/domain/types.ts'
import { request } from '@/libs/api/client.ts'
import { refreshSession } from '@/libs/api/http/auth.ts'
import { toApiError, type ApiError } from '@/libs/api/errors.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { useSession } from '@/presentation/providers/SessionProvider.tsx'
import { ApiErrorState, ErrorAlert, Field, EmptyState, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { PasswordToggle } from '@/presentation/modules/auth/components/AuthCard.tsx'
import { AdminLoading, AdminPageHeader } from '../components/AdminParts.tsx'

const emptyForm = { name: '', email: '', password: '', confirmPassword: '' }

export default function VerifiersPage() {
  const { user, ready } = useSession()
  if (!ready) return <AdminLoading label="Đang kiểm tra phiên…" />
  if (user?.role !== 'admin') return <EmptyState title="Không có quyền xem trang này"><p>Chỉ quản trị viên được cấp tài khoản kiểm duyệt.</p></EmptyState>
  return <VerifierManagement />
}

function VerifierManagement() {
  const listHeading = useRef<HTMLHeadingElement>(null)
  const [form, setForm] = useState(emptyForm)
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [success, setSuccess] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const { state, reload } = useLoad(async () => {
    try {
      return await request<VerifierAccount[]>('/api/admin/verifiers')
    } catch (err) {
      const failure = toApiError(err)
      if (failure.status === 403) void refreshSession().catch(() => {})
      throw failure
    }
  })

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setSuccess('')
    setUncertain(false)
    try {
      const created = await request<VerifierAccount>('/api/admin/verifiers', { method: 'POST', body: form })
      setSuccess('Đã tạo tài khoản ' + created.email + '. Cung cấp mật khẩu riêng cho người kiểm duyệt.')
      setForm(emptyForm)
      await reload()
    } catch (err) {
      const failure = toApiError(err)
      setError(failure)
      setUncertain(failure.status >= 500)
      if (failure.status === 403) void refreshSession().catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const update = (key: keyof typeof form, value: string) => setForm((old) => ({ ...old, [key]: value }))
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Tài khoản kiểm duyệt"
        description="Cấp và quản lý tài khoản cho người xác minh dự án."
        action={<Button asChild size="xl"><a href="#create-verifier"><Plus aria-hidden="true" />Cấp tài khoản</a></Button>}
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.66fr)]">
        <section aria-labelledby="verifiers-list-title" className="min-w-0 overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
            <div className="space-y-1">
              <h2 id="verifiers-list-title" ref={listHeading} tabIndex={-1} className="scroll-mt-24 font-semibold">Danh sách người kiểm duyệt</h2>
              {state.status === 'ok' && <p className="text-sm text-muted-foreground tabular-nums">{state.data.length} tài khoản</p>}
            </div>
            <Button variant="outline" size="lg" className="min-h-11" onClick={() => void reload()}>
              <RotateCw aria-hidden="true" /> Tải lại danh sách
            </Button>
          </div>
          {state.status === 'loading' ? (
            <div className="border-t p-4"><AdminLoading label="Đang tải tài khoản…" /></div>
          ) : state.status === 'error' ? (
            <div className="border-t p-4"><ApiErrorState error={state.error} onRetry={reload} /></div>
          ) : state.data.length ? (
            <Table aria-labelledby="verifiers-list-title" className="table-fixed border-t">
              <TableHeader className="bg-muted/65">
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className="pl-4 text-muted-foreground sm:pl-5">Tài khoản</TableHead>
                  <TableHead scope="col" className="w-28 pr-4 text-muted-foreground sm:w-40 sm:pr-5">Ngày tạo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.data.map((account) => (
                  <TableRow key={account.id}>
                    <TableCell className="py-3 pl-4 whitespace-normal sm:pl-5">
                      <p className="font-semibold [overflow-wrap:anywhere]">{account.name}</p>
                      <p className="mt-0.5 text-muted-foreground [overflow-wrap:anywhere]">{account.email}</p>
                    </TableCell>
                    <TableCell className="pr-4 whitespace-normal text-muted-foreground tabular-nums sm:pr-5">
                      <time dateTime={account.createdAt}>{formatTime(account.createdAt)}</time>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="border-t p-4"><EmptyState title="Chưa có tài khoản kiểm duyệt" /></div>
          )}
        </section>
        <section id="create-verifier" tabIndex={-1} className="min-w-0 scroll-mt-24 rounded-xl border bg-card" aria-labelledby="create-verifier-title">
          <div className="space-y-1 border-b px-4 py-4 sm:px-5">
            <h2 id="create-verifier-title" className="font-semibold">Tạo người kiểm duyệt</h2>
            <p className="text-sm text-muted-foreground">Người nhận có thể tự đổi mật khẩu sau khi đăng nhập.</p>
          </div>
          <div className="px-4 py-4 sm:px-5">
            <ErrorAlert error={error} />
            {success && <p role="status" className="mb-4 rounded-lg bg-success/10 p-3 text-sm text-success [overflow-wrap:anywhere]">{success}</p>}
            {uncertain && (
              <div className="mb-4 space-y-2 rounded-lg border border-warning/30 bg-warning/8 p-3 text-sm" role="alert">
                <p>Kết quả có thể đã được lưu. Kiểm tra danh sách trước khi thử lại. Nếu email đã xuất hiện, mật khẩu vừa nhập vẫn cần được xác minh.</p>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => {
                    void reload()
                    listHeading.current?.focus()
                  }}
                >
                  Kiểm tra danh sách
                </Button>
              </div>
            )}
            <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
              <Field id="verifier-name" label="Họ và tên" required error={error?.details?.name}>
                <Input {...a11yProps('verifier-name', error?.details?.name)} className="h-11" required autoComplete="off" value={form.name} onChange={(event) => update('name', event.target.value)} />
              </Field>
              <Field id="verifier-email" label="Email người kiểm duyệt" required error={error?.details?.email}>
                <Input {...a11yProps('verifier-email', error?.details?.email)} className="h-11" type="email" required autoComplete="off" value={form.email} onChange={(event) => update('email', event.target.value)} />
              </Field>
              <Field id="verifier-password" label="Mật khẩu" required hint="Ít nhất 8 ký tự. Lưu mật khẩu để cung cấp riêng cho người kiểm duyệt." error={error?.details?.password}>
                <div className="relative">
                  <Input {...a11yProps('verifier-password', error?.details?.password, true)} className="h-11 pr-11" type={shown ? 'text' : 'password'} required autoComplete="new-password" value={form.password} onChange={(event) => update('password', event.target.value)} />
                  <PasswordToggle shown={shown} onToggle={() => setShown(!shown)} />
                </div>
              </Field>
              <Field id="verifier-confirm" label="Xác nhận mật khẩu" required error={error?.details?.confirmPassword}>
                <Input {...a11yProps('verifier-confirm', error?.details?.confirmPassword)} className="h-11" type={shown ? 'text' : 'password'} required autoComplete="new-password" value={form.confirmPassword} onChange={(event) => update('confirmPassword', event.target.value)} />
              </Field>
              <Button type="submit" size="xl" className="w-full" disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo tài khoản kiểm duyệt'}</Button>
            </form>
          </div>
        </section>
      </div>
    </div>
  )
}
