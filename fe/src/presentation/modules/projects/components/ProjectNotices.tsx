import { EyeOff, Landmark, RefreshCw } from 'lucide-react'
import { PAYOUT_CHANGE_BANNER_DAYS } from '@gomnang/domain/change-request.ts'
import type { ProjectDetail, SessionUser } from '@gomnang/domain/types.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { formatDate } from '@/libs/utils/project.ts'
import { Alert, AlertDescription, AlertTitle } from '@/presentation/components/ui/alert.tsx'

/**
 * Thông báo đầu trang chi tiết (SCRUM-21).
 * - Dự án bị admin ẩn: chỉ chủ dự án và admin mở được (người khác nhận 404); quyền lấy từ `permissions.view.moderation`.
 * - Dự án cũ thiếu tài khoản nhận tiền hoặc đơn vị chưa chuẩn bị chặn khoản tiền mới (409 PROJECT_NOT_ACCEPTING): báo chủ dự án sửa.
 */
export function ProjectNotices({ project, user }: { project: ProjectDetail; user: SessionUser | null }) {
  const isOwner = user?.id === project.coordinator.id
  const moneyNeeds = project.needs.filter((n) => n.kind === 'money')
  const moneyBlocked =
    isOwner && project.status !== 'draft' && moneyNeeds.length > 0 && (!project.payout || moneyNeeds.some((n) => n.moneyUnitReviewRequired))

  // DA-13: đổi tài khoản nhận tiền qua đề nghị sửa đã duyệt thì báo công khai trong 30 ngày.
  const changedAt = project.payoutChangedAt ? Date.parse(project.payoutChangedAt) : Number.NaN
  const payoutJustChanged = Date.now() - changedAt < PAYOUT_CHANGE_BANNER_DAYS * 86_400_000

  return (
    <>
      {payoutJustChanged && (
        <Alert className="border-warning/40 bg-warning/5">
          <RefreshCw aria-hidden="true" />
          <AlertTitle>Tài khoản nhận tiền đã đổi ngày {formatDate(project.payoutChangedAt!.slice(0, 10))}</AlertTitle>
          <AlertDescription>Người xác minh đã duyệt thay đổi. Chuyển khoản theo thông tin mới nhất trên trang này.</AlertDescription>
        </Alert>
      )}
      {project.permissions.view.moderation && project.moderation && (
        <Alert variant="destructive" className="border-destructive/40 bg-destructive/5">
          <EyeOff aria-hidden="true" />
          <AlertTitle>Dự án đang bị ẩn khỏi trang công khai</AlertTitle>
          <AlertDescription>
            <p>
              Quản trị viên ẩn lúc {formatTime(project.moderation.hiddenAt)}. Lý do: <span className="whitespace-pre-wrap">{project.moderation.reason}</span>
            </p>
            <p>Bạn vẫn đối soát được các khoản đã nhận trước đó. Người ngoài không mở được trang này.</p>
            <p>
              Nếu cho rằng đây là nhầm lẫn, hãy liên hệ quản trị viên GOM NẮNG, nêu mã dự án{' '}
              <span className="font-mono break-all">{project.id}</span> và bổ sung giấy tờ làm rõ lý do trên.
            </p>
          </AlertDescription>
        </Alert>
      )}
      {moneyBlocked && (
        <Alert className="border-warning/40 bg-warning/5">
          <Landmark aria-hidden="true" />
          <AlertTitle>Dự án đang tạm ngừng nhận tiền</AlertTitle>
          <AlertDescription>
            {project.payout
              ? 'Một số hạng mục tiền chưa ghi theo VND. Liên hệ người xác minh để chuẩn hoá trước khi nhận khoản mới.'
              : 'Dự án chưa có tài khoản nhận tiền. Liên hệ người xác minh để bổ sung trước khi nhận khoản mới.'}
          </AlertDescription>
        </Alert>
      )}
    </>
  )
}
