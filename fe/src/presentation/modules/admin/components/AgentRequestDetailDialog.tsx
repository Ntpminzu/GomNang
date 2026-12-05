'use client'

import { useEffect, useState } from 'react'
import type { AdminAgentRequestDetail, InteractionDetail } from '@gomnang/domain/agent.ts'
import { request } from '@/libs/api/client.ts'
import { toApiError, type ApiError } from '@/libs/api/errors.ts'
import { ErrorAlert, LoadingState } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { dateTime } from './usage-format.ts'

const path = '/api/admin/ai-usage/agent/requests'
export const agentRoles = { guest: 'Khách', user: 'User', verifier: 'Verifier', admin: 'Admin' }
export const agentOutcomes = { awaiting_input: 'Chờ bổ sung', awaiting_confirmation: 'Chờ xác nhận', expired: 'Hết hạn', partial: 'Một phần', refused: 'Từ chối', running: 'Đang xử lý', completed: 'Đã hoàn tất', failed: 'Lỗi', cancelled: 'Đã dừng' }
const stepLabels = { ok: 'Hoàn tất', denied: 'Từ chối', error: 'Lỗi' }

export function AgentRequestDetailDialog({ id, grouped = false }: { id: string; grouped?: boolean }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="link" size="sm" className="px-0" aria-label="Chi tiết lượt Agent">Agent</Button>
    </DialogTrigger>
    {open && (grouped ? <GroupedDetail id={id} /> : <AgentRequestDetail id={id} />)}
  </Dialog>
}

function AgentRequestDetail({ id }: { id: string }) {
  const [detail, setDetail] = useState<AdminAgentRequestDetail>()
  const [error, setError] = useState<ApiError | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    request<AdminAgentRequestDetail>(`${path}/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setDetail(result) })
      .catch(cause => { if (!controller.signal.aborted) setError(toApiError(cause)) })
    return () => controller.abort()
  }, [id])

  return <DialogContent className="max-h-[85dvh] overflow-auto sm:max-w-2xl">
    <DialogHeader>
      <DialogTitle>Chi tiết lượt Agent</DialogTitle>
      <DialogDescription>{detail ? `${agentRoles[detail.role]} · ${agentOutcomes[detail.outcome]} · ${dateTime(detail.startedAt)}` : 'Thông tin lượt Agent đã chọn.'}</DialogDescription>
    </DialogHeader>
    <ErrorAlert error={error} />
    {!error && !detail && <LoadingState label="Đang tải chi tiết…" />}
    {detail && <div className="space-y-4 text-sm">
      {detail.contentState === 'available' ? <>
        <section><h3 className="font-semibold">Tin nhắn người dùng</h3><p className="whitespace-pre-wrap break-words rounded bg-muted p-3">{detail.userMessage}</p></section>
        <section><h3 className="font-semibold">Lời đáp đã phát hành</h3>
          {detail.assistantMessage === null ? <p className="text-muted-foreground">Chưa phát hành lời đáp.</p>
            : <p className="whitespace-pre-wrap break-words rounded bg-muted p-3">{detail.assistantMessage}</p>}</section>
      </> : <p className="text-muted-foreground">Nội dung lượt này không khả dụng.</p>}
      <section>
        <h3 className="font-semibold">Các bước công cụ</h3>
        {detail.steps.length ? <ol className="list-decimal space-y-1 pl-6">
          {detail.steps.map((step, index) => <li key={index}>
            {step.tool} · {stepLabels[step.status]} · {Math.round(step.durationMs)} ms
            {step.errorCode && <span className="text-muted-foreground"> · {step.errorCode}</span>}
          </li>)}
        </ol> : <p className="text-muted-foreground">Không có bước công cụ.</p>}
      </section>
    </div>}
  </DialogContent>
}

function GroupedDetail({ id }: { id: string }) {
  const [data, setData] = useState<InteractionDetail>()
  const [error, setError] = useState<ApiError | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    request<InteractionDetail>('/api/admin/ai-usage/agent/interactions/' + id, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setData(value) })
      .catch(reason => { if (!controller.signal.aborted) setError(toApiError(reason)) })
    return () => controller.abort()
  }, [id])
  return <DialogContent className="max-h-[85dvh] overflow-auto"><DialogHeader><DialogTitle>Chi tiết lượt Agent</DialogTitle>
    <DialogDescription>{data ? agentOutcomes[data.status] : 'Yêu cầu của User'}</DialogDescription></DialogHeader>
    <ErrorAlert error={error} />{!error && !data && <LoadingState label="Đang tải…" />}
    {data?.contentState === 'unavailable' && <p>Nội dung đã hết hạn.</p>}
    {data?.events.map(event => <section key={event.id}><strong>{event.role === 'user' ? 'Tin nhắn người dùng' : event.role === 'assistant' ? 'Lời đáp đã phát hành' : 'Thao tác'}</strong>
      <small className="ml-2 text-muted-foreground">{dateTime(event.occurredAt)}</small><p className="whitespace-pre-wrap break-words">{event.text}</p></section>)}
    {data?.requests.map(run => <section key={run.requestId}><small>{dateTime(run.startedAt)} · {run.requestId}</small>
      {run.steps.map((step, index) => <p key={index}>{step.tool} · {stepLabels[step.status]} · {step.durationMs} ms {step.errorCode}</p>)}</section>)}
  </DialogContent>
}
