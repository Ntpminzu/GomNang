'use client'

import { useEffect, useState } from 'react'
import { HandCoins, ImageOff } from 'lucide-react'
import type { MoneyHistoryItem } from '@gomnang/domain/money.ts'
import { getMoneyHistory, type DemoMode } from '@/libs/api/index.ts'
import { Timeline } from '@/presentation/components/Timeline.tsx'
import { ReceiptPreview } from '@/presentation/modules/transparency/components/ReceiptPreview.tsx'

/**
 * TC-07 (SCRUM-52): khoản tiền đã xác nhận, mới nhất trước. Ảnh công khai là bản đã che;
 * `publicImage: null` thì ghi "Ảnh đang được chuẩn bị" — không bao giờ dùng ảnh gốc thay thế. Lỗi tải thì không hiện khối.
 */
export function MoneyHistory({ projectId, mode }: { projectId: string; mode: DemoMode }) {
  const [items, setItems] = useState<MoneyHistoryItem[] | null>(null)
  useEffect(() => {
    getMoneyHistory(projectId, mode).then(setItems, () => setItems(null))
  }, [projectId, mode])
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
                {h.publicImage ? (
                  <ReceiptPreview file={h.publicImage} mode={mode} label="Xem ảnh giao dịch (đã che)" />
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs">
                    <ImageOff className="size-3" aria-hidden="true" />
                    Ảnh đang được chuẩn bị
                  </span>
                )}
              </div>
            ),
          }))}
        />
      )}
    </section>
  )
}
