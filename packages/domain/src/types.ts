/**
 * Hợp đồng dữ liệu dùng chung giữa backend (`be`) và frontend (`fe`).
 * Đổi một kiểu ở đây thì cả hai phía cùng báo lỗi biên dịch — đó chính là mục đích.
 * Mô tả đầy đủ từng endpoint: docs/api-contract.md
 */

export const PROJECT_STATUSES = ['draft', 'pending_verification', 'published', 'in_progress', 'completed', 'cancelled'] as const
export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

/** Trạng thái mà người ngoài dự án được xem. Bản nháp và dự án chờ xác minh thì không. */
export const PUBLIC_PROJECT_STATUSES: readonly ProjectStatus[] = ['published', 'in_progress', 'completed', 'cancelled']

/** Trạng thái dự án còn nhận đóng góp. */
export const ACCEPTING_STATUSES: readonly ProjectStatus[] = ['published', 'in_progress']

/** 5 hình thức đóng góp theo đặc tả bài toán §2.2. */
export const NEED_KINDS = ['money', 'goods', 'labor', 'skill', 'venue'] as const
export type NeedKind = (typeof NEED_KINDS)[number]

/** Chuỗi trạng thái đóng góp theo đặc tả §A2. `proposed` chưa có endpoint nào tạo ra ở tuần 4. */
export const CONTRIBUTION_STATUSES = ['proposed', 'committed', 'delivered', 'confirmed', 'cancelled'] as const
export type ContributionStatus = (typeof CONTRIBUTION_STATUSES)[number]

export const VERDICTS = ['PASS', 'NEEDS_INFO', 'FLAG'] as const
export type Verdict = (typeof VERDICTS)[number]

/** Khoản chi trong sổ thu chi: chủ dự án ghi và có hiệu lực ngay; khoản cũ còn chờ do người điều phối duyệt. */
export const EXPENSE_STATUSES = ['pending', 'approved', 'rejected'] as const
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number]

export type AuditEntityType = 'project' | 'contribution' | 'expense'

// ---------------------------------------------------------------------------
// Dòng dữ liệu thô — đúng hình dạng một dòng trong bảng.
// Backend đọc từ PostgreSQL, mock của frontend giữ trong localStorage.
// ---------------------------------------------------------------------------

export const ROLES = ['user', 'admin', 'verifier'] as const
export type Role = (typeof ROLES)[number]

export type UpdateProfileInput = { displayName?: string; bio?: string }

export type UserRow = {
  id: string
  email: string
  displayName: string
  phone?: string | null
  bio?: string
  identityVerified: boolean
  role: Role
}

export type ProjectRow = {
  id: string
  name: string
  goal: string
  beneficiaryGroup: string
  location: string
  wardCode?: string | null
  addressDetail?: string | null
  startDate: string
  endDate: string
  status: ProjectStatus
  coordinatorId: string
  treasurerId: string | null
  hiddenAt?: string | null
  hiddenBy?: string | null
  hiddenReason?: string | null
  /** Cờ xóa mềm nội bộ; optional cho dữ liệu mock cũ. Không đưa vào public DTO. */
  deletedAt?: string | null
  /** Optional để đọc được dữ liệu mock cũ. */
  payout?: PayoutInput | null
  rejectionReason: string | null
  /** Phương án xử lý tiền/hiện vật khi huỷ (SCRUM-30), công khai. Optional cho dữ liệu cũ. */
  dispositionPlan?: string | null
  /** Lần đổi tài khoản nhận tiền gần nhất qua đề nghị sửa đã duyệt (SCRUM-32). */
  payoutChangedAt?: string | null
  /** Báo cáo tổng kết, có khi dự án hoàn thành. */
  report: string | null
  createdAt: string
}

/** Ca tình nguyện (kiểu SignUpGenius) cho nhu cầu công sức / kỹ năng: ngày, khung giờ HH:MM, điểm tập kết. */
export type Shift = { date: string; start: string; end: string; place: string }

