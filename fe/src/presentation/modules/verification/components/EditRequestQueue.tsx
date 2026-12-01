'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, FilePen, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { editRequestChanges, type EditRequestQueueItem } from '@gomnang/domain/edit-request.ts'
import { findBank } from '@gomnang/domain/banks.ts'
import type { PayoutInput } from '@gomnang/domain/types.ts'
import { listEditRequests, reviewEditRequest, withDemoMode, type DemoMode } from '@/libs/api/index.ts'
import { cn } from '@/libs/utils/cn.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ErrorAlert, Field, SectionHeading, a11yProps, linkClass } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'

/** Hàng chờ đề nghị sửa dự án công khai (SCRUM-33). API chưa có (BE 32) thì không hiện gì. */
export function EditRequestQueue({ mode }: { mode: DemoMode }) {
  const [items, setItems] = useState<EditRequestQueueItem[] | null>(null)
  const load = () => listEditRequests(mode).then(setItems, () => setItems(null))
  useEffect(() => {
    void load()
  }, [mode])
  if (!items || items.length === 0) return null

  return (
    <section aria-labelledby="edit-requests-title" className="mt-10 space-y-3">
      <SectionHeading id="edit-requests-title">Đề nghị sửa chờ duyệt ({items.length})</SectionHeading>
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((r) => (
          <li key={r.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
            <Link href={withDemoMode(`/projects/${r.projectId}`, mode)} className={cn(linkClass, 'font-semibold')}>
              {r.projectName}
            </Link>
            <p className="text-xs text-muted-foreground">
              {r.coordinator.name} gửi lúc {formatTime(r.submittedAt)}
            </p>
            <CompareDialog request={r} mode={mode} onDone={load} />
          </li>
        ))}
      </ul>
    </section>
  )
}

const payoutText = (p: PayoutInput | null) => (p ? `${findBank(p.bankCode)?.name ?? p.bankCode} · ${p.accountName} · ${p.accountNumber}` : '—')

function CompareDialog({ request: r, mode, onDone }: { request: EditRequestQueueItem; mode: DemoMode; onDone: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const { busy, error, run, clear } = useAction()
  const changes = editRequestChanges(r.proposed, r.current)
  const rows: { label: string; before: string; after: string; changed: boolean }[] = [
    { label: 'Mục tiêu', before: r.current.goal, after: r.proposed.goal, changed: changes.goal },
    ...r.current.needs.map((n) => {
      const after = r.proposed.needTargets.find((t) => t.needItemId === n.needItemId)?.targetQty ?? n.targetQty
      return {
        label: `${n.label} (${n.unit})`,
        before: n.targetQty.toLocaleString('vi-VN'),
        after: `${after.toLocaleString('vi-VN')} · đã xác nhận ${n.confirmedQty.toLocaleString('vi-VN')}`,
        changed: changes.needs.has(n.needItemId),
      }
    }),
    ...(r.current.payout || r.proposed.payout ? [{ label: 'Tài khoản nhận tiền', before: payoutText(r.current.payout), after: payoutText(r.proposed.payout), changed: changes.payout }] : []),
  ]

  const decide = (decision: 'approve' | 'reject') =>
    run(
      () => reviewEditRequest(r.id, { decision, ...(reason.trim() ? { reason: reason.trim() } : {}) }, mode),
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
        if (!next) clear()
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
          <DialogDescription>Trường được đổi tô màu. Duyệt thì bản đề nghị thay bản đang công khai ngay.</DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto rounded-xl border">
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
                <tr key={row.label} className={cn(row.changed && 'bg-warning/8')}>
                  <th scope="row" className="p-3 text-left align-top font-medium">
                    {row.label}
                    {row.changed && <span className="ml-1 text-xs font-normal text-warning">· đổi</span>}
                  </th>
                  <td className="p-3 align-top break-words whitespace-pre-line text-muted-foreground">{row.before}</td>
                  <td className={cn('p-3 align-top break-words whitespace-pre-line', row.changed && 'font-medium')}>{row.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ErrorAlert error={error} />
        <Field id={`edit-review-${r.id}`} label="Lý do trả lại" hint="Bắt buộc khi trả lại. Chủ dự án sẽ đọc được.">
          <Textarea {...a11yProps(`edit-review-${r.id}`, undefined, true)} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" disabled={busy || !reason.trim()} onClick={() => decide('reject')}>
            <Undo2 aria-hidden="true" />
            Trả lại
          </Button>
          <Button disabled={busy} onClick={() => decide('approve')}>
            <Check aria-hidden="true" />
            Duyệt thay đổi
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
