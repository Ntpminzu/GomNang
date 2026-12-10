import { Landmark, TriangleAlert } from 'lucide-react'
import type { PayoutInput } from '@gomnang/domain/types.ts'

/**
 * Thông tin nhận tiền chỉ đọc trong màn kiểm hồ sơ (SCRUM-35). Verifier đối chiếu chủ tài khoản với người điều phối;
 * ngân hàng hiện tên theo mã hiện tại (payoutBankName), không có thì hiện mã.
 */
export function PayoutInfo({ payout, bankName, heading: Heading = 'h3' }: { payout: PayoutInput | null; bankName: string | null; heading?: 'h2' | 'h3' }) {
  return (
    <section aria-labelledby="payout-info-title" className="rounded-xl border bg-muted/40 p-4">
      <Heading id="payout-info-title" className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <Landmark className="size-4 text-primary" aria-hidden="true" />
        Thông tin nhận tiền
      </Heading>
      {payout ? (
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Ngân hàng</dt>
            <dd className="font-medium">{bankName ?? payout.bankCode}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Chủ tài khoản</dt>
            <dd className="font-medium break-words">{payout.accountName}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Số tài khoản</dt>
            <dd className="font-mono font-medium tabular-nums break-all">{payout.accountNumber}</dd>
          </div>
        </dl>
      ) : (
        <p className="flex items-start gap-2 text-sm text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Dự án có nhu cầu tiền nhưng chưa khai tài khoản nhận tiền.
        </p>
      )}
    </section>
  )
}