export type NeedRow = {
  id: string
  projectId: string
  label: string
  unit: string
  kind: NeedKind
  targetQty: number
  position: number
  shift: Shift | null
  moneyUnitReviewRequired?: boolean
}

export type ContributionRow = {
  source?: 'owner_declared'
  id: string
  projectId: string
  needItemId: string
  contributorId: string
  quantity: number
  status: ContributionStatus
  createdAt: string
}

export type AuditRow = {
  id: string
  projectId: string
  entityType: AuditEntityType
  entityId: string
  fromState: string | null
  toState: string
  actorId: string
  reason: string | null
  at: string
}

/** Tin cập nhật tiến độ do nhóm dự án đăng (kiểu "Kabar terbaru" của Kitabisa). */
export type UpdateRow = {
  id: string
  projectId: string
  authorId: string
  body: string
  createdAt: string
}

/** Một khoản chi, luôn gắn với một hạng mục tiền của dự án — hạng mục đó là "dòng ngân sách". */
export type ExpenseRow = {
  id: string
  projectId: string
  needItemId: string
  amount: number
  description: string
  receiptUrl: string | null
  /** Chứng từ tải lên (US-5); `receiptUrl` giữ cho khoản chi cũ chỉ có link. */
  receiptFileId: string | null
  status: ExpenseStatus
  recordedBy: string
  reviewedBy: string | null
  reviewReason: string | null
  createdAt: string
}

export type AssessmentSignal = { code: string; field: string | null; message: string }
export type SimilarProject = { id: string; name: string; similarity: number }

export type AssessmentRow = {
  id: string
  projectId: string
  source: 'rules' | 'ai'
  verdict: Verdict
  signals: AssessmentSignal[]
  similarProjects: SimilarProject[]
  createdAt: string
  /** Chỉ có ở đánh giá do AI tạo: model, prompt, thời gian, token và chi phí của lần gọi đó. */
  ai?: AiRunInfo | null
}

export type AiRunInfo = {
  provider: string
  model: string
  promptVersion: string
  attempts: number
  latencyMs: number
  inputTokens: number
  outputTokens: number
  costUsd: number
}

// ---------------------------------------------------------------------------
// Hình dạng API trả về.
// ---------------------------------------------------------------------------

export type UserRef = { id: string; name: string }

/** Không có email: danh sách thành viên hiện cho mọi người đã đăng nhập, email là dữ liệu cá nhân. */
export type Member = {
  id: string
  name: string
  identityVerified: boolean
  role: Role
}

/** Chỉ trả cho chủ phiên; không đưa trạng thái đăng nhập vào DTO hồ sơ công khai. */
export type SessionUser = Member & { email: string }
export type LoginResult = { token: string; user: SessionUser }
export type VerifierAccount = { id: string; name: string; email: string; createdAt: string }

export type NeedItem = {
  moneyUnitReviewRequired?: boolean
  id: string
  label: string
  unit: string
  kind: NeedKind
  targetQty: number
  /** Tổng các đóng góp đã cam kết, đã bàn giao hoặc đã xác nhận. */
  committedQty: number
  /** Tổng các đóng góp đã bàn giao hoặc đã xác nhận. Bàn giao là lời người đóng góp tự báo. */
  deliveredQty: number
  /** Tổng các đóng góp đã được người khác xác nhận — con số duy nhất nên tin khi báo cáo. */
  confirmedQty: number
  shift: Shift | null
}

export type ProjectSummary = {
  id: string
  name: string
  status: ProjectStatus
  beneficiaryGroup: string
  location: string
  address?: import('./project-address.ts').ProjectAddressView | null
  startDate: string
  endDate: string
  createdAt: string
  needs: NeedItem[]
}

