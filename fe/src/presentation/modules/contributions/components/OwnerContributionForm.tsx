'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { remainingOwnerContributionQuantity } from '@gomnang/domain/rules.ts'
import type { NeedItem } from '@gomnang/domain/types.ts'
import { recordOwnContribution } from '@/libs/api/index.ts'
import { ErrorAlert } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import type { PanelProps } from '@/presentation/types/project-panels.ts'

export function OwnerContributionForm({ project, need, mode, onChanged }: PanelProps & { need: NeedItem }) {
  const [opened, setOpened] = useState(false)
  const [quantity, setQuantity] = useState('')
  const [proof, setProof] = useState<File | null>(null)
  const key = useRef<string | null>(null)
  const { busy, error, run } = useAction()
  const money = need.kind === 'money'
  if (!opened) return <Button onClick={() => setOpened(true)}>Chủ dự án tự đóng góp</Button>
  return (
    <form className="grid gap-3" onSubmit={(event) => {
      event.preventDefault()
      const idempotencyKey = key.current ??= crypto.randomUUID()
      void run(async () => {
        await recordOwnContribution(project.id, { needItemId: need.id, quantity: Number(quantity), idempotencyKey }, proof, mode)
        toast.success('Đã ghi nhận khoản chủ dự án tự đóng góp.')
        setOpened(false)
        setProof(null)
        setQuantity('')
        key.current = null
      }, onChanged)
    }}>
      <label>{money ? 'Số tiền đã đưa vào quỹ (VND)' : `Số lượng đã thực hiện (${need.unit})`}
        <input className="block w-full rounded border p-2" type="number" min="1" max={remainingOwnerContributionQuantity(need)}
          step="1" required disabled={busy} value={quantity} onChange={(event) => { setQuantity(event.target.value); key.current = null }} />
      </label>
      {money && <label>Ảnh chứng từ (bắt buộc)
        <input className="block" type="file" required disabled={busy} accept="image/jpeg,image/png,image/webp"
          onChange={(event) => { setProof(event.target.files?.[0] ?? null); key.current = null }} />
      </label>}
      <ErrorAlert error={error} />
      <Button type="submit" disabled={busy}>Ghi nhận khoản tự góp</Button>
    </form>
  )
}
