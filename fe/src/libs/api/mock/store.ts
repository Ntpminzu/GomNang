import type { ChangeRequestDetail } from '@gomnang/domain/change-request.ts'
import { suggestedContent } from '@gomnang/domain/money.ts'
import { findBank } from '@gomnang/domain/banks.ts'
import { moneyTransferEligibility } from '@gomnang/domain/money-transfer.ts'
import type { MoneyRow } from './money.ts'
import { assessProject, redactAssessmentReferences } from '@gomnang/domain/assess.ts'
import { projectDetailForViewer } from '@gomnang/domain/project-visibility.ts'
import {
  DEMO_ASSESSMENTS,
  DEMO_AUDIT,
  DEMO_CONTRIBUTIONS,
  DEMO_EXPENSES,
  DEMO_NEEDS,
  DEMO_PROJECTS,
  DEMO_UPDATES,
  DEMO_USERS,
} from '@gomnang/domain/demo-data.ts'
import {
  canCommit,
  canEditProject,
  canReviewProject,
  canSubmitProject,
  canTransitionContribution,
  canViewProject,
  type RuleResult,
} from '@gomnang/domain/rules.ts'
import {
  PUBLIC_PROJECT_STATUSES,
  type AssessmentRow,
  type AuditRow,
  type CommitInput,
  type Contribution,
  type ContributionRow,
  type ExpenseRow,
  type FileMeta,
  type Member,
  type NeedRow,
  type ProjectDetail,
  type ProjectInput,
  type ProjectRow,
  type ProjectStatus,
  type ProjectSummary,
  type QueueItem,
  type ReviewInput,
  type UpdateRow,
  type TransitionTarget,
  type UserRow,
} from '@gomnang/domain/types.ts'
import { MAX_GOAL_LENGTH, todayInVietnam, validateProject } from '@gomnang/domain/validate-project.ts'
import { ADDRESS_DETAIL_MAX, normalizeProjectAddress, PROVINCE_CODE, readProjectAddress, WARD_CODE, type ProjectAddressInput } from '@gomnang/domain/project-address.ts'
import type { VerificationSubmissionSnapshot } from '@gomnang/domain/verification.ts'
import { latestAssessment, toDetail, toMember, toNeedItems, toSummary, userRef } from '@gomnang/domain/views.ts'
import { getSessionUser } from './session.ts'


import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
export type Store = {
  users: UserRow[]
  projects: ProjectRow[]
  needs: NeedRow[]
  contributions: ContributionRow[]
  audit: AuditRow[]
  assessments: AssessmentRow[]
  updates: UpdateRow[]
  expenses: ExpenseRow[]
  /** Đề nghị sửa dự án công khai (SCRUM-32/33). Optional để đọc được dữ liệu mock cũ. */
  changeRequests?: ChangeRequestDetail[]
  submissionSnapshots?: Record<string, { schemaVersion: number; snapshot: VerificationSubmissionSnapshot }>
  /** Khoản tiền khai báo kèm ảnh (SCRUM-45…51). Optional để đọc được dữ liệu mock cũ. */
  money?: MoneyRow[]
  ownerDeclarations?: { projectId: string; actorId: string; key: string; contributionId: string; digest: string | null }[]
}

// v3: thêm bảng tin, sổ chi, ca tình nguyện — đổi khoá để dữ liệu cũ (thiếu các trường này) không làm vỡ trang.
export const STORE_KEY = 'gomnang.mockdb.v3'
export const settings = { delayMs: 400, slowDelayMs: 2500, today: null as string | null }

/** Chỉ dùng trong test: bỏ độ trễ giả và cố định ngày hôm nay. */
export function configureMock(options: { delayMs?: number; slowDelayMs?: number; today?: string }) {
  Object.assign(settings, options)
}

export const seedStore = (): Store =>
  structuredClone({
    users: DEMO_USERS,
    projects: DEMO_PROJECTS,
    needs: DEMO_NEEDS,
    contributions: DEMO_CONTRIBUTIONS,
    audit: DEMO_AUDIT,
    assessments: DEMO_ASSESSMENTS,
    updates: DEMO_UPDATES,
    expenses: DEMO_EXPENSES,
  })

/** Bản sao trong RAM, dùng khi trình duyệt chặn localStorage. */
let memoryStore: Store | null = null

export function readStore(): Store {
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Omit<Store, 'users'> & { users: Array<UserRow & { verified?: boolean; isVerifier?: boolean }> }
      if (Array.isArray(saved.users) && saved.users.some((u) => 'verified' in u || 'isVerifier' in u)) {
        saved.users = saved.users.map(({ verified, isVerifier, ...user }) => ({
          ...user, identityVerified: user.identityVerified ?? verified === true,
          role: user.role ?? (isVerifier ? 'verifier' : 'user'),
        }))
        writeStore(saved) // Upgrade only user fields; preserve projects and history.
      }
      return saved
    }
  } catch {
    // Dữ liệu hỏng hoặc bị chặn: dùng bản trong RAM, không có thì nạp lại dữ liệu mẫu.
  }
  return memoryStore ? structuredClone(memoryStore) : seedStore()
}

