import { publicBillName } from '@gomnang/domain/money.ts'
import { isPublicProject } from '@gomnang/domain/public-projects.ts'
import { RECEIPT_MAX_BYTES, safeFileName, sniffReceiptType } from '@gomnang/domain/files.ts'
import { canPostUpdate, canRecordExpense, canRecordExpenseState, canReviewExpense, canUploadReceipt, canViewProject, canViewReceipt } from '@gomnang/domain/rules.ts'
import { type NewExpenseInput, type ExpenseReviewInput, type UpdateInput, type UserRow } from '@gomnang/domain/types.ts'
import { ledgerLines, toNeedItems } from '@gomnang/domain/views.ts'
import { HttpError, ensure } from '../../common/errors/http-error.ts'
import { log } from '../../infrastructure/logging/logger.ts'
import type { TransparencyDeps } from './transparency.types.ts'
import { invalidExpenseReceipt } from './transparency.schema.ts'
const projectNotFound = () => new HttpError(404, 'PROJECT_NOT_FOUND', 'Không tìm thấy dự án.')
const expenseNotFound = () => new HttpError(404, 'EXPENSE_NOT_FOUND', 'Không tìm thấy khoản chi.')
const fileNotFound = () => new HttpError(404, 'FILE_NOT_FOUND', 'Không tìm thấy file, hoặc bạn không có quyền xem.')

export async function postUpdate(deps: TransparencyDeps, projectId: string, input: UpdateInput, user: UserRow) {
  const id = await deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    if (!project || !canViewProject(project, user)) throw projectNotFound()
    ensure(canPostUpdate(project, user, input))
    return deps.transparency.insertUpdate(tx, { projectId, authorId: user.id, body: input.body.trim() })
  })
  log('info', 'project update posted', { projectId, updateId: id, userId: user.id })
  const detail = await deps.projects.loadDetail(deps.db, projectId)
  return detail?.updates.find((u) => u.id === id)
}

export async function recordExpense(deps: TransparencyDeps, projectId: string, input: NewExpenseInput, user: UserRow) {
  const expense = await deps.db.transaction(async (tx) => {
    // Khoá dòng dự án: hai khoản chi ghi cùng lúc không thể cùng tiêu một phần số dư.
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    if (!project || !canViewProject(project, user)) throw projectNotFound()
    ensure(canRecordExpenseState(project, user))
    const expenses = await deps.projects.listExpenses(tx, project.id)
    if (expenses.some((row) => row.status === 'pending'))
      throw new HttpError(409, 'PENDING_LEGACY_EXPENSES', 'Xử lý hết khoản chi cũ đang chờ duyệt trước khi ghi khoản mới.')
    const file = await deps.transparency.findFile(tx, input.receiptFileId)
    if (!file || file.projectId !== project.id || file.uploadedBy !== user.id || file.expenseStatus !== null ||
      file.purpose !== 'expense_receipt' || file.proofContributorId || file.redactedStatus) throw invalidExpenseReceipt()

    const { needs, contributions, confirmedMoney } = await deps.projects.loadChildren(tx, [project.id])
    const need = needs.find((item) => item.id === input.needItemId)
    if (!need || need.kind !== 'money' || need.unit !== 'VND' || need.moneyUnitReviewRequired)
      throw new HttpError(422, 'NOT_MONEY_NEED', 'Khoản chi phải trừ vào hạng mục VND hợp lệ của dự án.')
    const line = ledgerLines(toNeedItems([need], contributions, confirmedMoney), expenses)[0]
    ensure(canRecordExpense(project, user, line, input))

    const newId = await deps.transparency.insertExpense(tx, {
      projectId: project.id,
      needItemId: input.needItemId,
      amount: input.amount,
      description: input.description.trim(),
      receiptFileId: input.receiptFileId,
      recordedBy: user.id,
    })
    await deps.audit.appendAudit(tx, {
      projectId: project.id,
      entityType: 'expense',
      entityId: newId,
      fromState: null,
      toState: 'approved',
      actorId: user.id,
      reason: null,
    })
    const detail = await deps.projects.loadVisibleDetail(tx, project.id, user)
    const recorded = detail?.expenses.find((row) => row.id === newId)
    if (!recorded) throw expenseNotFound()
    return recorded
  })
  log('info', 'expense recorded', { projectId, expenseId: expense.id, userId: user.id, amount: input.amount })
  return expense
}

