'use client'

import { Hand, LogOut, UserCheck } from 'lucide-react'
import { toast } from 'sonner'
import { claimRemaining, type VerificationClaim } from '@gomnang/domain/claim.ts'
import { claimProject, releaseProject } from '@/libs/api/index.ts'
import { ErrorAlert } from '@/presentation/components/index.ts'
import { Button } from '@/presentation/components/ui/button.tsx'
import { useAction } from '@/presentation/hooks/use-action.ts'
import type { PanelProps } from '@/presentation/types/project-panels.ts'

/** Ai đang giữ hồ sơ (SCRUM-80). Chỉ người giữ được duyệt, trả, gọi AI; tự nhả sau 24 giờ. */
export function ClaimBar({ project, user, mode, onChanged, submissions }: Pick<PanelProps, 'project' | 'user' | 'mode' | 'onChanged' | 'submissions'>) {
  const { busy, error, run } = useAction()
  if (project.claim === undefined || user?.role !== 'verifier' || project.status !== 'pending_verification') return null
  const claim: VerificationClaim | null = project.claim
  const mine = claim?.claimedBy.id === user.id
  const round = submissions?.activeSubmissionNo ?? null

  const act = (action: 'claim' | 'release') =>
    run(
      async () => {
        try {
          await (action === 'claim' ? claimProject(project.id, { expectedSubmissionNo: round }, mode) : releaseProject(project.id, { claimId: claim!.claimId, expectedSubmissionNo: round }, mode))
          toast.success(action === 'claim' ? 'Bạn đang giữ hồ sơ này trong 24 giờ.' : 'Đã nhả hồ sơ cho người khác nhận.')
        } finally {
          // Thành công hay bị người khác nhận trước (409) đều tải lại để thấy người giữ hiện tại.
          await onChanged()
        }
      },
      () => undefined,
    )

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-background p-3 text-sm" role="status">
      <UserCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        {!claim && 'Chưa ai nhận hồ sơ này. Nhận trước khi xử lý để không trùng việc với người khác.'}
        {claim && mine && <>Bạn đang giữ hồ sơ · {claimRemaining(claim, Date.now())} trước khi tự nhả.</>}
        {claim && !mine && <><strong>{claim.claimedBy.name}</strong> đang giữ hồ sơ · {claimRemaining(claim, Date.now())}. Bạn chỉ xem được.</>}
      </p>
      {!claim && (
        <Button disabled={busy} onClick={() => act('claim')}>
          <Hand aria-hidden="true" />
          Nhận hồ sơ
        </Button>
      )}
      {mine && (
        <Button variant="outline" disabled={busy} onClick={() => act('release')}>
          <LogOut aria-hidden="true" />
          Nhả hồ sơ
        </Button>
      )}
      <ErrorAlert error={error} />
    </div>
  )
}

/** SCRUM-80: chỉ người đang giữ hồ sơ được quyết định. API chưa trả `claim` (BE cũ) thì không chặn. */
export function holdBlock(project: PanelProps['project'], userId: string): string | null {
  if (project.claim === undefined || project.claim?.claimedBy.id === userId) return null
  return project.claim ? `${project.claim.claimedBy.name} đang giữ hồ sơ này, bạn chỉ xem được.` : 'Nhận hồ sơ trước khi duyệt, trả hoặc nhờ AI đánh giá.'
}
