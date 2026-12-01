'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, FilePen, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ChangeRequestDetail, ChangeRequestQueueItem, ChangeSet } from '@gomnang/domain/change-request.ts'
import { findBank } from '@gomnang/domain/banks.ts'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { getChangeRequest, getProject, listPendingChangeRequests, reviewChangeRequest, toApiError, withDemoMode, type DemoMode } from '@/libs/api/index.ts'
import { cn } from '@/libs/utils/cn.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ErrorAlert, Field, SectionHeading, a11yProps, linkClass } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'

/** Hàng chờ đề nghị sửa dự án công khai (SCRUM-33). API chưa có (BE 32) thì không hiện gì. */
export function ChangeRequestQueue({ mode }: { mode: DemoMode }) {
  const [items, setItems] = useState<ChangeRequestQueueItem[] | null>(null)
  const load = () => listPendingChangeRequests(mode).then((r) => setItems(r.items), () => setItems(null))
  useEffect(() => {
    void load()
  }, [mode]) // load đổi mỗi render; chỉ tải lại khi đổi chế độ
  if (!items || items.length === 0) return null

  return (
    <section aria-labelledby="change-requests-title" className="mt-10 space-y-3">
      <SectionHeading id="change-requests-title">Đề nghị sửa chờ duyệt ({items.length})</SectionHeading>
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
            <Link href={withDemoMode(`/projects/${r.projectId}`, mode)} className={cn(linkClass, 'font-semibold')}>
              {r.projectName}
            </Link>
            <p className="text-xs text-muted-foreground">
              Gửi lúc {formatTime(r.createdAt)}
            </p>
            <CompareDialog request={r} mode={mode} onDone={load} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const payoutText = (p: ChangeSet['payout'] | null) => (p ? `${findBank(p.bankCode)?.name ?? p.bankCode} · ${p.accountName} · ${p.accountNumber}` : '—')

/** Bản đang công khai và bản đề nghị đặt cạnh nhau; chỉ những nhóm được đề nghị (đều là trường đổi) nên tô nổi cả dòng. */
function CompareDialog({ request: r, mode, onDone }: { request: ChangeRequestQueueItem; mode: DemoMode; onDone: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [project, setProject] = useState<ProjectDetail | null>(null)
  const [detail, setDetail] = useState<ChangeRequestDetail | null>(null)
  const [loadError, setLoadError] = useState<ReturnType<typeof toApiError> | null>(null)
  const { busy, error, run, clear } = useAction()
  useEffect(() => {
    if (!open) return
    let active = true
    Promise.all([getProject(r.projectId, mode), getChangeRequest(r.projectId, r.id, mode)])
      .then(([live, request]) => {
        if (active) { setProject(live); setDetail(request) }
      }, (failure) => { if (active) setLoadError(toApiError(failure)) })
    return () => { active = false }
  }, [open, r.id, r.projectId, mode])
  const need = (id: string) => project?.needs.find((n) => n.id === id)
  const rows = detail ? [
    ...(detail.proposed.goal !== undefined ? [{ label: 'Mục tiêu', before: detail.before.goal ?? '—', after: detail.proposed.goal }] : []),
    ...(detail.proposed.needItems ?? []).map((item) => {
      const n = need(item.id)
      return {
        label: n ? `${n.label} (${n.unit})` : 'Nhu cầu',
        before: (detail.before.needItems?.find((b) => b.id === item.id)?.targetQty ?? 0).toLocaleString('vi-VN'),
        after: `${item.targetQty.toLocaleString('vi-VN')}${n ? ` · đã xác nhận ${n.confirmedQty.toLocaleString('vi-VN')}` : ''}`,
      }
    }),
    ...(detail.proposed.payout ? [{ label: 'Tài khoản nhận tiền', before: payoutText(detail.before.payout), after: payoutText(detail.proposed.payout) }] : []),
  ] : []
  const canDecide = detail?.status === 'pending'

  const decide = (decision: 'approve' | 'reject') =>
    run(
      () => reviewChangeRequest(r.projectId, r.id, { decision, ...(reason.trim() ? { reason: reason.trim() } : {}) }, mode),
      async () => {
        toast.success(decision === 'approve' ? 'Đã duyệt, trang dự án đã cập nhật.' : 'Đã trả đề nghị cho chủ dự án.')
        setOpen(false)
        await onDone()
      },
    )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) { clear(); setDetail(null); setLoadError(null) }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="self-start">
          <FilePen aria-hidden="true" />
          So sánh và duyệt
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Đề nghị sửa “{r.projectName}”</DialogTitle>
          <DialogDescription>Chỉ những phần được đề nghị đổi. Duyệt thì bản đề nghị thay bản đang công khai ngay.</DialogDescription>
        </DialogHeader>
        {!detail && !loadError && <p role="status">Đang tải đề nghị…</p>}
        {detail && <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="p-3 font-medium">Trường</th>
                <th scope="col" className="p-3 font-medium">Đang công khai</th>
                <th scope="col" className="p-3 font-medium">Đề nghị</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.label} className="bg-warning/8">
                  <th scope="row" className="p-3 text-left align-top font-medium">{row.label}</th>
                  <td className="p-3 align-top break-words whitespace-pre-line text-muted-foreground">{row.before}</td>
                  <td className="p-3 align-top font-medium break-words whitespace-pre-line">{row.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        <ErrorAlert error={loadError ?? error} />
        <Field id={`change-review-${r.id}`} label="Lý do trả lại" hint="Bắt buộc khi trả lại. Chủ dự án sẽ đọc được.">
          <Textarea {...a11yProps(`change-review-${r.id}`, undefined, true)} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" disabled={busy || !canDecide || !reason.trim()} onClick={() => decide('reject')}>
            <Undo2 aria-hidden="true" />
            Trả lại
          </Button>
          <Button disabled={busy || !canDecide} onClick={() => decide('approve')}>
            <Check aria-hidden="true" />
            Duyệt thay đổi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
