import {
  ANONYMOUS_DONOR,
  MAX_RESUBMITS,
  OVER_RESUBMIT_REASON,
  PROOF_MAX_BYTES,
  PROOF_TYPES,
  canWithdrawMoney,
  publicBillName,
  type MoneyActionInput,
  type MoneyContribution,
  type MoneyHistoryItem,
  type MoneyProof,
  type MoneyReceipt,
  type MoneyResubmitMetadata,
  type MoneyStatus,
  type MoneySubmitMetadata,
} from '@gomnang/domain/money.ts'
import { isPublicProject } from '@gomnang/domain/public-projects.ts'
import { isMoneyNeedOpen, isProjectOpenForMoney } from '@gomnang/domain/money-transfer.ts'
import type { FileMeta } from '@gomnang/domain/types.ts'
import { canPledgeForProject, requireProjectUser } from '@gomnang/domain/rules.ts'
import { ensure } from './store.ts'
import { toNeedItems, userRef } from '@gomnang/domain/views.ts'
import { ApiError } from '../errors.ts'
import type { DemoMode } from '../demo.ts'
import { appendAudit, currentUser, findVisibleProject, network, now, projectNotFound, readStore, requireUser, usersMap, writeStore, type Store } from './store.ts'

/** Hàng lưu trong mock store; BE sẽ có bảng money_contributions + contribution_proofs (SCRUM-45). */
export type MoneyRow = {
  id: string
  projectId: string
  needItemId: string
  contributorId: string
  amountVnd: number
  anonymous: boolean
  status: MoneyStatus
  reason: string | null
  proofs: (MoneyProof & { sha256: string })[]
  createdAt: string
  decidedAt: string | null
  idempotency?: { key: string; fingerprint: string; receipt: MoneyReceipt }
}

/**
 * shortcut: ảnh chỉ giữ trong bộ nhớ trình duyệt (mất khi tải lại trang); dữ liệu khoản vẫn ở localStorage.
 * Đủ để demo luồng; bản thật lưu ở PostgreSQL như chứng từ chi.
 */
const files = new Map<string, { meta: FileMeta; blob: Blob; sha256: string; ownerId: string }>()
const ownerProofs = new Map<string, { blob: Blob; mime: string }>()

export function storeMockOwnerProof(id: string, blob: Blob, mime: string) {
  ownerProofs.set(id, { blob, mime })
}

export function mockMoneyFile(id: string, store: Store) {
  const row = rowsOf(store).find((entry) => entry.proofs.some((proof) => proof.image.id === id))
  const project = row && store.projects.find((entry) => entry.id === row.projectId && !entry.deletedAt)
  if (!row || !project) return undefined
  const user = currentUser(store)
  const hasPrivateAccess = user?.id === row.contributorId || user?.id === project.coordinatorId
  const isPublic = isPublicProject(project) && row.status === 'confirmed' && row.proofs.at(-1)?.image.id === id
  return hasPrivateAccess || isPublic ? files.get(id)?.blob : undefined
}

function ownerMoney(store: Store, projectId: string) {
  return store.contributions.filter((row) => row.projectId === projectId && row.source === 'owner_declared' &&
    row.status === 'confirmed' && store.needs.some((need) => need.id === row.needItemId && need.projectId === projectId &&
      need.kind === 'money' && need.unit === 'VND') &&
    !rowsOf(store).some((bill) => bill.id === row.id && bill.projectId === projectId && bill.status === 'confirmed'))
}

export async function getOwnerContributionProof(id: string, mode: DemoMode = 'normal'): Promise<Blob> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const row = store.contributions.find((entry) => entry.id === id)
  const project = row && store.projects.find((entry) => entry.id === row.projectId)
  const proof = ownerProofs.get(id)
  if (!project || !isPublicProject(project) || !proof || !ownerMoney(store, project.id).some((entry) => entry.id === id))
    throw new ApiError(404, 'FILE_NOT_FOUND', 'Không tìm thấy file, hoặc bạn không có quyền xem.')
  return proof.blob
}

