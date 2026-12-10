'use client'

import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { RECEIPT_MAX_BYTES } from '@gomnang/domain/files.ts'
import type { NeedItem } from '@gomnang/domain/types.ts'
import { ApiError, submitMoney, type DemoMode } from '@/libs/api/index.ts'
import { parseVndInput, VND_INPUT_ERROR, VND_INPUT_HINT } from '@/libs/utils/vnd-input.ts'
import { ErrorAlert, Field, a11yProps } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/presentation/components/ui/dialog.tsx'
import { Input } from '@/presentation/components/ui/input.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']

async function prepareImage(file: File): Promise<File> {
  if (!file.size) throw new ApiError(400, 'EMPTY_FILE', 'Ảnh không có dữ liệu. Hãy chọn một ảnh khác.')
  if (!TYPES.includes(file.type)) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Chỉ nhận ảnh JPG, PNG hoặc WebP.')
  if (file.size <= RECEIPT_MAX_BYTES) return file
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Không đọc được ảnh đã chọn.')
  })
  try {
    const canvas = document.createElement('canvas')
    for (const limit of [2400, 1800, 1400]) {
      const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')
      if (!context) break
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
      if (blob && blob.size <= RECEIPT_MAX_BYTES) return new File([blob], 'bill.jpg', { type: blob.type })
    }
  } finally { bitmap.close() }
  throw new ApiError(413, 'FILE_TOO_LARGE', 'Hãy chọn ảnh tối đa 3 MiB.')
}

export function MoneyDeclarationDialog({ projectId, need, mode, onChanged }: {
  projectId: string; need: NeedItem; mode: DemoMode; onChanged: () => Promise<void>
}) {
  const id = useId()
  const [opened, setOpened] = useState(false)
  const [amount, setAmount] = useState('')
  const [image, setImage] = useState<File | null>(null)
  const [anonymous, setAnonymous] = useState(false)
  const { busy, error, run, clear } = useAction()
  const [invalidAmount, setInvalidAmount] = useState(false)
  const amountError = invalidAmount ? VND_INPUT_ERROR : error?.details?.amountVnd
  const amountInput = useRef<HTMLInputElement>(null)
  const attempt = useRef<{ image: File; prepared: File; amountVnd: number; anonymous: boolean; key: string } | null>(null)

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || !image) return
    const amountVnd = parseVndInput(amount)
    if (amountVnd === null) {
      clear()
      setInvalidAmount(true)
      amountInput.current?.focus()
      return
    }
    setInvalidAmount(false)
    void run(async () => {
      let previous = attempt.current
      if (!previous || previous.image !== image || previous.amountVnd !== amountVnd || previous.anonymous !== anonymous) {
        previous = { image, prepared: await prepareImage(image), amountVnd, anonymous, key: crypto.randomUUID() }
        attempt.current = previous
      }
      await submitMoney(projectId, { needItemId: need.id, amountVnd, ...(anonymous ? { anonymous } : {}) },
        { blob: previous.prepared, name: previous.prepared.name }, previous.key, mode)
    }, async () => {
      toast.success('Đã gửi, chờ chủ dự án xác nhận.')
      setOpened(false)
      setAmount('')
      setImage(null)
      setAnonymous(false)
      attempt.current = null
      await onChanged()
    })
  }

  return (
    <Dialog open={opened} onOpenChange={(value) => { if (!busy) { setOpened(value); setInvalidAmount(false); clear() } }}>
      <DialogTrigger asChild><Button variant="cta">Tôi đã góp tiền</Button></DialogTrigger>
      <DialogContent className="max-h-dvh w-full overflow-y-auto sm:max-w-lg max-sm:fixed max-sm:inset-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none">
        <DialogHeader>
          <DialogTitle>Tôi đã góp tiền</DialogTitle>
          <DialogDescription>Hạng mục {need.label}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <ErrorAlert error={error?.details?.amountVnd ? null : error} />
          <Field id={`${id}-amount`} label="Số tiền đã chuyển (VND)" hint={VND_INPUT_HINT} error={amountError} required>
            <Input {...a11yProps(`${id}-amount`, amountError, true)} ref={amountInput} inputMode="numeric" value={amount}
              onChange={(event) => { setAmount(event.target.value); setInvalidAmount(false); clear() }} aria-required="true" disabled={busy} />
          </Field>
          <Field id={`${id}-image`} label="Ảnh bill">
            <Input id={`${id}-image`} type="file" accept={TYPES.join(',')} required={!image} disabled={busy}
              onChange={(event) => setImage(event.target.files?.[0] ?? null)} />
            {image && <p className="break-words text-sm text-muted-foreground">{image.name}</p>}
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={anonymous} disabled={busy} onChange={(event) => setAnonymous(event.target.checked)} />
            Hiển thị ẩn danh
          </label>
          <DialogFooter>
            <Button type="submit" variant="cta" disabled={busy || !image}>{busy ? 'Đang gửi…' : 'Gửi ảnh bill'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
