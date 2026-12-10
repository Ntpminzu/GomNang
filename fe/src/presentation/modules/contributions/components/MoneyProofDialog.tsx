'use client'

import { useState } from 'react'
import { ArrowLeft, ArrowRight, ImageUp, Send } from 'lucide-react'
import { toast } from 'sonner'
import { PROOF_MAX_BYTES, PROOF_TYPES, type MoneyContribution, type TransferInstructions as Transfer } from '@gomnang/domain/money.ts'
import type { NeedItem } from '@gomnang/domain/types.ts'
import { resubmitMoney, submitMoney, type DemoMode } from '@/libs/api/index.ts'
import { jpgName, shrinkImage } from '@/libs/utils/image.ts'
import { parseVndInput, VND_INPUT_ERROR, VND_INPUT_HINT } from '@/libs/utils/vnd-input.ts'
import { ErrorAlert, Field, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { NativeSelect, NativeSelectOption } from '@/presentation/components/ui/native-select.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import { TransferInstructions } from './TransferInstructions.tsx'

type Props = {
  projectId: string
  mode: DemoMode
  onDone: () => unknown
  children: React.ReactNode
} & (
  | { kind: 'new'; transfer: Transfer; needs: NeedItem[]; initialNeedId?: string }
  /** Nộp lại ảnh cho khoản Cần bổ sung: mở thẳng bước tải ảnh. */
  | { kind: 'resubmit'; contribution: MoneyContribution }
)

const STEPS = ['Số tiền', 'Chuyển khoản', 'Gửi ảnh'] as const

/**
 * TC-01/02 (SCRUM-44/46): chọn hạng mục + số tiền → hướng dẫn chuyển khoản → tải ảnh giao dịch.
 * Tiến độ dự án chưa đổi cho tới khi chủ dự án đối soát. Lỗi giữ nguyên dữ liệu đã nhập; điện thoại mở toàn màn hình.
 */
export function MoneyProofDialog(props: Props) {
  const resubmit = props.kind === 'resubmit'
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState(resubmit ? 2 : 0)
  const [needId, setNeedId] = useState(props.kind === 'new' ? (props.initialNeedId ?? props.needs[0]?.id ?? '') : '')
  const [amount, setAmount] = useState('')
  const [anonymous, setAnonymous] = useState(false)
  const [image, setImage] = useState<{ blob: Blob; name: string } | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  // Một khoá cho một lần gửi, giữ nguyên khi thử lại sau lỗi mạng để máy chủ không tạo khoản trùng (SCRUM-45).
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [transactionCode, setTransactionCode] = useState('')
  const [local, setLocal] = useState<Record<string, string>>({})
  const { busy, error, run, clear } = useAction()
  const errors = { ...local, ...(error?.details ?? {}) }
  const need = props.kind === 'new' ? props.needs.find((n) => n.id === needId) : undefined
  const value = parseVndInput(amount)

  async function pick(file: File | undefined) {
    setImage(null)
    setLocal((e) => ({ ...e, image: '' }))
    if (!file) return
    if (!(PROOF_TYPES as readonly string[]).includes(file.type)) return setLocal((e) => ({ ...e, image: 'Chỉ nhận ảnh JPG, PNG hoặc WebP.' }))
    setPreparing(true)
    try {
      // Ảnh lớn hơn 3 MB được nén trước khi gửi (TC-02).
      const blob = file.size > PROOF_MAX_BYTES ? await shrinkImage(file) : file
      if (blob.size > PROOF_MAX_BYTES) throw new Error('Ảnh vẫn lớn hơn 3 MB sau khi nén. Hãy chụp lại màn hình giao dịch.')
      setPreview(URL.createObjectURL(blob))
      setImage({ blob, name: blob === file ? file.name : jpgName(file.name) })
    } catch (err) {
      setLocal((e) => ({ ...e, image: (err as Error).message }))
    } finally {
      setPreparing(false)
    }
  }

  function next() {
    if (step === 0) {
      const found: Record<string, string> = {}
      if (!need) found.needItemId = 'Chọn hạng mục tiền.'
      if (value === null) found.amountVnd = VND_INPUT_ERROR
      setLocal(found)
      if (Object.keys(found).length > 0) return
    }
    setStep((s) => s + 1)
  }

  function submit() {
    if (!image) return setLocal((e) => ({ ...e, image: 'Chọn ảnh giao dịch trước khi gửi.' }))
    const code = transactionCode.trim() || undefined
    const send = props.kind === 'resubmit'
      ? () => resubmitMoney(props.contribution.id, { transactionCode: code }, image, props.mode)
      : value === null ? null
        : () => submitMoney(props.projectId, { needItemId: needId, amountVnd: value, anonymous, transactionCode: code }, image, idempotencyKey, props.mode)
    if (!send) return
    run(
      send,
      async () => {
        toast.success('Đã gửi, chờ chủ dự án xác nhận.')
        setIdempotencyKey(crypto.randomUUID())
        setOpen(false)
        await props.onDone()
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
      <DialogTrigger asChild>{props.children}</DialogTrigger>
      <DialogContent className="max-h-dvh overflow-y-auto max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{resubmit ? 'Nộp lại ảnh giao dịch' : 'Góp tiền'}</DialogTitle>
          <DialogDescription>
            {resubmit ? (props.contribution.reason ? `Chủ dự án cần bổ sung: ${props.contribution.reason}` : 'Gửi ảnh rõ hơn để chủ dự án đối soát.') : 'Bạn chuyển khoản bằng app ngân hàng, rồi gửi ảnh giao dịch để chủ dự án đối soát.'}
          </DialogDescription>
        </DialogHeader>

        {!resubmit && (
          <ol className="flex gap-2 text-xs" aria-label="Các bước">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === step ? 'step' : undefined} className={`flex-1 rounded-full px-2 py-1 text-center ${i === step ? 'bg-primary text-primary-foreground' : i < step ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>
                {i + 1}. {label}
              </li>
            ))}
          </ol>
        )}

        <ErrorAlert error={error?.details ? null : error} />

        {props.kind === 'new' && step === 0 && (
          <div className="space-y-4">
            <Field id="needItemId" label="Hạng mục" required error={errors.needItemId}>
              <NativeSelect {...a11yProps('needItemId', errors.needItemId)} className="h-11 w-full" value={needId} onChange={(e) => setNeedId(e.target.value)}>
                {props.needs.map((n) => (
                  <NativeSelectOption key={n.id} value={n.id}>
                    {n.label} · còn thiếu {Math.max(0, n.targetQty - n.confirmedQty).toLocaleString('vi-VN')} VND
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field id="amountVnd" label="Số tiền (VND)" required hint={VND_INPUT_HINT} error={errors.amountVnd}>
              <Input
                {...a11yProps('amountVnd', errors.amountVnd, true)}
                inputMode="numeric"
                aria-required="true"
                className="h-12 text-lg tabular-nums"
                placeholder="200.000"
                value={amount}
                onChange={(e) => { setAmount(e.target.value); setLocal((previous) => ({ ...previous, amountVnd: '' })); clear() }}
                autoFocus
              />
            </Field>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 accent-(--primary)" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
              <span>
                <strong className="font-medium">Hiển thị ẩn danh</strong>
                <span className="block text-xs text-muted-foreground">Lịch sử công khai ghi “Nhà hảo tâm ẩn danh”. Chủ dự án vẫn thấy tên để đối soát.</span>
              </span>
            </label>
          </div>
        )}

        {props.kind === 'new' && step === 1 && need && value !== null && <TransferInstructions transfer={props.transfer} needLabel={need.label} amount={value} />}

        {step === 2 && (
          <div className="space-y-4">
            <Field id="image" label="Ảnh giao dịch" required error={errors.image || undefined} hint="Ảnh chụp màn hình app ngân hàng: JPG, PNG hoặc WebP. Ảnh lớn được tự nén.">
              <Input
                {...a11yProps('image', errors.image || undefined, true)}
                type="file"
                accept={PROOF_TYPES.join(',')}
                className="h-11 cursor-pointer file:mr-3 file:cursor-pointer"
                disabled={preparing || busy}
                onChange={(e) => pick(e.target.files?.[0])}
              />
            </Field>
            {preparing && <p role="status" className="text-sm text-muted-foreground">Đang chuẩn bị ảnh…</p>}
            {preview && image && (
              <img src={preview} alt="Ảnh giao dịch vừa chọn" className="max-h-56 rounded-lg border object-contain" />
            )}
            <Field id="transactionCode" label="Mã giao dịch" hint="Không bắt buộc. Giúp chủ dự án đối chiếu sao kê nhanh hơn.">
              <Input {...a11yProps('transactionCode', undefined, true)} maxLength={64} className="h-11" value={transactionCode} onChange={(e) => setTransactionCode(e.target.value)} />
            </Field>
          </div>
        )}

        <DialogFooter className="gap-2">
          {step > (resubmit ? 2 : 0) && (
            <Button type="button" variant="ghost" onClick={() => setStep((s) => s - 1)}>
              <ArrowLeft aria-hidden="true" />
              Quay lại
            </Button>
          )}
          {step < 2 ? (
            <Button type="button" size="lg" onClick={next}>
              {step === 1 ? 'Tôi đã chuyển, gửi ảnh' : 'Xem cách chuyển khoản'}
              {step === 1 ? <ImageUp aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
            </Button>
          ) : (
            <Button type="button" size="lg" disabled={busy || preparing} onClick={submit}>
              <Send aria-hidden="true" />
              {busy ? 'Đang gửi…' : 'Gửi cho chủ dự án'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