export function writeStore(store: Store) {
  memoryStore = store
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(store))
  } catch {
    // Không ghi được localStorage thì dữ liệu chỉ sống tới lần tải lại trang.
  }
}

// ponytail: keep demo proof bytes until reload; use the real API for durable storage.
export const mockExpenseReceipts = new Map<string, { projectId: string; uploadedBy: string; meta: FileMeta; blob: Blob }>()

export function resetMockData() {
  mockExpenseReceipts.clear()
  memoryStore = null
  try {
    globalThis.localStorage?.removeItem(STORE_KEY)
  } catch {
    // Không có gì để xoá.
  }
}

// ---------------------------------------------------------------------------
// Tiện ích dùng chung cho các "endpoint" giả.
// ---------------------------------------------------------------------------

export async function network(mode: DemoMode) {
  const ms = mode === 'slow' ? settings.slowDelayMs : settings.delayMs
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))
  if (mode === 'error') {
    throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
  }
}

export const today = () => settings.today ?? todayInVietnam()
export const now = () => new Date().toISOString()
export const ACTIVE_STATUSES: readonly ProjectStatus[] = ['pending_verification', 'published', 'in_progress']

/** Giống bảng đổi mã ở middleware xử lý lỗi của backend. */
export const STATUS_BY_KIND = { forbidden: 403, conflict: 409, invalid: 422 } as const

export function ensure(result: RuleResult) {
  if (!result.ok) throw new ApiError(STATUS_BY_KIND[result.kind], result.code, result.message)
}

export const projectNotFound = () => new ApiError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')

export function currentUser(store: Store): UserRow | null {
  const session = getSessionUser()
  return session ? (store.users.find((u) => u.id === session.id) ?? null) : null
}

export function requireUser(store: Store): UserRow {
  const user = currentUser(store)
  if (!user) throw new ApiError(401, 'AUTH_REQUIRED', 'Cần đăng nhập để thực hiện thao tác này.')
  return user
}

export const usersMap = (store: Store) => new Map(store.users.map((u) => [u.id, u]))

export function mockPendingMoneyCounts(store: Store) {
  const counts = new Map<string, number>()
  for (const row of store.money ?? []) {
    if (row.status === 'submitted' || row.status === 'needs_info') counts.set(row.projectId, (counts.get(row.projectId) ?? 0) + 1)
  }
  return counts
}

export function detailOf(store: Store, project: ProjectRow): ProjectDetail {
  const user = currentUser(store)
  const visibleReferenceIds = new Set(store.projects.filter((p) => !p.hiddenAt && canViewProject(p, user)).map((p) => p.id))
  const detail = toDetail({
    project,
    needs: store.needs,
    contributions: store.contributions,
    audit: store.audit,
    assessments: store.assessments.map((row) => redactAssessmentReferences(row, visibleReferenceIds)),
    updates: store.updates,
    expenses: store.expenses,
    receipts: [...mockExpenseReceipts.values()].filter((file) => file.projectId === project.id).map((file) => file.meta),
    users: usersMap(store),
  })
  if (user?.id === project.coordinatorId) {
    const pending = mockPendingMoneyCounts(store).get(project.id)
    if (pending) detail.pendingMoneyContributionCount = pending
  }
  const visible = projectDetailForViewer(detail, user)
  if (!visible) throw projectNotFound()
  // SCRUM-43: hướng dẫn chuyển khoản khi dự án có nhu cầu tiền và đang nhận; không thì kèm lý do.
  const { reason, needItemIds } = moneyTransferEligibility(visible, user)
  const payout = project.payout
  visible.transferInstructions =
    reason || !payout || !user ? null : { ...payout, bankName: findBank(payout.bankCode)?.name ?? payout.bankCode, eligibleNeedItemIds: needItemIds, suggestedContent: suggestedContent(project.id, user.id) }
  visible.transferUnavailableReason = reason ?? (payout ? null : 'PAYOUT_NOT_VERIFIED')
  visible.moneyContributionNeedIds = needItemIds
  return visible
}

/** Không có quyền xem thì báo không tồn tại — giống backend, không để lộ là dự án có thật. */
export function findVisibleProject(store: Store, id: string, user: UserRow | null): ProjectRow {
  const project = store.projects.find((p) => p.id === id)
  if (!project || !canViewProject(project, user)) throw projectNotFound()
  return project
}

export function appendAudit(store: Store, entry: Omit<AuditRow, 'id' | 'at'>) {
  const row = { ...entry, id: crypto.randomUUID(), at: now() }
  store.audit.push(row)
  return row
}

