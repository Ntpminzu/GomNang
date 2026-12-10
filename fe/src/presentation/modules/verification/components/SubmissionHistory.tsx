import { CircleCheck, CircleHelp, Clock, Undo2 } from 'lucide-react'
import type { VerificationSubmissionHistory, VerificationSubmissionItem } from '@gomnang/domain/verification.ts'
import { Timeline, type TimelineItem } from '@/presentation/components/Timeline.tsx'

const STATUS: Record<VerificationSubmissionItem['status'], Pick<TimelineItem, 'tone' | 'icon'> & { label: string }> = {
  pending: { label: 'Đang chờ xác minh', tone: 'warning', icon: Clock },
  approved: { label: 'Đã duyệt', tone: 'success', icon: CircleCheck },
  rejected: { label: 'Bị trả lại', tone: 'danger', icon: Undo2 },
  unknown: { label: 'Không rõ kết quả (hồ sơ cũ)', tone: 'neutral', icon: CircleHelp },
}

/** Lý do trả gần nhất: lần nộp mới nhất bị trả, hoặc lý do lưu ở hồ sơ cũ chưa có lịch sử (SCRUM-36). */
export function latestRejectionReason(history: VerificationSubmissionHistory): string | null {
  const latest = history.items[0]
  if (latest) return latest.status === 'rejected' ? (latest.decision?.reason ?? null) : null
  return history.legacyRejectionReason
}

/** Các lần nộp hồ sơ, mới nhất ở trên (SCRUM-35/37). Không có lần nộp nào thì không hiện gì. */
export function SubmissionHistory({ history }: { history: VerificationSubmissionHistory }) {
  if (history.items.length === 0) return null
  const items: TimelineItem[] = history.items.map((s) => {
    const { label, tone, icon } = STATUS[s.status]
    return {
      id: s.id,
      at: s.submittedAt,
      tone,
      icon,
      title: `Lần ${s.submissionNo} · ${label}`,
      description: (
        <>
          <p>Gửi bởi {s.submittedBy.name}</p>
          <p className="break-words">Địa điểm đã nộp: {s.snapshot.location}</p>
          {s.decision && (
            <p>
              {s.decision.decision === 'approve' ? 'Duyệt' : 'Trả lại'} bởi {s.decision.reviewedBy.name}
              {s.decision.reason && <span className="block whitespace-pre-line text-foreground">Lý do: {s.decision.reason}</span>}
            </p>
          )}
        </>
      ),
    }
  })
  return (
    <section aria-labelledby="submissions-title" className="space-y-3">
      <h3 id="submissions-title" className="text-sm font-semibold">
        Các lần nộp ({history.items.length})
      </h3>
      <Timeline items={items} label="Các lần nộp hồ sơ" />
    </section>
  )
}
