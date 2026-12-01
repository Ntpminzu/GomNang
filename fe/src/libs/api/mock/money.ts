import {
  ANONYMOUS_DONOR,
  MAX_RESUBMITS,
  OVER_RESUBMIT_REASON,
  PROOF_MAX_BYTES,
  PROOF_TYPES,
  canWithdrawMoney,
  type MoneyActionInput,
  type MoneyContribution,
  type MoneyHistoryItem,
  type MoneyProof,
  type MoneyResubmitInput,
  type MoneyStatus,
  type MoneySubmitInput,
} from '@gomnang/domain/money.ts'
import { ACCEPTING_STATUSES, type FileMeta, type ProjectRow } from '@gomnang/domain/types.ts'
import { userRef } from '@gomnang/domain/views.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { appendAudit, findVisibleProject, network, now, projectNotFound, readStore, requireUser, usersMap, writeStore, type Store } from './store.ts'

/** Hàng lưu trong mock store; BE sẽ có bảng money_contributions + contribution_proofs (SCRUM-45). */
export type MoneyRow = {
  id: string
  projectId: string
  needItemId: string
  contributorId: string
  amount: number
  anonymous: boolean
  status: MoneyStatus
  reason: string | null
  proofs: (MoneyProof & { sha256: string })[]
  createdAt: string
  decidedAt: string | null
  publicImage: FileMeta | null
}

/**
 * shortcut: ảnh chỉ giữ trong bộ nhớ trình duyệt (mất khi tải lại trang); dữ liệu khoản vẫn ở localStorage.
 * Đủ để demo luồng; bản thật lưu ở PostgreSQL như chứng từ chi.
 */
const files = new Map<string, { meta: FileMeta; blob: Blob; sha256: string; ownerId: string }>()
export const mockMoneyFile = (id: string) => files.get(id)?.blob

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function storeImage(blob: Blob, name: string, ownerId: string): Promise<FileMeta> {
  if (blob.size === 0) throw new ApiError(400, 'EMPTY_FILE', 'Ảnh rỗng.')
  if (blob.size > PROOF_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 3 MB.')
  if (!(PROOF_TYPES as readonly string[]).includes(blob.type)) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Chỉ nhận ảnh JPG, PNG hoặc WebP.')
  const meta: FileMeta = { id: crypto.randomUUID(), name, mime: blob.type, size: blob.size }
  files.set(meta.id, { meta, blob, sha256: await sha256(blob), ownerId })
  return meta
}

const rowsOf = (store: Store) => (store.money ??= [])
const notFound = () => new ApiError(404, 'MONEY_CONTRIBUTION_NOT_FOUND', 'Không tìm thấy khoản tiền.')

function toView(store: Store, row: MoneyRow, forOwner: boolean): MoneyContribution {
  const project = store.projects.find((p) => p.id === row.projectId)
  const last = row.proofs.at(-1)
  const others = rowsOf(store).filter((r) => r.projectId === row.projectId && r.id !== row.id)
  return {
    id: row.id,
    projectId: row.projectId,
    projectName: project?.name ?? '',
    needItemId: row.needItemId,
    needLabel: store.needs.find((n) => n.id === row.needItemId)?.label ?? '',
    amount: row.amount,
    anonymous: row.anonymous,
    status: row.status,
    reason: row.reason,
    contributor: userRef(usersMap(store), row.contributorId),
    proofs: row.proofs.map(({ sha256: _hash, ...proof }) => proof),
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
    // C2: cảnh báo trùng chỉ cho chủ dự án, không lộ khoản kia cho người góp.
    duplicate: forOwner && last
      ? {
          image: others.some((r) => r.proofs.some((p) => p.sha256 === last.sha256)),
          transactionCode: !!last.transactionCode && others.some((r) => r.proofs.some((p) => p.transactionCode === last.transactionCode)),
        }
      : null,
    publicImage: row.publicImage,
  }
}

/** Lý do không nhận tiền, null = đang nhận (SCRUM-43). Dùng chung cho chi tiết dự án và khi khai báo. */
export function moneyBlockedReason(project: ProjectRow, hasUnitIssue: boolean): string | null {
  if (project.hiddenAt) return 'Dự án đang tạm ẩn nên ngừng nhận tiền.'
  if (!ACCEPTING_STATUSES.includes(project.status)) return 'Dự án không còn nhận đóng góp.'
  if (!project.payout) return 'Dự án chưa có tài khoản nhận tiền.'
  if (hasUnitIssue) return 'Hạng mục tiền đang chờ chuẩn hoá đơn vị VND.'
  return null
}

export async function uploadMoneyProof(projectId: string, file: Blob, name: string, mode: DemoMode = 'normal'): Promise<FileMeta> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  findVisibleProject(store, projectId, user)
  return storeImage(file, name, user.id)
}

