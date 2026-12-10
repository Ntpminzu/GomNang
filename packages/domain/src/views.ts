import type {
  AssessmentRow,
  AuditRow,
  ContributionRow,
  ContributionStatus,
  ExpenseRow,
  FileMeta,
  Member,
  NeedItem,
  NeedRow,
  ProjectDetailData,
  ProjectRow,
  ProjectSummary,
  UpdateRow,
  UserRef,
  UserRow,
} from './types.ts'
import { isPublicProject } from './public-projects.ts'
import { readProjectAddress } from './project-address.ts'

/**
 * Ghép các dòng dữ liệu thô thành đúng hình dạng API trả về.
 *
 * Số lượng cam kết / bàn giao / xác nhận luôn được TÍNH từ bảng đóng góp, không lưu sẵn
 * thành cột riêng — nên không bao giờ có chuyện con số trên màn hình lệch với sổ đóng góp.
 */

const COUNTS_AS_COMMITTED: ReadonlySet<ContributionStatus> = new Set(['committed', 'delivered', 'confirmed'])
const COUNTS_AS_DELIVERED: ReadonlySet<ContributionStatus> = new Set(['delivered', 'confirmed'])

const sumQuantity = (rows: ContributionRow[]) => rows.reduce((total, c) => total + c.quantity, 0)
const byTime = <T>(pick: (row: T) => string) => (a: T, b: T) => pick(a).localeCompare(pick(b))

export function toNeedItems(needs: NeedRow[], contributions: ContributionRow[], confirmedMoney?: ReadonlyMap<string, number>): NeedItem[] {
  return [...needs]
    .sort((a, b) => a.position - b.position)
    .map((need) => {
      const forNeed = contributions.filter((c) => c.needItemId === need.id)
      const receivedFromBills = need.kind === 'money' ? confirmedMoney?.get(need.id) ?? 0 : 0
      return {
        id: need.id,
        label: need.label,
        unit: need.unit,
        kind: need.kind,
        targetQty: need.targetQty,
        shift: need.shift ?? null,
        moneyUnitReviewRequired: need.moneyUnitReviewRequired ?? false,
        committedQty: sumQuantity(forNeed.filter((c) => COUNTS_AS_COMMITTED.has(c.status))) + receivedFromBills,
        deliveredQty: sumQuantity(forNeed.filter((c) => COUNTS_AS_DELIVERED.has(c.status))) + receivedFromBills,
        confirmedQty: sumQuantity(forNeed.filter((c) => c.status === 'confirmed')) + receivedFromBills,
      }
    })
}

export function toSummary(project: ProjectRow, needs: NeedRow[], contributions: ContributionRow[], confirmedMoney?: ReadonlyMap<string, number>): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    beneficiaryGroup: project.beneficiaryGroup,
    location: project.location,
    address: readProjectAddress(project.wardCode, project.addressDetail),
    startDate: project.startDate,
    endDate: project.endDate,
    createdAt: project.createdAt,
    needs: toNeedItems(
      needs.filter((n) => n.projectId === project.id),
      contributions.filter((c) => c.projectId === project.id),
      confirmedMoney,
    ),
  }
}

export function toPublicSummaries(projects: readonly ProjectRow[], needs: NeedRow[], contributions: ContributionRow[],
  confirmedMoney?: ReadonlyMap<string, number>): ProjectSummary[] {
  return projects.filter(isPublicProject).map((project) => toSummary(project, needs, contributions, confirmedMoney))
}

export function toMember(user: UserRow): Member {
  return {
    id: user.id,
    name: user.displayName,
    identityVerified: user.identityVerified,
    role: user.role,
  }
}

export function userRef(users: ReadonlyMap<string, UserRow>, id: string): UserRef {
  return { id, name: users.get(id)?.displayName ?? 'Người dùng không còn tồn tại' }
}

export function latestAssessment(rows: AssessmentRow[], projectId: string) {
  const latest = rows.filter((a) => a.projectId === projectId).sort(byTime((a) => a.createdAt)).at(-1)
  if (!latest) return null
  const { projectId: _omit, ...assessment } = latest
  return assessment
}

export type DetailSource = {
  project: ProjectRow
  needs: NeedRow[]
  contributions: ContributionRow[]
  confirmedMoney?: ReadonlyMap<string, number>
  audit: AuditRow[]
  assessments: AssessmentRow[]
  updates: UpdateRow[]
  expenses: ExpenseRow[]
  /** Thông tin các chứng từ mà khoản chi của dự án tham chiếu. */
  receipts: FileMeta[]
  users: ReadonlyMap<string, UserRow>
}