export async function assertReceiptUploadAccess(deps: TransparencyDeps, projectId: string, user: UserRow) {
  const project = await deps.projects.findProject(deps.db, projectId)
  if (!project || !canViewProject(project, user)) throw projectNotFound()
  ensure(canUploadReceipt(project, user))
}

/** Tải chứng từ lên trước, rồi gắn vào khoản chi bằng `receiptFileId` khi ghi chi. */
export async function uploadReceipt(deps: TransparencyDeps, projectId: string, upload: { bytes: Uint8Array; name: string }, user: UserRow) {
  if (upload.bytes.length === 0) throw new HttpError(400, 'EMPTY_FILE', 'Chưa có nội dung file. Hãy chọn lại file.')
  if (upload.bytes.length > RECEIPT_MAX_BYTES) throw new HttpError(413, 'FILE_TOO_LARGE', 'File vượt quá 3 MB. Hãy chụp lại ảnh nhỏ hơn hoặc nén file PDF.')
  const mime = sniffReceiptType(upload.bytes)
  if (!mime) throw new HttpError(415, 'UNSUPPORTED_FILE_TYPE', 'Chỉ nhận ảnh JPG, PNG, WebP hoặc file PDF.')
  const meta = await deps.db.transaction(async (tx) => {
    const project = await deps.projects.findProject(tx, projectId, { lock: true })
    if (!project || !canViewProject(project, user)) throw projectNotFound()
    ensure(canUploadReceipt(project, user))
    return deps.transparency.insertFile(tx, {
    projectId,
    uploadedBy: user.id,
    name: safeFileName(upload.name),
    mime,
    size: upload.bytes.length,
    data: upload.bytes,
    })
  })
  log('info', 'receipt uploaded', { projectId, fileId: meta.id, userId: user.id, mime, size: meta.size })
  return meta
}

/** Không có quyền thì trả 404 như dự án riêng: không để lộ là file có tồn tại. */
export async function readReceipt(deps: TransparencyDeps, id: string, user: UserRow | null) {
  return deps.db.transaction(async (tx) => {
    const file = await deps.transparency.findFile(tx, id)
    if (!file) throw fileNotFound()
    const project = await deps.projects.findProject(tx, file.projectId)
    if (!project) throw fileNotFound()
    let name = file.name
    if (file.purpose === 'money_proof_original' || file.proofContributorId) {
      const hasPrivateAccess = !!user && !!file.proofContributorId &&
        (user.id === project.coordinatorId || user.id === file.proofContributorId)
      const isPublic = file.purpose === 'money_proof_original' && file.proofStatus === 'confirmed' &&
        file.latestProofFileId === file.id && isPublicProject(project)
      if (!hasPrivateAccess && !isPublic) throw fileNotFound()
      if (!hasPrivateAccess) name = publicBillName(file.mime)
    } else if (file.purpose === 'money_proof_redacted') {
      if (!file.redactedStatus || user?.role !== 'user' || user.id !== project.coordinatorId) throw fileNotFound()
    } else if ((file.expenseProjectId && file.expenseProjectId !== project.id) || !canViewReceipt(file, project, user)) {
      throw fileNotFound()
    }
    return { ...file, name, data: await deps.transparency.fileData(tx, id) }
  }, { isolationLevel: 'repeatable read' })
}

export async function reviewExpense(deps: TransparencyDeps, id: string, input: ExpenseReviewInput, user: UserRow) {
  const reviewed = await deps.db.transaction(async (tx) => {
    const initial = await deps.transparency.findExpense(tx, id)
    if (!initial) throw expenseNotFound()
    const project = await deps.projects.findProject(tx, initial.projectId, { lock: true })
    const expense = await deps.transparency.findExpense(tx, id, { lock: true })
    if (!expense) throw expenseNotFound()
    if (!project || !canViewProject(project, user)) throw expenseNotFound()
    ensure(canReviewExpense(project, user, expense, input))

    const to = input.decision === 'approve' ? 'approved' : 'rejected'
    const reason = input.reason?.trim() || null
    await deps.transparency.setExpenseReview(tx, id, to, user.id, reason)
    await deps.audit.appendAudit(tx, {
      projectId: project.id,
      entityType: 'expense',
      entityId: id,
      fromState: 'pending',
      toState: to,
      actorId: user.id,
      reason,
    })
    const detail = await deps.projects.loadVisibleDetail(tx, project.id, user)
    const updated = detail?.expenses.find((row) => row.id === expense.id)
    if (!updated) throw expenseNotFound()
    return updated
  })
  log('info', 'expense reviewed', { expenseId: id, userId: user.id, decision: input.decision })
  return reviewed
}
