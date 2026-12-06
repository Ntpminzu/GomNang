'use client'
import { useEffect, useState } from 'react'
import { AGENT_TOOLS } from '@gomnang/domain/agent.ts'
import type { AdminAgentToolCall, AiUsage } from '@gomnang/domain/ai-usage.ts'
import { request } from '@/libs/api/client.ts'
import { toApiError, type ApiError } from '@/libs/api/errors.ts'
import { EmptyState, ErrorAlert, Field, LoadingState, type Tone } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { AgentRequestDetailDialog, agentRoles } from './AgentRequestDetailDialog.tsx'
import { StatusBadge, TableFrame } from './UsageParts.tsx'
import { dateTime } from './usage-format.ts'

const RESULT: Record<AdminAgentToolCall['status'], { label: string; tone: Tone }> = {
  ok: { label: 'Thành công', tone: 'success' },
  denied: { label: 'Bị chặn', tone: 'warning' },
  error: { label: 'Lỗi', tone: 'danger' },
}
type Page = { items: AdminAgentToolCall[]; nextCursor: string | null }

/** SCRUM-77: nhật ký từng lần gọi tool của Agent trong khoảng đo, lọc theo tool, kết quả và vai trò; không có đối số hay kết quả thô. */
export function AgentToolCallsView({ period }: { period: AiUsage['period'] }) {
  const [filters, setFilters] = useState({ tool: '', status: '', role: '' })
  const [items, setItems] = useState<AdminAgentToolCall[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [more, setMore] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<ApiError | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const query = new URLSearchParams({ limit: '50', from: period.from, to: period.to })
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
    if (cursor) query.set('cursor', cursor)
    setLoading(true); setError(null)
    void request<Page>('/api/admin/ai-usage/agent/tool-calls?' + query, { signal: controller.signal })
      .then((page) => { if (controller.signal.aborted) return; setItems((old) => (cursor ? [...old, ...page.items] : page.items)); setMore(page.nextCursor) })
      .catch((cause) => { if (!controller.signal.aborted) setError(toApiError(cause)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [period, filters, cursor])

  const change = (patch: Partial<typeof filters>) => { setCursor(null); setFilters((old) => ({ ...old, ...patch })) }
  const select = (id: string, label: string, value: string, key: keyof typeof filters, options: [string, string][]) => (
    <Field id={id} label={label} className="w-full sm:w-48">
      <NativeSelect id={id} className="h-10 w-full" value={value} onChange={(e) => change({ [key]: e.target.value })}>
        <NativeSelectOption value="">Tất cả</NativeSelectOption>
        {options.map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}
      </NativeSelect>
    </Field>
  )

  return <div className="space-y-3">
    <div role="search" className="flex flex-wrap gap-3">
      {select('tool-filter-tool', 'Tool', filters.tool, 'tool', AGENT_TOOLS.map((t) => [t, t]))}
      {select('tool-filter-status', 'Kết quả', filters.status, 'status', Object.entries(RESULT).map(([k, v]) => [k, v.label]))}
      {select('tool-filter-role', 'Vai trò', filters.role, 'role', Object.entries(agentRoles))}
    </div>
    {error && <div className="space-y-2"><ErrorAlert error={error} /><Button variant="outline" size="sm" onClick={() => setFilters((old) => ({ ...old }))}>Thử lại</Button></div>}
    {loading && items.length === 0 && <LoadingState label="Đang tải nhật ký tool…" />}
    {!loading && !error && items.length === 0 && <EmptyState title="Không có lần gọi tool nào khớp điều kiện" />}
    {items.length > 0 && (
      <TableFrame id="usage-tools" title="Nhật ký gọi tool" note="Mới nhất trước. Bấm mã lượt để xem câu hỏi, lời đáp và các bước theo thứ tự.">
        <Table aria-busy={loading}>
          <TableHeader>
            <TableRow>
              <TableHead>Thời điểm</TableHead>
              <TableHead>Lượt Agent</TableHead>
              <TableHead>Tool</TableHead>
              <TableHead>Vai trò</TableHead>
              <TableHead>Kết quả</TableHead>
              <TableHead>Mã lỗi</TableHead>
              <TableHead className="text-right">Độ trễ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((c) => (
              <TableRow key={`${c.requestId}-${c.step}`}>
                <TableCell className="whitespace-nowrap"><time dateTime={c.startedAt}>{dateTime(c.startedAt)}</time></TableCell>
                <TableCell><AgentRequestDetailDialog id={c.requestId} /></TableCell>
                <TableCell><code className="text-xs">{c.tool}</code> <span className="text-xs text-muted-foreground">· bước {c.step}</span></TableCell>
                <TableCell className="whitespace-nowrap">{agentRoles[c.role]}</TableCell>
                <TableCell><StatusBadge {...RESULT[c.status]} /></TableCell>
                <TableCell><code className="text-xs">{c.errorCode ?? '—'}</code></TableCell>
                <TableCell className="text-right tabular-nums whitespace-nowrap">{Math.round(c.durationMs)} ms</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableFrame>
    )}
    {more && !loading && <Button type="button" size="sm" variant="outline" onClick={() => setCursor(more)}>Tải thêm</Button>}
  </div>
}
