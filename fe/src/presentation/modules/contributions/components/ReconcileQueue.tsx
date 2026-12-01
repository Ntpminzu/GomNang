'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, MessageSquareWarning, ShieldCheck, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { MONEY_STATUS_LABEL, type MoneyContribution } from '@gomnang/domain/money.ts'
import { actOnMoney, getFile, listProjectMoney, toApiError, uploadPublicImage, type ApiError, type DemoMode } from '@/libs/api/index.ts'
import { cn } from '@/libs/utils/cn.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ApiErrorState, EmptyState, ErrorAlert, LoadingState, TextDialog, toneClass } from '@/presentation/components/index.ts'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import { ReceiptPreview } from '@/presentation/modules/transparency/components/ReceiptPreview.tsx'
import type { PanelProps } from '@/presentation/types/project-panels.ts'
import { RedactCanvas } from './RedactCanvas.tsx'

/** TC-03/04 (SCRUM-48): chủ dự án đối chiếu từng khoản với sao kê rồi xác nhận, yêu cầu bổ sung hoặc từ chối. Cũ nhất ở trên. */
export function ReconcileQueue({ project, mode, onChanged }: Pick<PanelProps, 'project' | 'mode' | 'onChanged'>) {
  const [items, setItems] = useState<MoneyContribution[] | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const load = () =>
    listProjectMoney(project.id, mode).then(
      (list) => (setItems(list), setError(null)),
      (err) => setError(toApiError(err)),
    )
  useEffect(() => {
    void load()
  }, [project.id, mode]) // load đổi mỗi render, chỉ tải lại khi đổi dự án/chế độ
  // Xử lý xong một khoản: tải lại hàng chờ và dự án (thanh tiến độ tăng khi xác nhận).
  const done = async () => {
    await Promise.all([load(), onChanged()])
  }

  if (error) return <ApiErrorState error={error} onRetry={() => void load()} />
  if (!items) return <LoadingState label="Đang tải khoản chờ đối soát…" />
  if (items.length === 0)
    return (
      <EmptyState title="Chưa có khoản nào chờ đối soát" icon={<CheckCircle2 aria-hidden="true" />}>
        <p>Khi người góp khai báo khoản chuyển kèm ảnh, khoản sẽ hiện ở đây để bạn đối chiếu với sao kê.</p>
      </EmptyState>
    )

  return (
    <ul aria-label="Khoản tiền chờ đối soát" className="space-y-3">
      {items.map((m) => {
        const last = m.proofs.at(-1)
        return (
          <li key={m.id} className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {m.contributor.name}
                  {m.anonymous && <span className="font-normal text-muted-foreground"> · chọn hiển thị ẩn danh</span>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {m.needLabel} · gửi {formatTime(m.createdAt)} · lần nộp {m.proofs.length}
                  {last?.transactionCode && <> · mã GD <span className="font-mono">{last.transactionCode}</span></>}
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-semibold tabular-nums">{m.amountVnd.toLocaleString('vi-VN')} VND</p>
                <Badge className={toneClass[m.status === 'needs_info' ? 'sun' : 'warning']}>{MONEY_STATUS_LABEL[m.status]}</Badge>
              </div>
            </div>
            {/* C2: chỉ là thông tin đối soát, vẫn cho xác nhận nếu khoản hợp lệ. Người góp không thấy cảnh báo này. */}
            {m.duplicate && (m.duplicate.image || m.duplicate.transactionCode) && (
              <p className="flex items-start gap-2 rounded-lg bg-warning/10 p-2 text-sm text-warning">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {m.duplicate.image && m.duplicate.transactionCode ? 'Ảnh và mã giao dịch' : m.duplicate.image ? 'Ảnh giao dịch' : 'Mã giao dịch'} trùng với một khoản khác của dự án. Kiểm sao kê kỹ trước khi xác nhận.
              </p>
            )}
            {m.status === 'needs_info' && m.reason && <p className="text-sm text-muted-foreground">Đã yêu cầu bổ sung: {m.reason}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {last && <ReceiptPreview file={last.image} mode={mode} label="Xem ảnh gốc" />}
              {m.status === 'submitted' && (
                <>
                  <ConfirmDialog money={m} mode={mode} onDone={done} />
                  <TextDialog
                    id={`money-info-${m.id}`}
                    title="Yêu cầu bổ sung"
                    description={<p>Người góp sẽ thấy lý do và nộp lại ảnh (tối đa 3 lần). Tổng thu chưa đổi.</p>}
                    label="Cần bổ sung gì"
                    placeholder="Ví dụ: Ảnh chưa hiện thời điểm chuyển khoản."
                    minLength={5}
                    maxLength={500}
                    submitLabel="Gửi yêu cầu"
                    success="Đã yêu cầu người góp bổ sung."
                    onSubmit={(reason) => actOnMoney(m.id, { action: 'request_info', reason }, mode)}
                    onDone={done}
                  >
                    <Button variant="outline">
                      <MessageSquareWarning aria-hidden="true" />
                      Yêu cầu bổ sung
                    </Button>
                  </TextDialog>
                  <TextDialog
                    id={`money-reject-${m.id}`}
                    title="Từ chối khoản này?"
                    description={<p>Khoản không được tính vào tổng thu. Người góp thấy lý do.</p>}
                    label="Lý do từ chối"
                    placeholder="Ví dụ: Không tìm thấy giao dịch này trong sao kê."
                    minLength={5}
                    maxLength={500}
                    submitLabel="Từ chối"
                    variant="destructive"
                    success="Đã từ chối khoản tiền."
                    onSubmit={(reason) => actOnMoney(m.id, { action: 'reject', reason }, mode)}
                    onDone={done}
                  >
                    <Button variant="ghost" className="text-destructive hover:text-destructive">
                      <XCircle aria-hidden="true" />
                      Từ chối
                    </Button>
                  </TextDialog>
                </>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Xác nhận đúng một lần: nút khoá ngay khi bấm; ảnh chỉ công khai khi đã lưu bản che và tích "Đã che" (C3). */
function ConfirmDialog({ money: m, mode, onDone }: { money: MoneyContribution; mode: DemoMode; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState<Blob | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [redacted, setRedacted] = useState<Blob | null>(null)
  const [checked, setChecked] = useState(false)
  const { busy, error, run, clear } = useAction()
  const last = m.proofs.at(-1)

  useEffect(() => {
    if (!open || source || loadFailed || !last) return
    getFile(last.image.id, mode).then(setSource, () => setLoadFailed(true))
  }, [open, source, loadFailed, last, mode])

  const confirm = () =>
    run(
      async () => {
        const publicImage = redacted && checked ? await uploadPublicImage(m.id, redacted, `da-che-${m.id}.jpg`, mode) : null
        await actOnMoney(m.id, { action: 'confirm', ...(publicImage ? { publicImageFileId: publicImage.id, redactionConfirmed: true } : {}) }, mode)
      },
      async () => {
        toast.success(`Đã xác nhận ${m.amountVnd.toLocaleString('vi-VN')} VND.`)
        setOpen(false)
        await onDone()
      },
    )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) clear()
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <ShieldCheck aria-hidden="true" />
          Xác nhận
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-dvh overflow-y-auto max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Xác nhận đã nhận {m.amountVnd.toLocaleString('vi-VN')} VND</DialogTitle>
          <DialogDescription>
            Chỉ xác nhận khi sao kê có giao dịch khớp. Muốn công khai ảnh, tô đen thông tin nhạy cảm rồi tích ô bên dưới; không thì lịch sử ghi “Ảnh đang được chuẩn bị”.
          </DialogDescription>
        </DialogHeader>
        <ErrorAlert error={error} />
        {source ? (
          <RedactCanvas source={source} onChange={setRedacted} />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {loadFailed ? 'Không tải được ảnh gốc. Vẫn xác nhận được; lịch sử sẽ ghi “Ảnh đang được chuẩn bị”.' : 'Đang tải ảnh gốc…'}
          </p>
        )}
        <label className={cn('flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-sm', !redacted && 'opacity-60')}>
          <input type="checkbox" className="size-4 accent-(--primary)" disabled={!redacted} checked={checked && !!redacted} onChange={(e) => setChecked(e.target.checked)} />
          Đã che thông tin nhạy cảm — cho phép công khai bản đã che
        </label>
        <DialogFooter>
          <Button size="lg" disabled={busy} onClick={confirm}>
            <ShieldCheck aria-hidden="true" />
            {busy ? 'Đang xác nhận…' : 'Xác nhận đã nhận'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