export function requireProjectAddress(address: ProjectAddressInput) {
  if (!address || typeof address !== 'object' || Array.isArray(address))
    throw new ApiError(400, 'BAD_REQUEST', 'Dữ liệu không hợp lệ.', { address: 'Hãy nhập địa chỉ dự án.' })
  const errors: Record<string, string> = {}
  if (typeof address.provinceCode !== 'string' || !PROVINCE_CODE.test(address.provinceCode))
    errors['address.provinceCode'] = 'Mã tỉnh/thành phố phải có 2 chữ số.'
  if (typeof address.wardCode !== 'string' || !WARD_CODE.test(address.wardCode))
    errors['address.wardCode'] = 'Mã phường/xã phải có 5 chữ số.'
  if (typeof address.detail !== 'string' || !address.detail.trim() || address.detail.trim().length > ADDRESS_DETAIL_MAX)
    errors['address.detail'] = 'Địa chỉ chi tiết phải có từ 1 đến 200 ký tự.'
  if (Object.keys(errors).length) throw new ApiError(400, 'BAD_REQUEST', 'Dữ liệu không hợp lệ.', errors)
  const result = normalizeProjectAddress(address)
  if (!result.ok) throw new ApiError(422, 'VALIDATION_FAILED', 'Địa chỉ dự án chưa hợp lệ.', result.errors)
  return result
}

/** Backend cắt khoảng trắng thừa ở mọi chuỗi trước khi kiểm; mock làm y hệt. */
export function normalizeInput(input: ProjectInput): ProjectInput {
  const goal = input.goal.trim()
  if (goal.length > MAX_GOAL_LENGTH)
    throw new ApiError(400, 'BAD_REQUEST', 'Dữ liệu không hợp lệ.', { goal: 'Mục tiêu tối đa 2.000 ký tự.' })
  return {
    ...input,
    name: input.name.trim(),
    goal,
    beneficiaryGroup: input.beneficiaryGroup.trim(),
    location: input.location.trim(),
    treasurerId: input.treasurerId || null,
    payout: input.needItems.some((n) => n.kind === 'money') && input.payout ? {
      bankCode: input.payout.bankCode.trim(),
      accountName: input.payout.accountName.trim(),
      accountNumber: input.payout.accountNumber.trim(),
    } : null,
    needItems: input.needItems.map((n) => ({ ...n, label: n.label.trim(), unit: n.kind === 'money' ? 'VND' : n.unit.trim() })),
  }
}

export const content = (source: Omit<ProjectInput, 'needItems'>) => ({
  name: source.name,
  goal: source.goal,
  beneficiaryGroup: source.beneficiaryGroup,
  location: source.location,
  startDate: source.startDate,
  endDate: source.endDate,
  treasurerId: source.treasurerId ?? null,
  payout: source.payout ?? null,
})

export function submissionSnapshot(store: Store, project: ProjectRow, includeAddress: boolean): VerificationSubmissionSnapshot {
  return {
    ...content(project),
    ...(includeAddress ? { address: readProjectAddress(project.wardCode, project.addressDetail) } : {}),
    bankName: project.payout ? (findBank(project.payout.bankCode)?.name ?? null) : null,
    needItems: store.needs.filter((need) => need.projectId === project.id)
      .sort((a, b) => a.position - b.position)
      .map(({ id, position, label, unit, kind, targetQty, shift }) => ({ id, position, label, unit, kind, targetQty, shift: shift ?? null })),
  }
}

/** Giữ bản gần nhất còn đọc được của các lượt mock cũ trước khi dự án bị sửa. */
export function preserveLegacySubmissionSnapshots(store: Store, project: ProjectRow) {
  const snapshots = store.submissionSnapshots ??= {}
  for (const step of store.audit) {
    if (step.projectId === project.id && step.entityType === 'project' && step.toState === 'pending_verification' && !snapshots[step.id])
      snapshots[step.id] = { schemaVersion: 1, snapshot: submissionSnapshot(store, project, false) }
  }
}

export function checkProjectRules(store: Store, input: ProjectInput, coordinatorId: string) {
  const treasurer = input.treasurerId ? store.users.find((u) => u.id === input.treasurerId) : undefined
  const errors = validateProject(input, {
    today: today(),
    coordinatorId,
    treasurerIdentityVerified: input.treasurerId ? treasurer?.identityVerified === true : undefined,
  })
  if (Object.keys(errors).length > 0) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Dữ liệu dự án chưa hợp lệ.', errors)
  }
}

export function replaceNeeds(store: Store, projectId: string, items: ProjectInput['needItems']) {
  store.needs = store.needs.filter((n) => n.projectId !== projectId)
  items.forEach((item, position) => store.needs.push({ id: crypto.randomUUID(), projectId, position, ...item, shift: item.shift ?? null }))
}
