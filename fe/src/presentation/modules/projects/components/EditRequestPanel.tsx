'use client'

import { useState } from 'react'
import { Clock, FilePen, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { EDIT_GOAL_MAX, editRequestChanges, validateEditRequest, type EditRequestInput, type EditRequestSnapshot } from '@gomnang/domain/edit-request.ts'
import type { FieldErrors } from '@gomnang/domain/validate-project.ts'
import { submitEditRequest } from '@/libs/api/index.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ErrorAlert, Field, Panel, a11yProps } from '@/presentation/components/index.ts'
import { Alert, AlertDescription, AlertTitle } from '@/presentation/components/ui/alert.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import type { PanelProps } from '@/presentation/types/project-panels.ts'
import { PayoutFields } from './ProjectForm.tsx'

/**
 * DA-13 (SCRUM-33): chủ dự án đề nghị sửa mục tiêu, mức kêu gọi, tài khoản nhận tiền của dự án đã công khai.
 * Một đề nghị chờ mỗi lúc; bản công khai chỉ đổi khi verifier duyệt. Ẩn khi API chưa hỗ trợ (editRequest undefined).
 */
export function EditRequestPanel({ project, user, mode, onChanged }: PanelProps) {
  if (project.editRequest === undefined || user?.id !== project.coordinator.id || project.moderation) return null
  if (project.status !== 'published' && project.status !== 'in_progress') return null
  const latest = project.editRequest
  const pending = latest?.status === 'pending'

  return (
    <Panel title="Đề nghị sửa dự án" titleId="edit-request-title">
      <p className="text-sm text-muted-foreground">
        Dự án đã công khai chỉ sửa được mục tiêu, mức kêu gọi từng nhu cầu và tài khoản nhận tiền. Người xác minh duyệt xong thì trang công khai mới đổi.
      </p>
      {pending && (
        <Alert className="mt-3 border-warning/40 bg-warning/5">
          <Clock aria-hidden="true" />
          <AlertTitle>Đang chờ duyệt</AlertTitle>
          <AlertDescription>Gửi lúc {formatTime(latest.submittedAt)}. Mỗi lúc chỉ có một đề nghị chờ.</AlertDescription>
        </Alert>
      )}
      {latest?.status === 'rejected' && (
        <Alert className="mt-3 border-warning/40 bg-warning/5">
          <Undo2 aria-hidden="true" />
          <AlertTitle>Đề nghị gần nhất bị trả lại</AlertTitle>
          <AlertDescription className="whitespace-pre-line">{latest.decision?.reason}</AlertDescription>
        </Alert>
      )}
      <div className="mt-4">
        {pending ? (
          <Button variant="outline" size="lg" disabled>
            <Clock aria-hidden="true" />
            Đang chờ duyệt
          </Button>
        ) : (
          <EditRequestDialog project={project} mode={mode} onChanged={onChanged} />
        )}
      </div>
    </Panel>
  )
}

function snapshotOf(project: PanelProps['project']): EditRequestSnapshot {
  return {
    goal: project.goal,
    needs: project.needs.map((n) => ({ needItemId: n.id, label: n.label, unit: n.unit, kind: n.kind, targetQty: n.targetQty, confirmedQty: n.confirmedQty })),
    payout: project.payout,
  }
}

function EditRequestDialog({ project, mode, onChanged }: Pick<PanelProps, 'project' | 'mode' | 'onChanged'>) {
  const current = snapshotOf(project)
  const hasMoney = current.needs.some((n) => n.kind === 'money')
  const initial = (): EditRequestInput => ({
    goal: current.goal,
    needTargets: current.needs.map((n) => ({ needItemId: n.needItemId, targetQty: n.targetQty })),
    payout: hasMoney ? (current.payout ?? { bankCode: '', accountName: '', accountNumber: '' }) : null,
  })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState<EditRequestInput>(initial)
  const [local, setLocal] = useState<FieldErrors>({})
  const { busy, error, run, clear } = useAction()
  const errors = { ...local, ...(error?.details ?? {}) }
  const changes = editRequestChanges(form, current)
  const changed = changes.goal || changes.needs.size > 0 || changes.payout

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const found = validateEditRequest(form, current)
    if (!changed) found.goal = 'Chưa có thay đổi nào so với bản đang công khai.'
    clear()
    setLocal(found)
    if (Object.keys(found).length > 0) return document.getElementById(Object.keys(found)[0])?.focus()
    run(
      () => submitEditRequest(project.id, { ...form, goal: form.goal.trim() }, mode),
      async () => {
        toast.success('Đã gửi đề nghị sửa. Người xác minh sẽ duyệt.')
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
        if (next) setForm(initial())
        else {
          clear()
          setLocal({})
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="lg">
          <FilePen aria-hidden="true" />
          Đề nghị sửa
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} noValidate className="space-y-5">
          <DialogHeader>
            <DialogTitle>Đề nghị sửa dự án</DialogTitle>
            <DialogDescription>Trang công khai giữ nguyên cho tới khi người xác minh duyệt.</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={error?.details ? null : error} />
          <Field id="goal" label="Mục tiêu" required error={errors.goal}>
            <Textarea
              {...a11yProps('goal', errors.goal)}
              rows={3}
              maxLength={EDIT_GOAL_MAX}
              className="min-h-20 text-base"
              value={form.goal}
              onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))}
            />
          </Field>
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold">Mức kêu gọi từng nhu cầu</legend>
            {current.needs.map((n, i) => {
              const id = `needTargets.${i}.targetQty`
              return (
                <Field key={n.needItemId} id={id} label={`${n.label} (${n.unit})`} error={errors[id]} hint={`Đã xác nhận ${n.confirmedQty.toLocaleString('vi-VN')} — không nhập thấp hơn.`}>
                  <Input
                    {...a11yProps(id, errors[id], true)}
                    type="number"
                    inputMode="numeric"
                    min={Math.max(1, n.confirmedQty)}
                    className="h-10 tabular-nums"
                    value={String(form.needTargets[i]?.targetQty ?? '')}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, needTargets: f.needTargets.map((t, j) => (j === i ? { ...t, targetQty: e.target.value === '' ? Number.NaN : Number(e.target.value) } : t)) }))
                    }
                  />
                </Field>
              )
            })}
          </fieldset>
          {hasMoney && form.payout && (
            <PayoutFields payout={form.payout} errors={errors} onChange={(patch) => setForm((f) => ({ ...f, payout: { ...f.payout!, ...patch } }))} />
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Quay lại
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? 'Đang gửi…' : 'Gửi đề nghị'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
