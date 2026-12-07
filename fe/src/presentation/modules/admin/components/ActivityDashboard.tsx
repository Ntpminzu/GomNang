'use client'
import { Activity, CircleAlert, CircleCheck, Clock3 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AdminAiActivityPage, AiActivityRow, AiGuardPhase, AdminChatRequestDetail } from '@gomnang/domain/ai-usage.ts'
import type { AdminAgentRequestDetail, InteractionDetail } from '@gomnang/domain/agent.ts'
import { request } from '@/libs/api/client.ts'
import { toApiError, type ApiError } from '@/libs/api/errors.ts'
import { ErrorAlert, LoadingState } from '@/presentation/components/index.ts'
import { StatusBadge } from './UsageParts.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/presentation/components/ui/table.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { agentOutcomes, agentRoles } from './AgentRequestDetailDialog.tsx'
import { dateTime, number } from './usage-format.ts'

export type ActivityFilters = { kind: string; role: string; status: string }
const labels = { ...agentOutcomes, answered: 'Đã trả lời', committed: 'Đã ghi nghiệp vụ', failed: 'Lỗi kỹ thuật' }
const kinds = { agent_interaction: 'Agent', agent_request: 'Agent', rag: 'RAG', assessment: 'Đánh giá hồ sơ' }
const noMeasure = 'Chưa có số đo'
const ms = (value: number | null | undefined) => value == null ? noMeasure : value < 1000 ? number(Math.round(value)) + ' ms' : number(Math.round(value / 10) / 100) + ' s'
function stage(value: AiGuardPhase) {
  if (value.state === 'not_run') return 'Chưa chạy'
  if (value.state === 'not_applicable') return 'Không áp dụng'
  return [value.state === 'failed' ? value.errorCode ?? 'Lỗi' : value.label, ms(value.durationMs)].filter(Boolean).join(' · ')
}
function useExpiryClock(expirations: (string | null | undefined)[]) {
  const [now, setNow] = useState(() => Date.now())
  const next = Math.min(...expirations.map(value => value ? Date.parse(value) : Infinity).filter(at => at > now))
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(10, Math.min(next - Date.now() + 1, 2_147_483_647)))
    const sync = () => setNow(Date.now())
    document.addEventListener('visibilitychange', sync)
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', sync) }
  }, [next, now])
  return (expiresAt: string | null | undefined) => !!expiresAt && Date.parse(expiresAt) <= Math.max(now, Date.now())
}
const statusLabel = (status: string) => labels[status as keyof typeof labels] ?? status
const rowStatus = (row: AiActivityRow) => row.kind === 'agent_interaction' && row.status === 'completed' ? 'Kết quả cũ chưa phân loại' : statusLabel(row.status)
const errorDescriptions: Record<string, string> = {
  AGENT_GUARD_UNAVAILABLE: 'Bộ kiểm tra đầu vào không khả dụng',
  AGENT_INTERNAL_ERROR: 'Backend gặp lỗi khi xử lý Agent',
  AGENT_TIMEOUT: 'Agent xử lý quá thời gian chờ',
  AI_INVALID_OUTPUT: 'Kết quả đánh giá hồ sơ sai định dạng',
  AI_MODEL_UNAVAILABLE: 'Không kết nối được model đánh giá',
  CHAT_CITATION_INVALID: 'Trích dẫn của câu trả lời không hợp lệ',
  CHAT_DATABASE_TIMEOUT: 'Truy vấn dữ liệu quá thời gian chờ',
  CHAT_DATABASE_UNAVAILABLE: 'Không kết nối được cơ sở dữ liệu',
  CHAT_LOG_UNAVAILABLE: 'Không ghi được nhật ký lượt chat',
  CHAT_MODEL_UNAVAILABLE: 'Không kết nối được model trả lời',
  CHAT_OUTPUT_INVALID: 'Câu trả lời của model sai định dạng',
  CHAT_PROVIDER_JSON_INVALID: 'Phản hồi từ model sai định dạng',
  CHAT_TIMEOUT: 'Lượt chat quá thời gian chờ',
  GUARD_BUSY: 'Bộ kiểm tra đầu vào đang quá tải',
  GUARD_ERROR: 'Bộ kiểm tra đầu vào gặp lỗi',
  GUARD_OUTPUT_INVALID: 'Kết quả kiểm tra đầu vào sai định dạng',
  GUARD_TIMEOUT: 'Kiểm tra đầu vào quá thời gian chờ',
  GUARD_UNAVAILABLE: 'Bộ kiểm tra đầu vào không khả dụng',
}
function activityFailure(row: AiActivityRow) {
  if (row.status !== 'failed') return null
  const { classifier, judge, errorCode } = row.latestRequest
  const stageName = judge.state === 'failed' ? 'Judge' : classifier.state === 'failed' ? 'Classifier' : null
  const code = (stageName === 'Judge' ? judge.errorCode : stageName === 'Classifier' ? classifier.errorCode : null) ?? errorCode
  let description = code ? errorDescriptions[code] : undefined
  if (stageName) {
    description = code === 'GUARD_TIMEOUT' ? stageName + ' quá thời gian chờ'
      : code === 'GUARD_OUTPUT_INVALID' ? stageName + ' trả kết quả sai định dạng'
      : code === 'GUARD_UNAVAILABLE' || code === 'AGENT_GUARD_UNAVAILABLE' ? stageName + ' không khả dụng'
      : stageName + ' gặp lỗi'
  }
  return { code, description: description ?? (code ? 'Chưa có mô tả cho mã lỗi này' : 'Lượt này chưa ghi nguyên nhân lỗi') }
}
const titleOf = (row: AiActivityRow, expired: boolean) => expired || row.contentState === 'expired' ? 'Nội dung đã hết hạn'
  : row.title ?? (row.contentState === 'not_stored' ? 'Không có nội dung lưu' : 'Nội dung không còn khả dụng')

