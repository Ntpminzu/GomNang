import type { ProjectDetail } from '@gomnang/domain/types.ts'
import type { VerificationSubmissionHistory } from '@gomnang/domain/verification.ts'
import type { SessionUser } from '../../libs/session/index.ts'
import type { DemoMode } from '../../libs/api/demo.ts'
export type PanelProps = {
  project: ProjectDetail
  user: SessionUser | null
  mode: DemoMode
  /** Tải lại dự án; Promise xong khi dữ liệu mới đã về. */
  onChanged: () => Promise<void>
  /** Chỉ có khi verifier mở từ hàng chờ (?view=verification, SCRUM-35): các lần nộp, dùng activeSubmissionNo để chặn quyết định trên bản cũ. */
  submissions?: VerificationSubmissionHistory
  /** Danh sách mà người xác minh đã mở hồ sơ từ đó. */
  verificationReturnHref?: string
}
