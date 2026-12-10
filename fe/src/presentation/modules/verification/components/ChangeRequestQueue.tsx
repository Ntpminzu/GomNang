'use client'

import { useEffect, useState } from 'react'
import { Check, FilePen, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ChangeRequestDetail, ChangeRequestQueueItem, ChangeSet } from '@gomnang/domain/change-request.ts'
import { findBank } from '@gomnang/domain/banks.ts'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { getChangeRequest, getProject, listPendingChangeRequests, reviewChangeRequest, toApiError, type DemoMode } from '@/libs/api/index.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ApiErrorState, DemoSwitch, EmptyState, ErrorAlert, Field, LoadingState, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import { useLoad } from '@/presentation/hooks/use-load.ts'
import { useSavedWork } from '../hooks/use-saved-work.ts'
import { SaveWorkButton } from './SaveWorkButton.tsx'

export function ChangeRequestQueue({ savedOnly = false }: { savedOnly?: boolean }) {
  const { mode, user, state, reload } = useLoad(listPendingChangeRequests)
  const work = useSavedWork(user?.id ?? '', mode, 'change')
  useEffect(() => {
    if (savedOnly && state.status === 'ok') {
      const available = new Set(state.data.items.map((item) => item.id))
      work.removeUnavailable(work.ids.filter((id) => !available.has(id)))
    }
  }, [savedOnly, state])

  const items = state.status === 'ok' ? state.data.items.filter((item) => !savedOnly || work.ids.includes(item.id)) : []
  return (
    <>
      {!savedOnly && <DemoSwitch mode={mode} basePath="/verify/change-requests" />}
      {state.status === 'loading' && <LoadingState label="Đang tải đề nghị sửa…" />}
      {state.status === 'error' && <ApiErrorState error={state.error} onRetry={reload} />}
      {state.status === 'ok' && (items.length ? (
        <ul className="divide-y rounded-xl border bg-card">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <div className="min-w-0 space-y-1">
                <p className="font-semibold wrap-anywhere">{r.projectName}</p>
                <p className="text-sm text-muted-foreground">Gửi lúc {formatTime(r.createdAt)}</p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <SaveWorkButton name={r.projectName} saved={work.ids.includes(r.id)} onChange={(saved) => work.setSaved(r.id, saved)} />
                <CompareDialog request={r} mode={mode} onDone={reload} triggerLabel={savedOnly ? 'Mở lại' : 'So sánh và duyệt'} />
              </div>
            </li>
          ))}
        </ul>
      ) : <EmptyState title={savedOnly ? 'Chưa có đề nghị sửa đã lưu' : 'Không có đề nghị sửa chờ duyệt'} icon={<FilePen aria-hidden="true" />} />)}
    </>
  )
}

const payoutText = (p: ChangeSet['payout'] | null) => (p ? `${findBank(p.bankCode)?.name ?? p.bankCode} · ${p.accountName} · ${p.accountNumber}` : '—')

/** Bản đang công khai và bản đề nghị đặt cạnh nhau; chỉ những nhóm được đề nghị (đều là trường đổi) nên tô nổi cả dòng. */
function CompareDialog({ request: r, mode, onDone, triggerLabel }: { request: ChangeRequestQueueItem; mode: DemoMode; onDone: () => Promise<void>; triggerLabel: string }) {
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
  const legacyAddress = detail?.before.address && !detail.before.address.address?.detail
  const rows = detail ? [
    ...(detail.proposed.goal !== undefined ? [{ id: 'goal', label: 'Mục tiêu', before: detail.before.goal ?? '—', after: detail.proposed.goal }] : []),
    ...(detail.proposed.address ? [{
      id: 'address', label: 'Địa điểm',
      before: <>{detail.before.address?.location ?? '—'}{legacyAddress && <span className="block text-xs">Địa chỉ chưa chuẩn hóa</span>}</>,
      after: <>{detail.proposed.address.location}{legacyAddress && <span className="block text-xs font-normal">Địa chỉ đã chuẩn hóa</span>}</>,
    }] : []),
    ...(detail.proposed.needItems ?? []).map((item) => {
      const n = need(item.id)
      return {
        id: item.id,
        label: n ? `${n.label} (${n.unit})` : 'Nhu cầu',
        before: (detail.before.needItems?.find((b) => b.id === item.id)?.targetQty ?? 0).toLocaleString('vi-VN'),
        after: `${item.targetQty.toLocaleString('vi-VN')}${n ? ` · đã xác nhận ${n.confirmedQty.toLocaleString('vi-VN')}` : ''}`,
      }
    }),
    ...(detail.proposed.payout ? [{ id: 'payout', label: 'Tài khoản nhận tiền', before: payoutText(detail.before.payout), after: payoutText(detail.proposed.payout) }] : []),
  ] : []
  const canDecide = detail?.status === 'pending'

  function closeDialog() {
    setOpen(false)
    clear()
    setProject(null)
    setDetail(null)
    setLoadError(null)
    setReason('')
  }

  const decide = (decision: 'approve' | 'reject') =>
    run(
      async () => {
        try {
          await reviewChangeRequest(r.projectId, r.id, { decision, ...(reason.trim() ? { reason: reason.trim() } : {}) }, mode)
        } catch (failure) {
          if (toApiError(failure).status === 409) setDetail(null)
          throw failure
        }
      },
      () => {
        toast.success(decision === 'approve' ? 'Đã duyệt, trang dự án đã cập nhật.' : 'Đã trả đề nghị cho chủ dự án.')
        closeDialog()
        return onDone()
      },
    )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true)
        else closeDialog()
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="min-h-10">
          <FilePen aria-hidden="true" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Đề nghị sửa “{r.projectName}”</DialogTitle>
          <DialogDescription>Chỉ những phần được đề nghị đổi. Duyệt thì bản đề nghị thay bản đang công khai ngay.</DialogDescription>
        </DialogHeader>
        {!detail && !loadError && !error && <p role="status">Đang tải đề nghị…</p>}
        {detail && <div className="overflow-x-auto rounded-xl border">
          <table className="w-full table-fixed text-sm [overflow-wrap:anywhere]">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="p-3 font-medium">Trường</th>
                <th scope="col" className="p-3 font-medium">Đang công khai</th>
                <th scope="col" className="p-3 font-medium">Đề nghị</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.id} className="bg-warning/8">
                  <th scope="row" className="p-3 text-left align-top font-medium">{row.label}</th>
                  <td className="p-3 align-top break-words whitespace-pre-line text-muted-foreground">{row.before}</td>
                  <td className="p-3 align-top font-medium break-words whitespace-pre-line">{row.after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        <ErrorAlert error={loadError ?? error} />
        {(loadError || error?.status === 409) && <Button variant="outline" onClick={() => { closeDialog(); void onDone() }}>Tải lại đề nghị</Button>}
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
