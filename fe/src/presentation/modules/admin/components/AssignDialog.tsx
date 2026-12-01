'use client'

import { useEffect, useState } from 'react'
import { UserCog } from 'lucide-react'
import { toast } from 'sonner'
import type { AssignInput } from '@gomnang/domain/claim.ts'
import type { VerifierAccount } from '@gomnang/domain/types.ts'
import { request } from '@/libs/api/client.ts'
import { ErrorAlert, Field, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'

const REASON = { min: 10, max: 1000 } as const

/**
 * Admin giao lại hồ sơ chờ xác minh cho verifier khác (SCRUM-80), bắt buộc lý do; BE ghi nhật ký quản trị.
 * shortcut: danh sách admin chưa có số lần nộp nên gửi expectedSubmissionNo = null; khi BE 38 thêm trường này vào AdminProjectItem thì truyền vào.
 */
export function AssignDialog({ projectId, projectName, onDone }: { projectId: string; projectName: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [verifiers, setVerifiers] = useState<VerifierAccount[] | null>(null)
  const [form, setForm] = useState<Omit<AssignInput, 'expectedSubmissionNo'>>({ verifierId: '', reason: '' })
  const [local, setLocal] = useState<Partial<Record<'verifierId' | 'reason', string>>>({})
  const { busy, error, run, clear } = useAction()
  const errors = { ...local, ...(error?.details ?? {}) }

  useEffect(() => {
    if (!open || verifiers) return
    request<VerifierAccount[]>('/api/admin/verifiers').then(setVerifiers, () => setVerifiers([]))
  }, [open, verifiers])

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const found: typeof local = {}
    if (!form.verifierId) found.verifierId = 'Chọn người xác minh nhận hồ sơ.'
    const length = form.reason.trim().length
    if (length < REASON.min || length > REASON.max) found.reason = `Lý do cần ${REASON.min}–${REASON.max} ký tự.`
    clear()
    setLocal(found)
    if (Object.keys(found).length > 0) return
    run(
      () => request(`/api/admin/projects/${encodeURIComponent(projectId)}/assign`, { method: 'POST', body: { ...form, reason: form.reason.trim(), expectedSubmissionNo: null } satisfies AssignInput }),
      async () => {
        toast.success('Đã giao lại hồ sơ.')
        await onDone()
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
      <DialogTrigger asChild>
        <Button variant="outline">
          <UserCog aria-hidden="true" />
          Giao lại
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Giao lại “{projectName}”</DialogTitle>
            <DialogDescription>Người đang giữ hồ sơ (nếu có) mất quyền xử lý ngay. Thao tác được ghi vào lịch sử quản trị.</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={error?.details ? null : error} />
          <Field id="assign-verifier" label="Giao cho" required error={errors.verifierId}>
            <NativeSelect
              {...a11yProps('assign-verifier', errors.verifierId)}
              className="h-10 w-full"
              disabled={!verifiers}
              value={form.verifierId}
              onChange={(e) => setForm((f) => ({ ...f, verifierId: e.target.value }))}
            >
              <NativeSelectOption value="">{verifiers ? '— chọn người xác minh —' : 'Đang tải…'}</NativeSelectOption>
              {verifiers?.map((v) => (
                <NativeSelectOption key={v.id} value={v.id}>
                  {v.name} · {v.email}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field id="assign-reason" label="Lý do" required error={errors.reason} hint={`${REASON.min}–${REASON.max} ký tự`}>
            <Textarea
              {...a11yProps('assign-reason', errors.reason, true)}
              rows={3}
              maxLength={REASON.max}
              placeholder="Ví dụ: Người xác minh trước bận đột xuất, hồ sơ đã chờ hơn 2 ngày."
              className="min-h-20 text-base"
              value={form.reason}
              onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
            />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Quay lại
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang giao…' : 'Giao lại'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
