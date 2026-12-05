import { useEffect, useState } from 'react'
import { CHAT_STAGES, type AdminChatRequestDetail } from '@gomnang/domain/ai-usage.ts'
import { request } from '@/libs/api/client.ts'
import { toApiError, type ApiError } from '@/libs/api/errors.ts'
import { ErrorAlert, LoadingState } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { chatStageLabel, dateTime, seconds } from './usage-format.ts'

export function ChatRequestDetailDialog({ requestId }: { requestId: number }) {
  const [open, setOpen] = useState(false)
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="link" size="sm" className="px-0" aria-label={`Chi tiết lượt #${requestId}`}>
        #{requestId}
      </Button>
    </DialogTrigger>
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>Lượt chat #{requestId}</DialogTitle>
        <DialogDescription>Thời gian xử lý và nội dung của lượt chat.</DialogDescription>
      </DialogHeader>
      {open && <RequestDetail key={requestId} requestId={requestId} />}
    </DialogContent>
  </Dialog>
}

function RequestDetail({ requestId }: { requestId: number }) {
  const url = '/api/admin/ai-usage/chat/requests/' + requestId
  const [detail, setDetail] = useState<AdminChatRequestDetail | null>(null)
  const [detailError, setDetailError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void request<AdminChatRequestDetail>(url, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setDetail(result) })
      .catch(error => { if (!controller.signal.aborted) setDetailError(toApiError(error)) })
    return () => { controller.abort() }
  }, [url, attempt])

  if (detailError) return <>
    <ErrorAlert error={detailError} />
    <Button type="button" variant="outline" onClick={() => { setDetailError(null); setAttempt(n => n + 1) }}>Thử lại</Button>
  </>
  if (!detail) return <LoadingState label="Đang tải lượt chat…" />
  const { content } = detail

  return <div className="space-y-4">
    <p className="text-muted-foreground">{dateTime(detail.startedAt)} · {detail.reasonCode} · HTTP {detail.httpStatus}</p>
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
      {CHAT_STAGES.map(stage => <div key={stage} className="contents">
        <dt>{chatStageLabel[stage]}</dt>
        <dd className="text-right tabular-nums">{seconds(detail.stageTimingsMs[stage])}</dd>
      </div>)}
      <dt className="font-medium">Tổng thời gian</dt>
      <dd className="text-right font-medium tabular-nums">{seconds(detail.latencyMs)}</dd>
    </dl>
    {content ? <div className="space-y-2 border-t pt-4">
      <h3 className="font-medium">Câu hỏi người dùng</h3>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{content.message}</p>
      <h3 className="font-medium">Lời đáp chatbot</h3>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{content.reply ?? 'Chưa có lời đáp'}</p>
    </div> : <p className="border-t pt-4 text-muted-foreground">Nội dung lượt chat không khả dụng.</p>}
  </div>
}