export type ChatTurn = { role: 'user' | 'assistant'; content: string }
export type ChatModelInfo = { name: string; available: boolean }
export type ChatRequest = { message: string; history?: ChatTurn[] }
export type ChatSource = { citation: string; id: string; title: string; url: string; excerpt: string }
export type ChatStatus = 'answered' | 'refused' | 'clarification' | 'failed'
export type ChatGuardReason = 'PROMPT_INJECTION' | 'PRIVATE_DATA_REQUEST' | 'OUT_OF_SCOPE' | 'SECRET_INPUT'
export type ChatReply = {
  reply: string
  sources: ChatSource[]
  generatedByModel: boolean
  status: Exclude<ChatStatus, 'failed'>
  reasonCode: 'GREETING' | 'RAG_ANSWERED' | 'NO_EVIDENCE' | 'MODEL_REFUSED' | ChatGuardReason | 'UNSAFE_SOURCES' | 'AMBIGUOUS_REQUEST'
  promptVersion: string
}

export type Contribution = {
  source?: 'owner_declared'
  id: string
  needItemId: string
  needLabel: string
  needKind: NeedKind
  unit: string
  quantity: number
  status: ContributionStatus
  contributor: UserRef
  createdAt: string
}

export type AuditEntry = {
  id: string
  at: string
  actor: UserRef
  entityType: AuditEntityType
  entityId: string
  fromState: string | null
  toState: string
  reason: string | null
}

export type ProjectUpdate = { id: string; author: UserRef; body: string; createdAt: string }

export type Expense = {
  id: string
  needItemId: string
  needLabel: string
  unit: string
  amount: number
  description: string
  receiptUrl: string | null
  receipt: FileMeta | null
  status: ExpenseStatus
  recordedBy: UserRef
  reviewedBy: UserRef | null
  reviewReason: string | null
  createdAt: string
}

export type Assessment = Omit<AssessmentRow, 'projectId'>

/** Dữ liệu nội bộ chưa lọc theo viewer; không trả trực tiếp qua HTTP. */
export type ProjectDetailData = ProjectSummary & {
  moneyContributionNeedIds?: string[]
  pendingMoneyContributionCount?: number
  moderation?: import('./admin.ts').Moderation | null
  payout: PayoutInput | null
  goal: string
  coordinator: UserRef
  treasurer: UserRef | null
  rejectionReason: string | null
  report: string | null
  /** Công khai cùng lý do huỷ (SCRUM-30). Optional đến khi BE trả trường này. */
  dispositionPlan?: string | null
  /** Lần đổi tài khoản nhận tiền gần nhất qua đề nghị sửa đã duyệt; công khai để hiện banner 30 ngày. */
  payoutChangedAt?: string | null
  /** Hướng dẫn chuyển khoản theo người xem (SCRUM-43); null kèm lý do. Optional đến khi BE trả. */
  transferInstructions?: import('./money.ts').TransferInstructions | null
  transferUnavailableReason?: import('./money.ts').TransferUnavailableReason | null
  contributions: Contribution[]
  auditLog: AuditEntry[]
  latestAssessment: Assessment | null
  /** Mới nhất ở trên. */
  updates: ProjectUpdate[]
  /** Cũ nhất ở trên, như sổ sách. */
  expenses: Expense[]
}
export type ProjectDetail = ProjectDetailData & { permissions: import('./project-permissions.ts').ProjectDetailPermissions }
/** Sau trả hồ sơ, verifier không được đọc bản nháp mới. */
export type ReviewProjectResult = ProjectDetail | { id: string; status: 'draft'; accessLost: true }

export type QueueItem = ProjectSummary & {
  coordinator: UserRef
  latestAssessment: Assessment | null
}

// ---------------------------------------------------------------------------
// Dữ liệu gửi lên.
// ---------------------------------------------------------------------------

/** targetQty là số nguyên dương, tối đa 10 triệu VND cho tiền hoặc Number.MAX_SAFE_INTEGER cho loại khác. */
export type NeedItemInput = { label: string; unit: string; kind: NeedKind; targetQty: number; shift?: Shift | null }

/** Nhu cầu nào được gắn ca làm việc. */
export const SHIFT_KINDS: readonly NeedKind[] = ['labor', 'skill']

export type PayoutInput = { bankCode: string; accountName: string; accountNumber: string }

