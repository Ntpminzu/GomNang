import { EyeOff, Landmark } from 'lucide-react'
import type { ProjectDetail, SessionUser } from '@gomnang/domain/types.ts'
import { formatTime } from '@/libs/utils/date.ts'
import { Alert, AlertDescription, AlertTitle } from '@/presentation/components/ui/alert.tsx'

/**
 * Thông báo đầu trang chi tiết (SCRUM-21).
 * - `hidden` chỉ về tới chủ dự án và admin (người khác nhận 404), nên có là hiện.
 * - Dự án cũ thiếu tài khoản nhận tiền hoặc đơn vị chưa chuẩn bị chặn khoản tiền mới (409 PROJECT_NOT_ACCEPTING): báo chủ dự án sửa.
 */
export function ProjectNotices({ project, user }: { project: ProjectDetail; user: SessionUser | null }) {
  const isOwner = user?.id === project.coordinator.id
  const moneyNeeds = project.needs.filter((n) => n.kind === 'money')
  const moneyBlocked =
    isOwner && project.status !== 'draft' && moneyNeeds.length > 0 && (!project.payout || moneyNeeds.some((n) => n.moneyUnitReviewRequired))

  return (
    <>
      {project.hidden && (
        <Alert className="border-warning/40 bg-warning/5">
          <EyeOff aria-hidden="true" />
          <AlertTitle>Dự án đang bị ẩn khỏi trang công khai</AlertTitle>
          <AlertDescription>
            <p>
              Quản trị viên ẩn lúc {formatTime(project.hidden.at)}. Lý do: <span className="whitespace-pre-wrap">{project.hidden.reason}</span>
            </p>
            <p>Bạn vẫn đối soát được các khoản đã nhận trước đó. Người ngoài không mở được trang này.</p>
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