export async function submitMoney(projectId: string, input: MoneySubmitInput, mode: DemoMode = 'normal'): Promise<MoneyContribution> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  if (project.coordinatorId === user.id) throw new ApiError(403, 'SELF_PLEDGE', 'Bạn là chủ dự án nên không tự khai khoản góp được.')
  const need = store.needs.find((n) => n.id === input.needItemId && n.projectId === projectId && n.kind === 'money')
  if (!need) throw new ApiError(422, 'VALIDATION_FAILED', 'Chọn hạng mục tiền của dự án.', { needItemId: 'Chọn hạng mục tiền của dự án.' })
  const blocked = moneyBlockedReason(project, need.unit !== 'VND')
  if (blocked) throw new ApiError(409, 'PROJECT_NOT_ACCEPTING', blocked)
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new ApiError(422, 'VALIDATION_FAILED', 'Số tiền chưa hợp lệ.', { amount: 'Nhập số tiền nguyên dương (VND).' })
  const file = files.get(input.proofFileId)
  if (!file || file.ownerId !== user.id) throw new ApiError(422, 'VALIDATION_FAILED', 'Ảnh giao dịch không hợp lệ.', { proofFileId: 'Tải lại ảnh giao dịch.' })
  const row: MoneyRow = {
    id: crypto.randomUUID(),
    projectId,
    needItemId: need.id,
    contributorId: user.id,
    amount: input.amount,
    anonymous: input.anonymous,
    status: 'submitted',
    reason: null,
    proofs: [{ attemptNo: 1, submittedAt: now(), transactionCode: input.transactionCode?.trim() || null, transferredAt: input.transferredAt ?? null, image: file.meta, sha256: file.sha256 }],
    createdAt: now(),
    decidedAt: null,
    publicImage: null,
  }
  rowsOf(store).push(row)
  writeStore(store)
  return toView(store, row, false)
}

export async function resubmitMoney(id: string, input: MoneyResubmitInput, mode: DemoMode = 'normal'): Promise<MoneyContribution> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const row = rowsOf(store).find((r) => r.id === id && r.contributorId === user.id)
  if (!row) throw notFound()
  if (row.status !== 'needs_info') throw new ApiError(409, 'INVALID_TRANSITION', 'Khoản này không còn chờ bổ sung.')
  const file = files.get(input.proofFileId)
  if (!file || file.ownerId !== user.id) throw new ApiError(422, 'VALIDATION_FAILED', 'Ảnh giao dịch không hợp lệ.', { proofFileId: 'Tải lại ảnh giao dịch.' })
  if (row.proofs.length - 1 >= MAX_RESUBMITS) {
    // C2: lần nộp lại thứ 4 → tự chuyển Bị từ chối.
    row.status = 'rejected'
    row.reason = OVER_RESUBMIT_REASON
    row.decidedAt = now()
  } else {
    row.proofs.push({ attemptNo: row.proofs.length + 1, submittedAt: now(), transactionCode: input.transactionCode?.trim() || null, transferredAt: null, image: file.meta, sha256: file.sha256 })
    row.status = 'submitted'
  }
  writeStore(store)
  return toView(store, row, false)
}

export async function uploadPublicImage(id: string, file: Blob, name: string, mode: DemoMode = 'normal'): Promise<FileMeta> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const row = rowsOf(store).find((r) => r.id === id)
  if (!row || store.projects.find((p) => p.id === row.projectId)?.coordinatorId !== user.id) throw notFound()
  return storeImage(file, name, user.id)
}

