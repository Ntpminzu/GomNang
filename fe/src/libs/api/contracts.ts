import type { ProjectListQuery, ProjectPage } from '@gomnang/domain/catalog.ts'
import type { Dashboard, Profile } from '@gomnang/domain/dashboard.ts'
import type { CancelInput, OwnerContributionInput, CommitInput, CompleteInput, Contribution, Expense, NewExpenseInput, ExpenseReviewInput, FileMeta, ProjectDetail, ProjectWriteInput, ProjectUpdate, QueueItem, ReviewInput, TransitionInput, UpdateInput } from '@gomnang/domain/types.ts'
import type { MoneyActionInput, MoneyContribution, MoneyHistoryItem, MoneyReceipt, MoneyResubmitMetadata, MoneySubmitMetadata } from '@gomnang/domain/money.ts'
import type { ChangeRequestDetail, ChangeRequestQueueItem, ChangeReviewInput, ChangeSet } from '@gomnang/domain/change-request.ts'
import type { VerificationProjectDetail, VerificationRoundInput, VerificationSubmissionHistory } from '@gomnang/domain/verification.ts'
import type { DemoMode } from './demo.ts'
import type { ReviewProjectResult, UpdateProfileInput } from '@gomnang/domain/types.ts'

type Province = { code: string; name: string }
type Ward = Province & { provinceCode: string; kind: 'ward' | 'commune' | 'special_zone' }
type LocationList<T> = { catalogVersion: string; items: readonly T[] }

export interface ApiAdapter {
  /** Danh sách công khai: tìm, lọc, sắp xếp, phân trang ở máy chủ. */
  listProjects(query?: ProjectListQuery, mode?: DemoMode): Promise<ProjectPage>
  getProject(id: string, mode?: DemoMode, options?: { signal?: AbortSignal }): Promise<ProjectDetail>
  getVerificationQueue(mode?: DemoMode): Promise<QueueItem[]>
  listProvinces(mode?: DemoMode): Promise<LocationList<Province>>
  listProvinceWards(provinceCode: string, mode?: DemoMode): Promise<LocationList<Ward>>
  createProject(input: ProjectWriteInput, mode?: DemoMode): Promise<ProjectDetail>
  updateProject(id: string, input: ProjectWriteInput, mode?: DemoMode): Promise<ProjectDetail>
  /** Xoá mềm bản nháp (Q-03); chỉ người điều phối, chỉ khi còn là bản nháp. */
  deleteProject(id: string, mode?: DemoMode): Promise<void>
  submitProject(id: string, mode?: DemoMode): Promise<ProjectDetail>
  reviewProject(id: string, input: ReviewInput, mode?: DemoMode): Promise<ReviewProjectResult>
  /** Người xác minh nhờ AI soát hồ sơ (structured output); trả dự án kèm đánh giá mới nhất. */
  requestAiAssessment(id: string, input: VerificationRoundInput, mode?: DemoMode): Promise<ProjectDetail>
  /** Màn kiểm hồ sơ của verifier (SCRUM-35): chi tiết + tên ngân hàng + các lần nộp. */
  getVerificationProject(id: string, mode?: DemoMode): Promise<VerificationProjectDetail>
  /** Các lần nộp và kết quả xử lý (SCRUM-36/37): chủ dự án và verifier có quyền. */
  getSubmissionHistory(id: string, mode?: DemoMode): Promise<VerificationSubmissionHistory>
  /** Verifier nhận hồ sơ để xử lý độc quyền (SCRUM-38/80); người khác vừa nhận → 409. */
  /** Đề nghị sửa dự án đã công khai (SCRUM-32/33, kế hoạch của An). */
  submitChangeRequest(projectId: string, input: ChangeSet, mode?: DemoMode): Promise<ChangeRequestDetail>
  getChangeRequest(projectId: string, requestId: string, mode?: DemoMode): Promise<ChangeRequestDetail>
  listChangeRequests(projectId: string, mode?: DemoMode): Promise<{ items: ChangeRequestDetail[] }>
  withdrawChangeRequest(projectId: string, requestId: string, mode?: DemoMode): Promise<ChangeRequestDetail>
  listPendingChangeRequests(mode?: DemoMode): Promise<{ items: ChangeRequestQueueItem[] }>
  reviewChangeRequest(projectId: string, requestId: string, input: ChangeReviewInput, mode?: DemoMode): Promise<ChangeRequestDetail>
  /** Khai báo khoản tiền (SCRUM-45): multipart metadata + ảnh, idempotencyKey giữ nguyên khi thử lại cùng một lần bấm. */
  submitMoney(projectId: string, metadata: MoneySubmitMetadata, image: { blob: Blob; name: string }, idempotencyKey: string, mode?: DemoMode): Promise<MoneyReceipt>
  resubmitMoney(id: string, metadata: MoneyResubmitMetadata, image: { blob: Blob; name: string }, mode?: DemoMode): Promise<MoneyContribution>
  /** Chủ dự án lưu bản ảnh đã che trước khi xác nhận (C3). */
  getOwnerContributionProof(id: string, mode?: DemoMode): Promise<Blob>
  actOnMoney(id: string, input: MoneyActionInput, mode?: DemoMode): Promise<MoneyContribution>
  /** Hàng chờ đối soát của chủ dự án: Chờ xác nhận + Cần bổ sung, cũ nhất trước. */
  listProjectMoney(projectId: string, mode?: DemoMode): Promise<MoneyContribution[]>
  /** Khoản tiền của chính mình (trang Việc của tôi). */
  listMyMoney(mode?: DemoMode): Promise<MoneyContribution[]>
  getMoneyHistory(projectId: string, mode?: DemoMode): Promise<MoneyHistoryItem[]>
  startProject(id: string, mode?: DemoMode): Promise<ProjectDetail>
  completeProject(id: string, input: CompleteInput, mode?: DemoMode): Promise<ProjectDetail>
  cancelProject(id: string, input: CancelInput, mode?: DemoMode): Promise<ProjectDetail>
  recordOwnContribution(id: string, input: OwnerContributionInput, proof: Blob | null, mode?: DemoMode): Promise<Contribution>
  commitContribution(id: string, input: CommitInput, mode?: DemoMode): Promise<Contribution>
  transitionContribution(id: string, input: TransitionInput, mode?: DemoMode): Promise<Contribution>
  postUpdate(projectId: string, input: UpdateInput, mode?: DemoMode): Promise<ProjectUpdate>
  recordExpense(projectId: string, input: NewExpenseInput, mode?: DemoMode): Promise<Expense>
  reviewExpense(id: string, input: ExpenseReviewInput, mode?: DemoMode): Promise<Expense>
  /** Chủ dự án tải chứng từ (ảnh/PDF ≤ 3 MB) trước khi ghi khoản chi. */
  uploadReceipt(projectId: string, file: Blob, name: string, mode?: DemoMode): Promise<FileMeta>
  /** Nội dung chứng từ theo quyền xem; dùng để xem trước trong trang. */
  getFile(id: string, mode?: DemoMode): Promise<Blob>
  getMyDashboard(mode?: DemoMode): Promise<Dashboard>
  getProfile(id: string, mode?: DemoMode): Promise<Profile>
  /** Người dùng sửa tên hiển thị và giới thiệu của chính mình (TK-05). */
  updateMyProfile(input: UpdateProfileInput, mode?: DemoMode): Promise<Profile>
}