export function ActivityDashboard({ data, query }: { data: AdminAiActivityPage; query: string }) {
  const [items, setItems] = useState(data.items)
  const [cursor, setCursor] = useState(data.nextCursor)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const expired = useExpiryClock(items.map(row => row.expiresAt))
  const summary = data.summary
  const technical = data.technical
  const tiles = summary ? [
    ['Yêu cầu Agent mới', summary.newCount, 'Bắt đầu trong khoảng đo'],
    ['Đang chờ User', summary.waitingInput + summary.waitingConfirmation, summary.waitingInput + ' chờ bổ sung · ' + summary.waitingConfirmation + ' chờ xác nhận · Tại thời điểm tải'],
    ['Đã xử lý', summary.answered + summary.committed, summary.answered + ' đã trả lời · ' + summary.committed + ' đã ghi nghiệp vụ'],
    ['Lỗi kỹ thuật', summary.failed, 'Theo mốc kết quả trong khoảng đo'],
  ] as const : []
  useEffect(() => {
    if (!loading || !cursor) return
    const controller = new AbortController()
    const params = new URLSearchParams(query)
    params.set('cursor', cursor)
    request<AdminAiActivityPage>('/api/admin/ai-usage/activity?' + params, { signal: controller.signal })
      .then(page => {
        if (controller.signal.aborted) return
        setItems(previous => {
          const seen = new Set(previous.map(row => row.rowKey))
          return [...previous, ...page.items.filter(row => !seen.has(row.rowKey))]
        })
        setCursor(page.nextCursor); setLoading(false)
      })
      .catch(cause => { if (!controller.signal.aborted) { setError(toApiError(cause)); setLoading(false) } })
    return () => controller.abort()
  }, [loading, cursor, query])
  const icons = [Activity, Clock3, CircleCheck, CircleAlert]
  return <>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(([title, value, note], index) => {
        const Icon = icons[index]
        return <div key={title} className="rounded-xl border bg-card p-4 lg:p-5">
          <div className="flex items-center gap-2.5"><Icon aria-hidden="true" className="size-4 shrink-0 text-primary" /><h2 className="text-sm font-medium">{title}</h2></div>
          <p className="my-1 text-3xl font-semibold tabular-nums">{number(value)}</p>
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
      })}
    </div>
    <section aria-labelledby="activity-heading" className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <div className="space-y-1 px-4 py-4 lg:px-5">
        <h2 id="activity-heading" className="text-lg font-semibold">Hoạt động gần đây</h2>
        <p className="text-xs text-muted-foreground">Số đo lấy từ request gần nhất. Tool tổng hợp theo yêu cầu.</p>
      </div>
      <Table className="min-w-[1120px] table-fixed [&_td]:whitespace-normal [&_td]:px-3 [&_td]:py-3 [&_td]:align-top">
        <TableHeader className="border-t bg-muted/45"><TableRow>
          <TableHead className="w-[11%] px-3">Cập nhật</TableHead>
          <TableHead className="w-[28%] px-3">Yêu cầu</TableHead>
          <TableHead className="w-[10%] px-3">Loại · Vai trò</TableHead>
          <TableHead className="w-[12%] px-3">Trạng thái</TableHead>
          <TableHead className="w-[9%] px-3">Classifier</TableHead>
          <TableHead className="w-[9%] px-3">Judge</TableHead>
          <TableHead className="w-[12%] px-3">Tool đã gọi</TableHead>
          <TableHead className="w-[9%] whitespace-normal px-3">Tổng thời gian request</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {items.length === 0 && <TableRow><TableCell colSpan={8}>Không có hoạt động khớp bộ lọc.</TableCell></TableRow>}
          {items.map(row => {
            const failure = activityFailure(row)
            return <TableRow key={row.rowKey}>
            <TableCell className="tabular-nums text-muted-foreground">{dateTime(row.activityAt)}</TableCell>
            <TableCell><ActivityDetail row={row} title={titleOf(row, expired(row.expiresAt))} /><small className="block text-muted-foreground">{row.requestCount} request</small></TableCell>
            <TableCell>{kinds[row.kind]} · {row.role ? agentRoles[row.role] : 'Không ghi nhận vai trò'}</TableCell>
            <TableCell><StatusBadge label={rowStatus(row)} tone={row.status === 'failed' ? 'danger' : ['answered', 'committed', 'completed'].includes(row.status) ? 'success' : 'neutral'} />
              {failure && <div className="mt-1.5 space-y-1 text-xs">
                <p>{failure.description}</p>
                {failure.code && <code className="block break-all text-muted-foreground">{failure.code}</code>}
              </div>}
            </TableCell>
            <TableCell>{stage(row.latestRequest.classifier)}</TableCell><TableCell>{stage(row.latestRequest.judge)}</TableCell>
            <TableCell>{row.toolNames.length ? <><ul className="space-y-1">{row.toolNames.map(tool => <li key={tool} className="break-all font-mono text-xs">{tool}</li>)}</ul><small className="text-muted-foreground">{row.toolCount} lần gọi</small></> : row.toolCount === 0 ? 'Không gọi' : '—'}</TableCell>
            <TableCell className="tabular-nums">{ms(row.latestRequest.durationMs)}</TableCell>
          </TableRow>
          })}
        </TableBody>
      </Table>
      {(error || cursor) && <div className="border-t px-4 py-3">
        <ErrorAlert error={error} />
        {cursor && <Button variant="outline" disabled={loading} onClick={() => { setError(null); setLoading(true) }}>{loading ? 'Đang tải…' : error ? 'Thử lại' : 'Tải thêm'}</Button>}
      </div>}
    </section>
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-semibold">Chỉ số kỹ thuật</summary>
      {technical && <div className="mt-3 text-sm">
        <p>Độ trễ Agent · p50 {ms(technical.p50Ms)} · p95 {ms(technical.p95Ms)} · {technical.sampleCount} request có số đo</p>
        <p>Token mỗi request · {technical.averageTokens ?? noMeasure}{technical.measuredTokenRequests > 0 ? ' · ' + technical.measuredTokenRequests + ' request có số đo' : ''}</p>
      </div>}
    </details>
  </>
}