export function toDetail(src: DetailSource): ProjectDetailData {
  const { project, users } = src
  const needs = src.needs.filter((n) => n.projectId === project.id)
  const contributions = src.contributions.filter((c) => c.projectId === project.id)
  const needById = new Map(needs.map((n) => [n.id, n]))

  return {
    ...toSummary(project, needs, contributions, src.confirmedMoney),
    goal: project.goal,
    coordinator: userRef(users, project.coordinatorId),
    treasurer: project.treasurerId ? userRef(users, project.treasurerId) : null,
    payout: project.payout ?? null,
    moderation: project.hiddenAt ? { hiddenAt: project.hiddenAt, reason: project.hiddenReason ?? '' } : null,
    rejectionReason: project.rejectionReason,
    report: project.report,
    dispositionPlan: project.dispositionPlan ?? null,
    payoutChangedAt: project.payoutChangedAt ?? null,
    contributions: [...contributions].sort(byTime((c) => c.createdAt)).map((c) => {
      const need = needById.get(c.needItemId)
      return {
        id: c.id,
        needItemId: c.needItemId,
        needLabel: need?.label ?? '',
        needKind: need?.kind ?? 'goods',
        unit: need?.unit ?? '',
        quantity: c.quantity,
        status: c.status,
        ...(c.source ? { source: c.source } : {}),
        contributor: userRef(users, c.contributorId),
        createdAt: c.createdAt,
      }
    }),
    auditLog: src.audit
      .filter((a) => a.projectId === project.id)
      .sort(byTime((a) => a.at))
      .map((a) => ({
        id: a.id,
        at: a.at,
        actor: userRef(users, a.actorId),
        entityType: a.entityType,
        entityId: a.entityId,
        fromState: a.fromState,
        toState: a.toState,
        reason: a.reason,
      })),
    latestAssessment: latestAssessment(src.assessments, project.id),
    updates: src.updates
      .filter((u) => u.projectId === project.id)
      .sort(byTime((u) => u.createdAt))
      .reverse()
      .map((u) => ({ id: u.id, author: userRef(users, u.authorId), body: u.body, createdAt: u.createdAt })),
    expenses: src.expenses
      .filter((e) => e.projectId === project.id)
      .sort(byTime((e) => e.createdAt))
      .map((e) => {
        const need = needById.get(e.needItemId)
        return {
          id: e.id,
          needItemId: e.needItemId,
          needLabel: need?.label ?? '',
          unit: need?.unit ?? '',
          amount: e.amount,
          description: e.description,
          receiptUrl: e.receiptUrl,
          receipt: src.receipts.find((f) => f.id === e.receiptFileId) ?? null,
          status: e.status,
          recordedBy: userRef(users, e.recordedBy),
          reviewedBy: e.reviewedBy ? userRef(users, e.reviewedBy) : null,
          reviewReason: e.reviewReason,
          createdAt: e.createdAt,
        }
      }),
  }
}

/**
 * Một dòng ngân sách của sổ thu chi = một hạng mục tiền.
 * Thu = tiền đã được người điều phối xác nhận; chi = khoản đã duyệt; số dư = thu − chi.
 * Tổng pending phục vụ hiển thị khoản cũ. BE chỉ nhận khoản chi mới khi dự án đã xử lý hết pending.
 */
export type LedgerLine = {
  needItemId: string
  label: string
  unit: string
  budget: number
  received: number
  spent: number
  pending: number
  balance: number
}

export function ledgerLines(
  needs: Pick<NeedItem, 'id' | 'label' | 'unit' | 'kind' | 'targetQty' | 'confirmedQty'>[],
  expenses: Pick<ExpenseRow, 'needItemId' | 'amount' | 'status'>[],
): LedgerLine[] {
  const total = (id: string, status: ExpenseRow['status']) =>
    expenses.filter((e) => e.needItemId === id && e.status === status).reduce((sum, e) => sum + e.amount, 0)
  return needs
    .filter((n) => n.kind === 'money')
    .map((n) => {
      const spent = total(n.id, 'approved')
      return {
        needItemId: n.id,
        label: n.label,
        unit: n.unit,
        budget: n.targetQty,
        received: n.confirmedQty,
        spent,
        pending: total(n.id, 'pending'),
        balance: n.confirmedQty - spent,
      }
    })
}