async function sha256(bytes: BufferSource) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function prepareImage(blob: Blob, name: string, ownerId: string) {
  if (blob.size === 0) throw new ApiError(400, 'EMPTY_FILE', 'Ảnh rỗng.')
  if (blob.size > PROOF_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE', 'Ảnh vượt quá 3 MB.')
  if (!(PROOF_TYPES as readonly string[]).includes(blob.type)) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Chỉ nhận ảnh JPG, PNG hoặc WebP.')
  const meta: FileMeta = { id: crypto.randomUUID(), name, mime: blob.type, size: blob.size }
  return { meta, blob, sha256: await sha256(await blob.arrayBuffer()), ownerId }
}

async function storeImage(blob: Blob, name: string, ownerId: string): Promise<FileMeta> {
  const file = await prepareImage(blob, name, ownerId)
  files.set(file.meta.id, file)
  return file.meta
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
    amountVnd: row.amountVnd,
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
  }
}

export async function submitMoney(projectId: string, input: MoneySubmitMetadata, image: { blob: Blob; name: string }, idempotencyKey: string, mode: DemoMode = 'normal'): Promise<MoneyReceipt> {
  await network(mode === 'empty' ? 'normal' : mode)
  const initialStore = readStore()
  const initialUser = requireUser(initialStore)
  findVisibleProject(initialStore, projectId, initialUser)
  ensure(requireProjectUser(initialUser))

  const key = idempotencyKey.toLowerCase()
  const needItemId = input.needItemId.toLowerCase()
  const { amountVnd, anonymous = false } = input
  const transactionCode = input.transactionCode?.trim() ?? null
  const transferDate = input.transferTime ? new Date(input.transferTime) : null
  if (!Number.isSafeInteger(amountVnd) || amountVnd <= 0)
    throw new ApiError(422, 'VALIDATION_FAILED', 'Số tiền chưa hợp lệ.', { amountVnd: 'Nhập số tiền nguyên dương (VND).' })
  if (transferDate && Number.isNaN(transferDate.getTime()))
    throw new ApiError(422, 'VALIDATION_FAILED', 'Thời điểm chuyển khoản không hợp lệ.', { transferTime: 'Nhập thời điểm ISO có múi giờ.' })
  const transferTime = transferDate?.toISOString() ?? null
  const file = await prepareImage(image.blob, image.name, initialUser.id)
  const fingerprint = await sha256(new TextEncoder().encode(JSON.stringify([needItemId, amountVnd, anonymous, transactionCode, transferTime, file.sha256])))

  // Đọc và ghi store mới nhất trong cùng lượt đồng bộ sau khi băm ảnh.
  const store = readStore()
  const user = store.users.find((actor) => actor.id === initialUser.id)
  if (!user) throw new ApiError(401, 'AUTH_REQUIRED', 'Cần đăng nhập để thực hiện thao tác này.')
  const project = findVisibleProject(store, projectId, user)
  ensure(canPledgeForProject(project, user))
  const acceptingError = () => new ApiError(409, 'PROJECT_NOT_ACCEPTING', 'Hiện không thể tiếp nhận khoản khai báo.')
  if (project.hiddenAt) throw acceptingError()

  const rows = rowsOf(store)
  const previous = rows.find((row) => row.projectId === projectId && row.contributorId === user.id && row.idempotency?.key === key)?.idempotency
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'Lượt gửi này có dữ liệu khác lần gửi trước.')
    return previous.receipt
  }
  if (!isProjectOpenForMoney(project.status, false)) throw acceptingError()
  const needRow = store.needs.find((n) => n.id === needItemId && n.projectId === projectId)
  if (!needRow) throw new ApiError(404, 'NEED_NOT_FOUND', 'Không tìm thấy hạng mục nhu cầu trong dự án.')
  const [need] = toNeedItems([needRow], store.contributions)
  if (!isMoneyNeedOpen(need)) throw acceptingError()

  const receipt: MoneyReceipt = { id: crypto.randomUUID(), needItemId, amountVnd, anonymous, status: 'submitted', submissionNo: 1, submittedAt: now() }
  const row: MoneyRow = {
    id: receipt.id,
    projectId,
    needItemId,
    contributorId: user.id,
    amountVnd,
    anonymous,
    status: 'submitted',
    reason: null,
    proofs: [{ submissionNo: 1, submittedAt: receipt.submittedAt, transactionCode, transferTime, image: file.meta, sha256: file.sha256 }],
    createdAt: receipt.submittedAt,
    decidedAt: null,
    idempotency: { key, fingerprint, receipt },
  }
  rows.push(row)
  writeStore(store)
  files.set(file.meta.id, file)
  return receipt
}