export async function actOnMoney(id: string, input: MoneyActionInput, mode: DemoMode = 'normal'): Promise<MoneyContribution> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const row = rowsOf(store).find((r) => r.id === id)
  const project = row && store.projects.find((p) => p.id === row.projectId)
  if (!row || !project) throw notFound()
  const isOwner = project.coordinatorId === user.id
  if (input.action === 'withdraw') {
    if (row.contributorId !== user.id) throw notFound()
    if (!canWithdrawMoney(row.status)) throw new ApiError(409, 'INVALID_TRANSITION', 'Khoản này đã có kết cục nên không rút được.')
    row.status = 'withdrawn'
    row.decidedAt = now()
  } else {
    if (!isOwner) throw row.contributorId === user.id ? new ApiError(403, 'SELF_CONFIRMATION', 'Người góp không tự xác nhận khoản của mình.') : notFound()
    if (row.status !== 'submitted') throw new ApiError(409, 'INVALID_TRANSITION', 'Khoản này đã được xử lý. Tải lại hàng chờ.')
    if (input.action === 'confirm') {
      row.status = 'confirmed'
      if (input.publicImageFileId && input.redactionConfirmed) row.publicImage = files.get(input.publicImageFileId)?.meta ?? null
      // Tổng thu tăng đúng một lần: ghi một đóng góp đã xác nhận vào đúng hạng mục.
      store.contributions.push({ id: row.id, projectId: row.projectId, needItemId: row.needItemId, contributorId: row.contributorId, quantity: row.amount, status: 'confirmed', createdAt: now() })
    } else {
      const reason = input.reason?.trim()
      if (!reason) throw new ApiError(422, 'REASON_REQUIRED', 'Ghi lý do để người góp biết cần làm gì.')
      row.status = input.action === 'request_info' ? 'needs_info' : 'rejected'
      row.reason = reason
    }
    row.decidedAt = now()
  }
  appendAudit(store, { projectId: row.projectId, entityType: 'contribution', entityId: row.id, fromState: 'submitted', toState: row.status, actorId: user.id, reason: row.reason })
  writeStore(store)
  return toView(store, row, isOwner)
}

export async function listProjectMoney(projectId: string, mode: DemoMode = 'normal'): Promise<MoneyContribution[]> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  const project = store.projects.find((p) => p.id === projectId)
  if (!project || project.coordinatorId !== user.id) throw projectNotFound()
  if (mode === 'empty') return []
  return rowsOf(store)
    .filter((r) => r.projectId === projectId && (r.status === 'submitted' || r.status === 'needs_info'))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((r) => toView(store, r, true))
}

export async function listMyMoney(mode: DemoMode = 'normal'): Promise<MoneyContribution[]> {
  await network(mode)
  const store = readStore()
  const user = requireUser(store)
  if (mode === 'empty') return []
  return rowsOf(store)
    .filter((r) => r.contributorId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => toView(store, r, false))
}

export async function getMoneyHistory(projectId: string, mode: DemoMode = 'normal'): Promise<MoneyHistoryItem[]> {
  await network(mode)
  const store = readStore()
  const user = (() => {
    try {
      return requireUser(store)
    } catch {
      return null
    }
  })()
  findVisibleProject(store, projectId, user)
  if (mode === 'empty') return []
  const users = usersMap(store)
  return rowsOf(store)
    .filter((r) => r.projectId === projectId && r.status === 'confirmed')
    .sort((a, b) => (b.decidedAt ?? '').localeCompare(a.decidedAt ?? ''))
    .map((r) => ({
      id: r.id,
      donorName: r.anonymous ? ANONYMOUS_DONOR : userRef(users, r.contributorId).name,
      amount: r.amount,
      needLabel: store.needs.find((n) => n.id === r.needItemId)?.label ?? '',
      confirmedAt: r.decidedAt ?? r.createdAt,
      publicImage: r.publicImage,
    }))
}
