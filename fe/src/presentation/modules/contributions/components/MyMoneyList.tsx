'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ImageUp, Undo, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { MAX_RESUBMITS, MONEY_STATUS_LABEL, canResubmitMoney, canWithdrawMoney, type MoneyContribution, type MoneyStatus } from '@gomnang/domain/money.ts'
import { actOnMoney, listMyMoney, toApiError, withDemoMode, type DemoMode } from '@/libs/api/index.ts'
import { cn } from '@/libs/utils/cn.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { ErrorAlert, SectionHeading, linkClass, toneClass, type Tone } from '@/presentation/components/index.ts'
import { Timeline } from '@/presentation/components/Timeline.tsx'
import { Badge } from '@/presentation/components/ui/badge.tsx'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import { MoneyProofDialog } from './MoneyProofDialog.tsx'

const TONE: Record<MoneyStatus, Tone> = { submitted: 'warning', needs_info: 'sun', confirmed: 'success', rejected: 'danger', withdrawn: 'neutral' }
const STEP_BAR: Record<MoneyStatus, string> = { submitted: 'bg-warning', needs_info: 'bg-sun', confirmed: 'bg-success', rejected: 'bg-destructive', withdrawn: 'bg-muted-foreground' }

/** TC-05/06 (SCRUM-50): khoản tiền của tôi ở bước nào, vì sao, và nộp lại hoặc rút khi còn được. API chưa có thì không hiện. */
export function MyMoneyList({ mode }: { mode: DemoMode }) {
  const [items, setItems] = useState<MoneyContribution[] | null>(null)
  const load = () => listMyMoney(mode).then(setItems, () => setItems(null))
  useEffect(() => {
    void load()
  }, [mode]) // load đổi mỗi render, chỉ tải lại khi đổi chế độ
  if (!items || items.length === 0) return null

  return (
    <section aria-labelledby="my-money-title">
      <SectionHeading id="my-money-title">Khoản tiền tôi đã góp</SectionHeading>
      <ul className="space-y-3">
        {items.map((m) => (
          <MoneyCard key={m.id} money={m} mode={mode} onChanged={load} />
        ))}
      </ul>
    </section>
  )
}

/** Thanh trạng thái (ref 16): Đã gửi → Chờ xác nhận → kết cục; nhánh Cần bổ sung/Từ chối/Đã rút hiện ở bước cuối. */
function MoneyStepper({ status }: { status: MoneyStatus }) {
  const steps = ['Đã gửi', 'Chờ xác nhận', status === 'submitted' ? 'Đã xác nhận' : MONEY_STATUS_LABEL[status]]
  const current = status === 'submitted' ? 1 : 2
  return (
    <ol className="flex items-center gap-1 text-xs" aria-label={`Trạng thái: ${MONEY_STATUS_LABEL[status]}`}>
      {steps.map((label, i) => (
        <li key={label} className="flex flex-1 items-center gap-1" aria-current={i === current ? 'step' : undefined}>
          <span className={cn('h-1.5 flex-1 rounded-full', i < current ? 'bg-primary' : i === current ? STEP_BAR[status] : 'bg-muted')} />
          <span className={cn('shrink-0', i === current ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
        </li>
      ))}
    </ol>
  )
}

function MoneyCard({ money: m, mode, onChanged }: { money: MoneyContribution; mode: DemoMode; onChanged: () => Promise<unknown> }) {
  const left = MAX_RESUBMITS - (m.proofs.length - 1)
  return (
    <li className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={withDemoMode(`/projects/${m.projectId}`, mode)} className={linkClass}>
            {m.projectName}
          </Link>
          <p className="text-xs text-muted-foreground">
            {m.needLabel} · gửi {formatTime(m.createdAt)}
            {m.anonymous && ' · hiển thị ẩn danh'}
          </p>
        </div>
        <div className="text-right">
          <p className="font-semibold tabular-nums">{m.amountVnd.toLocaleString('vi-VN')} VND</p>
          <Badge className={toneClass[TONE[m.status]]}>{MONEY_STATUS_LABEL[m.status]}</Badge>
        </div>
      </div>
      <MoneyStepper status={m.status} />
      {m.reason && (m.status === 'needs_info' || m.status === 'rejected') && (
        <p className={cn('rounded-lg p-2 text-sm', m.status === 'rejected' ? 'bg-destructive/5 text-destructive' : 'bg-sun/15')}>
          {m.status === 'rejected' ? 'Lý do từ chối' : 'Chủ dự án cần bổ sung'}: {m.reason}
        </p>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer py-1 text-primary">Các lần nộp ảnh ({m.proofs.length})</summary>
        <div className="mt-2">
          <Timeline
            label="Các lần nộp ảnh"
            items={[...m.proofs].reverse().map((p) => ({
              id: `${m.id}-${p.submissionNo}`,
              at: p.submittedAt,
              tone: 'primary',
              icon: ImageUp,
              title: `Lần ${p.submissionNo}`,
              description: p.transactionCode ? <span className="font-mono">Mã GD {p.transactionCode}</span> : undefined,
            }))}
          />
        </div>
      </details>
      {(canResubmitMoney(m) || canWithdrawMoney(m.status)) && (
        <div className="flex flex-wrap gap-2">
          {canResubmitMoney(m) && (
            <MoneyProofDialog kind="resubmit" contribution={m} projectId={m.projectId} mode={mode} onDone={onChanged}>
              <Button>
                <Upload aria-hidden="true" />
                Nộp lại ảnh <span className="text-xs font-normal opacity-80">(còn {left} lần)</span>
              </Button>
            </MoneyProofDialog>
          )}
          {canWithdrawMoney(m.status) && <WithdrawDialog money={m} mode={mode} onChanged={onChanged} />}
        </div>
      )}
    </li>
  )
}

/** C6: người góp rút khoản chưa có kết cục, kể cả khi dự án bị ẩn. 409 (khoản vừa đóng) thì tải lại trạng thái. */
function WithdrawDialog({ money: m, mode, onChanged }: { money: MoneyContribution; mode: DemoMode; onChanged: () => Promise<unknown> }) {
  const { busy, error, run, clear } = useAction()
  return (
    <Dialog onOpenChange={(open) => !open && clear()}>
      <DialogTrigger asChild>
        <Button variant="ghost">
          <Undo aria-hidden="true" />
          Rút khoản này
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rút khoản {m.amountVnd.toLocaleString('vi-VN')} VND?</DialogTitle>
          <DialogDescription>Khoản sẽ không được tính vào dự án. Việc hoàn tiền (nếu đã chuyển) bạn liên hệ trực tiếp chủ dự án.</DialogDescription>
        </DialogHeader>
        <ErrorAlert error={error} />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Quay lại</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() =>
              run(
                async () => {
                  try {
                    await actOnMoney(m.id, { action: 'withdraw' }, mode)
                  } catch (err) {
                    if (toApiError(err).status === 409) await onChanged()
                    throw err
                  }
                },
                async () => {
                  toast.success('Đã rút khoản tiền.')
                  await onChanged()
                },
              )
            }
          >
            {busy ? 'Đang rút…' : 'Rút khoản này'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
