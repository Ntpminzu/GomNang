'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import type { TransferInstructions as Transfer } from '@gomnang/domain/money.ts'
import { Button } from '@/presentation/components/ui/button.tsx'

/** Thẻ hướng dẫn chuyển khoản (design system 3.3, ref 04): đủ để chép sang app ngân hàng, dùng tốt ở 375px. */
export function TransferInstructions({ transfer, needLabel, amount }: { transfer: Transfer; needLabel: string; amount: number }) {
  return (
    <dl className="divide-y rounded-xl border bg-muted/30 text-sm">
      <Row label="Hạng mục" value={needLabel} />
      <Row label="Số tiền" value={`${amount.toLocaleString('vi-VN')} VND`} />
      <Row label="Ngân hàng" value={transfer.bankName} />
      <Row label="Chủ tài khoản" value={transfer.accountName} />
      <Row label="Số tài khoản" value={transfer.accountNumber} copy mono />
      <Row label="Nội dung chuyển" value={transfer.suggestedContent} copy mono />
    </dl>
  )
}

function Row({ label, value, copy, mono }: { label: string; value: string; copy?: boolean; mono?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex min-h-12 items-center gap-3 px-3 py-2">
      <dt className="w-28 shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 flex-1 font-medium break-all ${mono ? 'font-mono tabular-nums' : ''}`}>{value}</dd>
      {copy && (
        <Button
          type="button"
          variant="outline"
          aria-label={`Sao chép ${label.toLowerCase()}`}
          onClick={() =>
            navigator.clipboard?.writeText(value).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }
        >
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Đã chép' : 'Sao chép'}
        </Button>
      )}
    </div>
  )
}
