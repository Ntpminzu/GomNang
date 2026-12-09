'use client'

import { useEffect, useState } from 'react'
import { HandCoins } from 'lucide-react'
import type { MoneyHistoryItem } from '@gomnang/domain/money.ts'
import type { ProjectDetail } from '@gomnang/domain/types.ts'
import { getMoneyHistory, getOwnerContributionProof, type DemoMode } from '@/libs/api/index.ts'
import { Timeline } from '@/presentation/components/Timeline.tsx'
import { ReceiptPreview } from '@/presentation/modules/transparency/components/ReceiptPreview.tsx'

/** Lịch sử công khai và bill gốc của từng khoản đã xác nhận. */
export function MoneyHistory({ project, mode }: { project: ProjectDetail; mode: DemoMode }) {
  const [items, setItems] = useState<MoneyHistoryItem[] | null>(null)
  useEffect(() => {
    let cancelled = false
    getMoneyHistory(project.id, mode).then(
      (next) => { if (!cancelled) setItems(next) },
      () => { if (!cancelled) setItems(null) },
    )
    return () => { cancelled = true }
  }, [project, mode])
  if (!items) return null

  return (
    <section aria-labelledby="money-history-title" className="space-y-3">
      <h3 id="money-history-title" className="text-sm font-semibold">
        Lịch sử góp tiền đã xác nhận ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có khoản tiền nào được chủ dự án xác nhận.</p>
      ) : (
        <Timeline
          label="Lịch sử góp tiền đã xác nhận"
          items={items.map((h) => ({
            id: h.id,
            at: h.confirmedAt,
            tone: 'success',
            icon: HandCoins,
            title: (
              <>
                {h.donorName} góp <span className="tabular-nums">{h.amountVnd.toLocaleString('vi-VN')} VND</span>
              </>
            ),
            description: (
              <div className="flex flex-wrap items-center gap-x-3">
                <span>{h.needLabel}</span>
                {h.publicImage && (
                  <ReceiptPreview file={h.publicImage} mode={mode} label="Xem bill chuyển khoản"
                    loadFile={h.source === 'owner_declared' ? getOwnerContributionProof : undefined} />
                )}
              </div>
            ),
          }))}
        />
      )}
    </section>
  )
}