export async function resubmitMoney(id: string, input: MoneyResubmitMetadata, image: { blob: Blob; name: string }, mode: DemoMode = 'normal'): Promise<MoneyContribution> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const row = rowsOf(store).find((r) => r.id === id && r.contributorId === user.id)
  if (!row) throw notFound()
  ensure(requireProjectUser(user))
  if (row.status !== 'needs_info') throw new ApiError(409, 'INVALID_TRANSITION', 'Khoản này không còn chờ bổ sung.')
  const file = files.get((await storeImage(image.blob, image.name, user.id)).id)!
  if (row.proofs.length - 1 >= MAX_RESUBMITS) {
    // C2: lần nộp lại thứ 4 → tự chuyển Bị từ chối.
    row.status = 'rejected'
    row.reason = OVER_RESUBMIT_REASON
    row.decidedAt = now()
  } else {
    row.proofs.push({ submissionNo: row.proofs.length + 1, submittedAt: now(), transactionCode: input.transactionCode?.trim() || null, transferTime: input.transferTime ?? null, image: file.meta, sha256: file.sha256 })
    row.status = 'submitted'
  }
  writeStore(store)
  return toView(store, row, false)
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
    ensure(requireProjectUser(user))
    if (!canWithdrawMoney(row.status)) throw new ApiError(409, 'INVALID_TRANSITION', 'Khoản này đã có kết cục nên không rút được.')
    row.status = 'withdrawn'
    row.decidedAt = now()
  } else {
    if (!isOwner) throw row.contributorId === user.id ? new ApiError(403, 'SELF_CONFIRMATION', 'Người góp không tự xác nhận khoản của mình.') : notFound()
    ensure(requireProjectUser(user))
    if (row.status !== 'submitted') throw new ApiError(409, 'INVALID_TRANSITION', 'Khoản này đã được xử lý. Tải lại hàng chờ.')
    if (input.action === 'confirm') {
      if (Object.keys(input).some((key) => key !== 'action'))
        throw new ApiError(400, 'BAD_REQUEST', 'Thao tác khoản tiền không hợp lệ.')
      row.status = 'confirmed'
      // Tổng thu tăng đúng một lần: ghi một đóng góp đã xác nhận vào đúng hạng mục.
      store.contributions.push({ id: row.id, projectId: row.projectId, needItemId: row.needItemId, contributorId: row.contributorId, quantity: row.amountVnd, status: 'confirmed', createdAt: now() })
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
  const project = store.projects.find((row) => row.id === projectId)
  if (!project || !isPublicProject(project)) throw projectNotFound()
  if (mode === 'empty') return []
  const users = usersMap(store)
  const items: MoneyHistoryItem[] = rowsOf(store)
    .filter((r) => r.projectId === projectId && r.status === 'confirmed')
    .map((r) => {
      const image = r.proofs.at(-1)?.image
      return {
        id: r.id,
        donorName: r.anonymous ? ANONYMOUS_DONOR : userRef(users, r.contributorId).name,
        amountVnd: r.amountVnd,
        needLabel: store.needs.find((n) => n.id === r.needItemId)?.label ?? '',
        confirmedAt: r.decidedAt,
        publicImage: image && files.has(image.id) ? { ...image, name: publicBillName(image.mime) } : null,
      }
    })
  for (const row of ownerMoney(store, projectId)) {
    const proof = ownerProofs.get(row.id)
    items.push({
      id: row.id, source: 'owner_declared', donorName: userRef(users, row.contributorId).name,
      amountVnd: row.quantity, needLabel: store.needs.find((need) => need.id === row.needItemId)?.label ?? '',
      confirmedAt: row.createdAt,
      publicImage: proof ? { id: row.id, name: publicBillName(proof.mime), mime: proof.mime, size: proof.blob.size } : null,
    })
  }
  return items.sort((a, b) => (b.confirmedAt ?? '').localeCompare(a.confirmedAt ?? '') || a.id.localeCompare(b.id))
}
