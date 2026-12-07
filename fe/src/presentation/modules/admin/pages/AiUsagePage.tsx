'use client'
import { useEffect, useState } from 'react'
import type { AdminAiActivityPage } from '@gomnang/domain/ai-usage.ts'
import { request } from '@/libs/api/client.ts'
import { refreshSession } from '@/libs/api/http/auth.ts'
import { toApiError, type ApiError } from '@/libs/api/errors.ts'
import { useSession } from '@/presentation/providers/SessionProvider.tsx'
import { EmptyState, ErrorAlert, Field, LoadingState, PageHeader } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { ActivityDashboard, type ActivityFilters } from '../components/ActivityDashboard.tsx'
import { dateTime } from '../components/usage-format.ts'

export default function AiUsagePage() {
  const { user, ready } = useSession()
  if (!ready) return <LoadingState label="Đang kiểm tra phiên…" />
  if (user?.role !== 'admin') return <EmptyState title="Không có quyền xem trang này"><p>Chỉ quản trị viên được xem mức sử dụng AI.</p></EmptyState>
  return <UsageDashboard key={user.id} />
}

function UsageDashboard() {
  const [mode, setMode] = useState('7d')
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [query, setQuery] = useState('period=7d'), [attempt, setAttempt] = useState(0)
  const [data, setData] = useState<AdminAiActivityPage | null>(null)
  const [loading, setLoading] = useState(true), [error, setError] = useState<ApiError | null>(null)
  const [filters, setFilters] = useState<ActivityFilters>({ kind: '', role: '', status: '' })
  const params = new URLSearchParams(query)
  Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value) })
  const activityQuery = params.toString()
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setLoading(true); setError(null); setData(null)
    void request<AdminAiActivityPage>('/api/admin/ai-usage/activity?' + activityQuery, { signal: controller.signal }).then((result) => {
      if (active) setData(result)
    }).catch((err) => {
      if (!active) return
      const failure = toApiError(err); setError(failure)
      if (failure.status === 403) void refreshSession().catch(() => {})
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false; controller.abort() }
  }, [activityQuery, attempt])
  function submit(event: React.FormEvent) {
    event.preventDefault()
    setQuery(mode === 'custom' ? new URLSearchParams({ from, to }).toString() : 'period=' + mode)
    setAttempt((value) => value + 1)
  }
  return <div className="min-w-0 space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
    <PageHeader eyebrow="Quản trị" title="Theo dõi AI"
      description="Theo dõi yêu cầu Agent, hỏi đáp và đánh giá hồ sơ." />
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <Field id="usage-period" label="Khoảng đo" className="w-full sm:w-48"><NativeSelect id="usage-period" className="h-10 w-full" value={mode} onChange={(e) => setMode(e.target.value)}>
        <NativeSelectOption value="24h">24 giờ qua</NativeSelectOption><NativeSelectOption value="7d">7 ngày qua</NativeSelectOption>
        <NativeSelectOption value="30d">30 ngày qua</NativeSelectOption><NativeSelectOption value="custom">Tự chọn ngày</NativeSelectOption>
      </NativeSelect></Field>
      {mode === 'custom' && <>
        <Field id="usage-from" label="Từ ngày" className="w-full sm:w-44"><Input id="usage-from" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field id="usage-to" label="Đến ngày" className="w-full sm:w-44"><Input id="usage-to" type="date" required value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </>}
      <Button type="submit" size="lg">Áp dụng</Button>
      {mode === 'custom' && <p className="w-full text-xs text-muted-foreground">Tối đa 92 ngày theo giờ Việt Nam, gồm cả ngày đầu và cuối.</p>}
    </form>
    </div>
    <div className="flex flex-wrap gap-2 border-y py-3" aria-label="Bộ lọc hoạt động">
      {([
        ['kind', 'Loại hoạt động', { agent: 'Agent', rag: 'RAG', assessment: 'Đánh giá hồ sơ' }],
        ['role', 'Vai trò', { user: 'User', verifier: 'Verifier', guest: 'Khách', admin: 'Admin', unknown: 'Không ghi nhận vai trò' }],
        ['status', 'Trạng thái', { running: 'Đang xử lý', awaiting_input: 'Chờ bổ sung', awaiting_confirmation: 'Chờ xác nhận', answered: 'Đã trả lời', committed: 'Đã ghi nghiệp vụ', completed: 'Hoàn tất', partial: 'Một phần', refused: 'Từ chối', failed: 'Lỗi kỹ thuật', cancelled: 'Đã dừng', expired: 'Hết hạn' }],
      ] as const).map(([field, label, options]) => <NativeSelect key={field} aria-label={label} value={filters[field]} onChange={event => setFilters(value => ({ ...value, [field]: event.target.value }))}>
        <NativeSelectOption value="">Mọi {label.toLocaleLowerCase('vi')}</NativeSelectOption>
        {Object.entries(options).map(([key, name]) => <NativeSelectOption key={key} value={key}>{name}</NativeSelectOption>)}
      </NativeSelect>)}
    </div>
    {error && <div className="space-y-3"><ErrorAlert error={error} /><Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>Thử lại</Button></div>}
    {loading && <LoadingState label="Đang tải mức sử dụng AI…" />}
    {!loading && data && <>
      <p className="text-sm text-muted-foreground" role="status">Khoảng đã áp dụng: {dateTime(data.period.from)} đến trước {dateTime(data.period.to)} (giờ Việt Nam).</p>
      <ActivityDashboard key={activityQuery + attempt} data={data} query={activityQuery} />
    </>}
  </div>
}