type AssessmentDetail = { model: string; projectName: string | null; outcome: string; createdAt: string; latencyMs: number; errorCode: string | null; inputTokens: number; outputTokens: number }
type Detail = InteractionDetail | AdminAgentRequestDetail | AdminChatRequestDetail | AssessmentDetail
function ActivityDetail({ row, title }: { row: AiActivityRow; title: string }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild><button className="max-w-full text-left leading-snug font-medium [overflow-wrap:anywhere] text-primary hover:underline focus-visible:underline">{title}</button></DialogTrigger>
    {open && <DetailBody row={row} />}
  </Dialog>
}
function DetailBody({ row }: { row: AiActivityRow }) {
  const [data, setData] = useState<Detail>()
  const [error, setError] = useState<ApiError | null>(null)
  const [retry, setRetry] = useState(0)
  const latest = row.latestRequest
  const path = { agent_interaction: 'agent/interactions', agent_request: 'agent/requests', rag: 'chat/requests', assessment: 'assessment/requests' }[row.kind]
  const id = row.interactionId ?? latest.id
  const expiry = data && ('expiresAt' in data ? data.expiresAt : 'content' in data ? data.content?.expiresAt : null)
  const events = data && 'events' in data ? data.events : []
  const expired = useExpiryClock([expiry || row.expiresAt, ...events.map(event => event.expiresAt)])
  useEffect(() => {
    const controller = new AbortController()
    request<Detail>('/api/admin/ai-usage/' + path + '/' + encodeURIComponent(id), { signal: controller.signal })
      .then(detail => { if (!controller.signal.aborted) setData(detail) })
      .catch(cause => { if (!controller.signal.aborted) setError(toApiError(cause)) })
    return () => controller.abort()
  }, [path, id, retry])
  const hidden = expired(expiry || row.expiresAt)
  return <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-2xl">
    <DialogHeader><DialogTitle>Chi tiết {kinds[row.kind]}</DialogTitle><DialogDescription>{id} · {rowStatus(row)}</DialogDescription></DialogHeader>
    <ErrorAlert error={error} />
    {error && <Button variant="outline" onClick={() => { setError(null); setRetry(value => value + 1) }}>Thử lại</Button>}
    {!data && !error && <LoadingState label="Đang tải chi tiết…" />}
    {data && 'events' in data && <>
      {(hidden || data.contentState === 'unavailable') && <p>Nội dung đã hết hạn.</p>}
      {!hidden && events.filter(event => !expired(event.expiresAt)).map(event => <article key={event.id} className="rounded border bg-muted/40 p-3 text-sm">
        <b>{event.role === 'user' ? 'Tin nhắn người dùng' : event.role === 'assistant' ? 'Lời đáp đã phát hành' : 'Thao tác'}</b> · {dateTime(event.occurredAt)}
        <p className="whitespace-pre-wrap break-words">{event.text}</p>
        {event.requestId && <small className="text-muted-foreground">Request {event.requestId}</small>}
      </article>)}
      {data.requests.map(run => <AgentMetrics key={run.requestId} run={run} />)}
    </>}
    {data && 'steps' in data && <>
      {!hidden && data.contentState === 'available' ? <><p className="whitespace-pre-wrap">{data.userMessage}</p><p className="whitespace-pre-wrap">{data.assistantMessage}</p></> : <p>{(hidden || row.contentState === 'expired') ? 'Nội dung đã hết hạn.' : 'Nội dung lượt không còn khả dụng.'}</p>}
      <AgentMetrics run={data} />
    </>}
    {data && 'stageTimingsMs' in data && <>
      {!hidden && data.content ? <><p className="whitespace-pre-wrap">{data.content.message}</p><p className="whitespace-pre-wrap">{data.content.reply}</p></> : <p>{hidden || row.contentState === 'expired' ? 'Nội dung đã hết hạn.' : 'Nội dung lượt không còn khả dụng.'}</p>}
      <p>Classifier · {data.guardMetadata?.classifier.label ?? '—'} · {ms(data.stageTimingsMs.classifier)}</p>
      <p>Judge · {data.guardMetadata?.judge.decision ?? '—'} · {ms(data.stageTimingsMs.judge)}</p>
      <p>Tổng thời gian request · {ms(data.latencyMs)} · {data.reasonCode}</p>
    </>}
    {data && 'projectName' in data && <div className="space-y-2">
      <p>{data.projectName ?? 'Đánh giá hồ sơ'} · {dateTime(data.createdAt)}</p>
      <p>Model {data.model} · {data.outcome} · {ms(data.latencyMs)} {data.errorCode}</p>
      <p>Token đầu vào {number(data.inputTokens)} · Token đầu ra {number(data.outputTokens)}</p>
    </div>}
  </DialogContent>
}
function AgentMetrics({ run }: { run: AdminAgentRequestDetail }) {
  return <section className="space-y-2 rounded border p-3 text-sm">
    <h3 className="font-semibold">Request · {dateTime(run.startedAt)}</h3>
    <p className="break-all text-xs text-muted-foreground">{run.requestId}</p>
    <p>Tổng thời gian · {ms(run.telemetry?.durationMs)} {run.telemetry?.errorCode}</p>
    {run.telemetry?.guardRuns?.map((sample, index) => <p key={index}>
      {sample.purpose === 'routing' ? 'Phân luồng' : 'Xử lý'} · Classifier {stage(sample.classifier)} · Judge {stage(sample.judge)}
    </p>)}
    {!run.telemetry?.guardRuns && <p>Classifier / Judge · {noMeasure}</p>}
    {run.telemetry?.guardRuns?.length === 0 && <p>Classifier / Judge · Chưa chạy</p>}
    {run.steps.length > 0 && <ul className="list-disc pl-5">{run.steps.map((step, index) => <li key={index}>{step.tool} · {step.status} · {ms(step.durationMs)} {step.errorCode}</li>)}</ul>}
  </section>
}
