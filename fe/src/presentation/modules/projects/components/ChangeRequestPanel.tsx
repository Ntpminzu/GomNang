'use client'

import { useEffect, useState } from 'react'
import { Clock, FilePen, Undo, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { toChangeSet, validateChangeSet, type ChangeRequestDetail, type ChangeSet, type ChangeSnapshot } from '@gomnang/domain/change-request.ts'
import { hasCompleteProjectAddress } from '@gomnang/domain/project-address.ts'
import type { PayoutInput } from '@gomnang/domain/types.ts'
import { MAX_GOAL_LENGTH, MAX_MONEY_TARGET_QTY, MAX_NON_MONEY_TARGET_QTY, type FieldErrors } from '@gomnang/domain/validate-project.ts'
import { ApiError, listChangeRequests, submitChangeRequest, withdrawChangeRequest } from '@/libs/api/index.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ErrorAlert, Field, Panel, a11yProps } from '@/presentation/components/index.ts'
import { Alert, AlertDescription, AlertTitle } from '@/presentation/components/ui/alert.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { Textarea } from '@/presentation/components/ui/textarea.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import type { PanelProps } from '@/presentation/types/project-panels.ts'
import { addressFormValue, isAddressField } from '../types/project-form.ts'
import { ProjectAddressFields } from './ProjectAddressFields.tsx'
import { PayoutFields } from './ProjectForm.tsx'

/**
 * DA-13 (SCRUM-33): chủ dự án đề nghị sửa thông tin của dự án đã công khai.
 * Một đề nghị chờ mỗi lúc, rút được khi còn chờ. API chưa có (BE 32) thì khối không hiện.
 */
export function ChangeRequestPanel({ project, user, mode, onChanged }: PanelProps) {
  const owner = user?.role === 'user' && user.id === project.coordinator.id && !project.moderation && (project.status === 'published' || project.status === 'in_progress')
  const [latest, setLatest] = useState<ChangeRequestDetail | null | undefined>(undefined)
  const load = () => listChangeRequests(project.id, mode).then((r) => setLatest(r.items[0] ?? null), () => setLatest(undefined))
  useEffect(() => {
    if (owner) void load()
  }, [owner, project.id, mode]) // load đổi mỗi render; chỉ tải lại khi đổi dự án/chế độ
  const withdraw = useAction()
  if (!owner || latest === undefined) return null
  const pending = latest?.status === 'pending'
  const refresh = async () => {
    await Promise.all([load(), onChanged()])
  }

  return (
    <Panel title="Đề nghị sửa dự án" titleId="change-request-title">
      <p className="text-sm text-muted-foreground">
        Chủ dự án có thể đề nghị sửa mục tiêu, địa điểm, chỉ tiêu từng nhu cầu và tài khoản nhận tiền. Người xác minh duyệt xong thì trang công khai mới đổi.
      </p>
      {pending && (
        <Alert className="mt-3 border-warning/40 bg-warning/5">
          <Clock aria-hidden="true" />
          <AlertTitle>Đang chờ duyệt</AlertTitle>
          <AlertDescription>Gửi lúc {formatTime(latest.createdAt)}. Mỗi lúc chỉ có một đề nghị chờ.</AlertDescription>
        </Alert>
      )}
      {latest?.status === 'rejected' && (
        <Alert className="mt-3 border-warning/40 bg-warning/5">
          <Undo2 aria-hidden="true" />
          <AlertTitle>Đề nghị gần nhất bị trả lại</AlertTitle>
          <AlertDescription className="whitespace-pre-line">{latest.reason}</AlertDescription>
        </Alert>
      )}
      {latest?.proposed.address && (
        <dl className="mt-3 grid gap-3 rounded-xl border bg-muted/40 p-3 text-sm sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="font-medium">Địa điểm trước</dt>
            <dd className="break-words text-muted-foreground">{latest.before.address?.location ?? '—'}</dd>
            {latest.before.address && !latest.before.address.address?.detail && <dd className="text-xs text-muted-foreground">Địa chỉ chưa chuẩn hóa</dd>}
          </div>
          <div className="min-w-0">
            <dt className="font-medium">Địa điểm sau</dt>
            <dd className="break-words text-muted-foreground">{latest.proposed.address.location}</dd>
            {latest.before.address && !latest.before.address.address?.detail && <dd className="text-xs text-muted-foreground">Địa chỉ đã chuẩn hóa</dd>}
          </div>
        </dl>
      )}
      <ErrorAlert error={withdraw.error} />
      <div className="mt-4 flex flex-wrap gap-2">
        {pending ? (
          <>
            <Button variant="outline" size="lg" disabled>
              <Clock aria-hidden="true" />
              Đang chờ duyệt
            </Button>
            <Button
              variant="ghost"
              size="lg"
              disabled={withdraw.busy}
              onClick={() => withdraw.run(() => withdrawChangeRequest(project.id, latest.id, mode), async () => (toast.success('Đã rút đề nghị.'), refresh()))}
            >
              <Undo aria-hidden="true" />
              Rút đề nghị
            </Button>
          </>
        ) : (
          <ChangeRequestDialog project={project} mode={mode} onDone={refresh} />
        )}
      </div>
    </Panel>
  )
}

function ChangeRequestDialog({ project, mode, onDone }: Pick<PanelProps, 'project' | 'mode'> & { onDone: () => Promise<void> }) {
  const current: ChangeSnapshot = { goal: project.goal, needs: project.needs, payout: project.payout, address: project.address }
  const hasMoney = project.needs.some((n) => n.kind === 'money')
  const initial = () => ({
    goal: current.goal,
    address: addressFormValue(current.address),
    targets: Object.fromEntries(current.needs.map((n) => [n.id, n.targetQty])) as Record<string, number>,
    payout: (hasMoney ? (current.payout ?? { bankCode: '', accountName: '', accountNumber: '' }) : null) as PayoutInput | null,
  })
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(initial)
  const [local, setLocal] = useState<FieldErrors>({})
  const [submittedSet, setSubmittedSet] = useState<ChangeSet | null>(null)
  const { busy, error, run, clear } = useAction()
  const errors = { ...local }
  const remainingDetails: FieldErrors = {}
  for (const [key, message] of Object.entries(error?.details ?? {})) {
    const indexedNeed = /^needItems\.(\d+)\.(?:id|targetQty)$/.exec(key)
    const submittedNeed = indexedNeed ? submittedSet?.needItems?.[Number(indexedNeed[1])] : undefined
    const field = submittedNeed ? `needItems.${submittedNeed.id}.targetQty` : key
    const visible = field === 'goal' || isAddressField(field)
      || (hasMoney && /^payout\.(bankCode|accountName|accountNumber)$/.test(field))
      || current.needs.some((n) => field === `needItems.${n.id}.targetQty`)
    if (visible) errors[field] = message
    else remainingDetails[key] = message
  }
  const alertError = error && (!error.details || Object.keys(error.details).length === 0 || Object.keys(remainingDetails).length > 0)
    ? new ApiError(error.status, error.code, error.message, remainingDetails, error.requestId) : null

  function submit(event: React.FormEvent) {
    event.preventDefault()
    const set = toChangeSet(form, current)
    const found = validateChangeSet(set, current)
    clear()
    setLocal(found)
    if (Object.keys(found).length > 0) return document.getElementById(Object.keys(found)[0])?.focus()
    setSubmittedSet(set)
    run(
      () => submitChangeRequest(project.id, set, mode),
      async () => {
        toast.success('Đã gửi đề nghị sửa. Người xác minh sẽ duyệt.')
        setOpen(false)
        await onDone()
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
          setSubmittedSet(null)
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
            <DialogDescription>Chỉ gửi những phần bạn thay đổi. Trang công khai giữ nguyên tới khi người xác minh duyệt.</DialogDescription>
          </DialogHeader>
          <ErrorAlert error={alertError} />
          <Field id="goal" label="Mục tiêu" error={errors.goal} hint={`Tối đa ${MAX_GOAL_LENGTH.toLocaleString('vi-VN')} ký tự sau khi bỏ khoảng trắng ở hai đầu.`}>
            <Textarea {...a11yProps('goal', errors.goal, true)} rows={3} className="min-h-20 text-base" value={form.goal} onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))} />
          </Field>
          <ProjectAddressFields
            value={form.address}
            errors={errors}
            legacyLocation={hasCompleteProjectAddress(current.address) ? undefined : project.location}
            onChange={(address) => setForm((f) => ({ ...f, address }))}
          />
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold">Chỉ tiêu từng nhu cầu</legend>
            {current.needs.map((n) => {
              const id = `needItems.${n.id}.targetQty`
              return (
                <Field key={n.id} id={id} label={`${n.label} (${n.unit})`} error={errors[id]} hint={`Đã xác nhận ${n.confirmedQty.toLocaleString('vi-VN')} — không nhập thấp hơn.`}>
                  <Input
                    {...a11yProps(id, errors[id], true)}
                    type="number"
                    inputMode="numeric"
                    min={Math.max(1, n.confirmedQty)}
                    max={n.kind === 'money' ? MAX_MONEY_TARGET_QTY : MAX_NON_MONEY_TARGET_QTY}
                    className="h-10 tabular-nums"
                    value={Number.isNaN(form.targets[n.id]) ? '' : String(form.targets[n.id])}
                    onChange={(e) => setForm((f) => ({ ...f, targets: { ...f.targets, [n.id]: e.target.value === '' ? Number.NaN : Number(e.target.value) } }))}
                  />
                </Field>
              )
            })}
          </fieldset>
          {form.payout && <PayoutFields payout={form.payout} errors={errors} onChange={(patch) => setForm((f) => ({ ...f, payout: { ...f.payout!, ...patch } }))} />}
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