export type ProjectInput = {
  name: string
  /** Mục tiêu có 1–2.000 ký tự sau trim. */
  goal: string
  beneficiaryGroup: string
  location: string
  address?: import('./project-address.ts').ProjectAddressView | null
  startDate: string
  endDate: string
  /** Field cũ, không dùng để chọn thủ quỹ cho bản nháp. */
  treasurerId?: string | null
  payout?: PayoutInput | null
  needItems: NeedItemInput[]
}

export type ProjectWriteInput = Omit<ProjectInput, 'location' | 'address'> & {
  address: import('./project-address.ts').ProjectAddressInput
}

export type ReviewInput = import('./verification.ts').VerificationRoundInput & {
  decision: import('./verification.ts').VerificationDecision['decision']
  reason?: string
}
export type OwnerContributionInput = {
  needItemId: string
  quantity: number
  idempotencyKey: string
}
export type CommitInput = { needItemId: string; quantity: number }
export type TransitionTarget = 'delivered' | 'confirmed' | 'cancelled'
/** `note`: ghi chú khi bàn giao hoặc lý do huỷ — lưu vào sổ ghi vết. */
export type TransitionInput = { to: TransitionTarget; note?: string }
export type CompleteInput = { report: string }
/** dispositionPlan (SCRUM-30/31): bắt buộc khi đã có khoản được xác nhận, xem cancellation.ts. */
export type CancelInput = { reason: string; dispositionPlan?: string }
export type UpdateInput = { body: string }
export type ExpenseInput = { needItemId: string; amount: number; description: string; receiptUrl?: string; receiptFileId?: string }
/** Input đã kiểm của luồng ghi chi có hiệu lực ngay. */
export type NewExpenseInput = Pick<ExpenseInput, 'needItemId' | 'amount' | 'description'> & { receiptFileId: string }
/** Thông tin file đã tải lên, không kèm nội dung. Nội dung lấy qua GET /api/files/:id theo quyền. */
export type FileMeta = { id: string; name: string; mime: string; size: number }
export type ExpenseReviewInput = { decision: 'approve' | 'reject'; reason?: string }

export type ApiErrorBody = {
  error: { code: string; message: string; details?: Record<string, string> }
}

// ---------------------------------------------------------------------------
// Nhãn tiếng Việt.
// ---------------------------------------------------------------------------

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  draft: 'Bản nháp',
  pending_verification: 'Chờ xác minh',
  published: 'Đang kêu gọi',
  in_progress: 'Đang thực hiện',
  completed: 'Đã hoàn thành',
  cancelled: 'Đã huỷ',
}

export const NEED_KIND_LABEL: Record<NeedKind, string> = {
  money: 'Tiền',
  goods: 'Vật phẩm',
  labor: 'Công sức',
  skill: 'Kỹ năng',
  venue: 'Phương tiện / địa điểm',
}

export const CONTRIBUTION_STATUS_LABEL: Record<ContributionStatus, string> = {
  proposed: 'Đề xuất',
  committed: 'Đã cam kết',
  delivered: 'Đã bàn giao',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã huỷ',
}

export const EXPENSE_STATUS_LABEL: Record<ExpenseStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Bị từ chối',
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  PASS: 'Đạt',
  NEEDS_INFO: 'Cần bổ sung thông tin',
  FLAG: 'Cần xem kỹ',
}

/** Đổi mã trạng thái trong sổ ghi vết sang chữ đọc được. */
export function stateLabel(entityType: AuditEntityType, state: string): string {
  const table: Record<string, string> =
    entityType === 'project' ? {
      ...STATUS_LABEL,
      change_pending: 'Đề nghị sửa đang chờ',
      change_approved: 'Đề nghị sửa đã duyệt',
      change_rejected: 'Đề nghị sửa bị trả',
      change_withdrawn: 'Đề nghị sửa đã rút',
    } : entityType === 'expense' ? EXPENSE_STATUS_LABEL : CONTRIBUTION_STATUS_LABEL
  return table[state] ?? state
}
