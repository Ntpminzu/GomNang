'use client'

import { useState } from 'react'
import { Ban } from 'lucide-react'
import { toast } from 'sonner'
import { DISPOSITION_PLAN, needsDispositionPlanFromTotals, validateDispositionPlan } from '@gomnang/domain/cancellation.ts'
import { MIN_CANCEL_REASON_LENGTH } from '@gomnang/domain/rules.ts'
import { cancelProject } from '@/libs/api/index.ts'
import { ErrorAlert, Field, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import type { PanelProps } from '@/presentation/types/project-panels.ts'

/**
 * Huỷ dự án (DA-12): lý do + phương án xử lý tiền/hiện vật. Phương án bắt buộc khi đã có khoản Đã xác nhận (C5)
 * và công khai ngay dưới lý do huỷ. Lỗi giữ nguyên nội dung đã gõ.
 */
export function CancelDialog({ project, mode, onChanged, children }: Pick<PanelProps, 'project' | 'mode' | 'onChanged'> & { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [plan, setPlan] = useState('')
  const [local, setLocal] = useState<Record<string, string>>({})
  const { busy, error, run, clear } = useAction()
  const planRequired = needsDispositionPlanFromTotals(project.needs)
  const pending = project.contributions.filter((c) => c.status === 'committed').length
  // Máy chủ trả lỗi theo ô (400/422 + details): hiện dưới ô, giống lỗi bắt ở trình duyệt.
  const errors: Record<string, string> = { ...local, ...(error?.details ?? {}), ...(error?.code === 'REASON_REQUIRED' ? { reason: error.message } : {}) }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const found: Record<string, string> = {}
    if (busy) return
    if (reason.trim().length < MIN_CANCEL_REASON_LENGTH) found.reason = `Ghi lý do ít nhất ${MIN_CANCEL_REASON_LENGTH} ký tự.`
    const planError = validateDispositionPlan(plan, planRequired)
    if (planError) found.dispositionPlan = planError
    clear()
    setLocal(found)
    if (Object.keys(found).length > 0) return document.getElementById(`cancel-${Object.keys(found)[0]}`)?.focus()
    run(
      () => cancelProject(project.id, { reason: reason.trim(), ...(plan.trim() ? { dispositionPlan: plan.trim() } : {}) }, mode),
      async () => {
        toast.success('Đã huỷ dự án và công bố lý do.')
        await onChanged()
        setOpen(false)
      },
    )
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          clear()
          setLocal({})
        }
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Huỷ dự án này?</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2">
                <p>Người có quyền xem dự án sẽ thấy lý do huỷ và phương án xử lý đã nhập. Không hoàn tác được.</p>
                {pending > 0 && <p><strong className="text-foreground">{pending} cam kết chưa bàn giao</strong> sẽ tự huỷ.</p>}
              </div>
            </DialogDescription>
          </DialogHeader>
          <ErrorAlert error={errors.reason || errors.dispositionPlan ? null : error} />
          <Field id="cancel-reason" label="Lý do huỷ" required error={errors.reason} hint={`Tối thiểu ${MIN_CANCEL_REASON_LENGTH} ký tự`}>
            <Textarea
              {...a11yProps('cancel-reason', errors.reason, true)}
              rows={3}
              maxLength={1000}
              placeholder="Ví dụ: Mái ấm đã được một đơn vị khác tài trợ đủ trước ngày phát quà."
              className="min-h-20 text-base"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Field
            id="cancel-dispositionPlan"
            label="Phương án xử lý tiền và hiện vật đã nhận"
            required={planRequired}
            error={errors.dispositionPlan}
            hint={`${planRequired ? 'Bắt buộc vì dự án đã nhận đóng góp được xác nhận' : 'Không bắt buộc'} · ${DISPOSITION_PLAN.min}–${DISPOSITION_PLAN.max} ký tự. Không ghi số tài khoản hay thông tin cá nhân.`}
          >
            <Textarea
              {...a11yProps('cancel-dispositionPlan', errors.dispositionPlan, true)}
              aria-required={planRequired}
              rows={3}
              maxLength={DISPOSITION_PLAN.max}
              placeholder="Ví dụ: Hoàn lại toàn bộ tiền cho từng người góp trong 7 ngày; gạo đã nhận chuyển cho bếp ăn phường."
              className="min-h-20 text-base"
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
            />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Quay lại
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" size="lg" disabled={busy}>
              <Ban aria-hidden="true" />
              {busy ? 'Đang huỷ…' : 'Huỷ dự án'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
