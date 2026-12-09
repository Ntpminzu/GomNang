import { MAX_UPDATE_LENGTH, MIN_EXPENSE_DESCRIPTION_LENGTH, canPostUpdate, canRecordExpense, canRecordExpenseState, canReviewExpense, canUploadReceipt, canViewReceipt } from '@gomnang/domain/rules.ts'
import { RECEIPT_MAX_BYTES, safeFileName, sniffReceiptType } from '@gomnang/domain/files.ts'
import type { Expense, NewExpenseInput, ExpenseReviewInput, FileMeta, ProjectUpdate, UpdateInput } from '@gomnang/domain/types.ts'
import { ledgerLines, toNeedItems } from '@gomnang/domain/views.ts'
import { ApiError } from '../errors.ts'
import { mockMoneyFile } from './money.ts'
import type { DemoMode } from '../demo.ts'
import { appendAudit, detailOf, ensure, findVisibleProject, currentUser, mockExpenseReceipts, network, now, readStore, requireUser, writeStore } from './store.ts'

/** Giống transparency.service ở backend: cùng luật trong packages/domain, cùng mã lỗi. */

export async function postUpdate(projectId: string, input: UpdateInput, mode: DemoMode = 'normal'): Promise<ProjectUpdate> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const body = input?.body
  if (typeof body !== 'string' || body.length > MAX_UPDATE_LENGTH) {
    throw new ApiError(400, 'BAD_REQUEST', 'Request không đúng định dạng.', {
      body: `Nội dung cập nhật phải là chuỗi tối đa ${MAX_UPDATE_LENGTH.toLocaleString('vi-VN')} ký tự.`,
    })
  }
  const project = findVisibleProject(store, projectId, user)
  ensure(canPostUpdate(project, user, input))

  const id = crypto.randomUUID()
  store.updates.push({ id, projectId, authorId: user.id, body: body.trim(), createdAt: now() })
  writeStore(store)
  return detailOf(store, project).updates.find((u) => u.id === id)!
}

export async function recordExpense(projectId: string, input: NewExpenseInput, mode: DemoMode = 'normal'): Promise<Expense> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const project = findVisibleProject(store, projectId, user)
  ensure(canRecordExpenseState(project, user))
  const details: Record<string, string> = {}
  if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > 1_000_000_000) details.amount = 'Nhập số nguyên từ 1 đến 1.000.000.000 VND.'
  if (input.description.trim().length < MIN_EXPENSE_DESCRIPTION_LENGTH || input.description.trim().length > 500) details.description = 'Nhập mục đích từ 10 đến 500 ký tự.'
  if (Object.keys(details).length) throw new ApiError(422, 'VALIDATION_FAILED', 'Dữ liệu khoản chi chưa hợp lệ.', details)
  const expenses = store.expenses.filter((e) => e.projectId === projectId)
  if (expenses.some((e) => e.status === 'pending')) throw new ApiError(409, 'PENDING_LEGACY_EXPENSES', 'Xử lý hết khoản chi cũ đang chờ duyệt trước khi ghi khoản mới.')
  const file = mockExpenseReceipts.get(input.receiptFileId)
  if (!file || file.projectId !== projectId || file.uploadedBy !== user.id || expenses.some((e) => e.receiptFileId === input.receiptFileId)) {
    throw new ApiError(422, 'INVALID_RECEIPT_FILE', 'Chứng từ không hợp lệ hoặc đã gắn vào khoản chi khác. Hãy tải lại file.', { receiptFileId: 'Chọn chứng từ hợp lệ.' })
  }
  const needs = toNeedItems(store.needs.filter((n) => n.projectId === projectId && n.kind === 'money' && n.unit === 'VND' && !n.moneyUnitReviewRequired),
    store.contributions.filter((c) => c.projectId === projectId))
  const line = ledgerLines(needs, expenses).find((l) => l.needItemId === input.needItemId)
  ensure(canRecordExpense(project, user, line, input))

  const id = crypto.randomUUID()
  store.expenses.push({
    id,
    projectId,
    needItemId: input.needItemId,
    amount: input.amount,
    description: input.description.trim(),
    receiptUrl: null,
    receiptFileId: input.receiptFileId,
    status: 'approved',
    recordedBy: user.id,
    reviewedBy: null,
    reviewReason: null,
    createdAt: now(),
  })
  appendAudit(store, { projectId, entityType: 'expense', entityId: id, fromState: null, toState: 'approved', actorId: user.id, reason: null })
  writeStore(store)
  return detailOf(store, project).expenses.find((e) => e.id === id)!
}

export async function reviewExpense(id: string, input: ExpenseReviewInput, mode: DemoMode = 'normal'): Promise<Expense> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  const expense = store.expenses.find((e) => e.id === id)
  if (!expense) throw new ApiError(404, 'EXPENSE_NOT_FOUND', 'Không tìm thấy khoản chi.')
  const project = findVisibleProject(store, expense.projectId, user)
  ensure(canReviewExpense(project, user, expense, input))

  const to = input.decision === 'approve' ? 'approved' : 'rejected'
  const reason = input.reason?.trim() || null
  Object.assign(expense, { status: to, reviewedBy: user.id, reviewReason: reason })
  appendAudit(store, { projectId: project.id, entityType: 'expense', entityId: id, fromState: 'pending', toState: to, actorId: user.id, reason })
  writeStore(store)
  return detailOf(store, project).expenses.find((e) => e.id === id)!
}

export async function uploadReceipt(projectId: string, file: Blob, name: string, mode: DemoMode = 'normal'): Promise<FileMeta> {
  await network(mode === 'empty' ? 'normal' : mode)
  const store = readStore()
  const user = requireUser(store)
  ensure(canUploadReceipt(findVisibleProject(store, projectId, user), user))
  if (!file.size) throw new ApiError(400, 'EMPTY_FILE', 'Chưa có nội dung file. Hãy chọn lại file.')
  if (file.size > RECEIPT_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE', 'File vượt quá 3 MB. Hãy chọn file nhỏ hơn.')
  const mime = sniffReceiptType(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
  if (!mime) throw new ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Chỉ nhận ảnh JPG, PNG, WebP hoặc file PDF.')
  const meta = { id: crypto.randomUUID(), name: safeFileName(name), mime, size: file.size }
  mockExpenseReceipts.set(meta.id, { projectId, uploadedBy: user.id, meta, blob: file.slice(0, file.size, mime) })
  return meta
}

export async function getFile(id: string, mode: DemoMode = 'normal'): Promise<Blob> {
  await network(mode === 'empty' ? 'normal' : mode)
  const file = mockExpenseReceipts.get(id)
  if (file) {
    const store = readStore()
    const user = currentUser(store)
    const project = store.projects.find((row) => row.id === file.projectId && !row.deletedAt)
    const expense = store.expenses.find((row) => row.projectId === file.projectId && row.receiptFileId === id)
    if (project && canViewReceipt({ uploadedBy: file.uploadedBy, expenseStatus: expense?.status ?? null }, project, user)) return file.blob
    throw new ApiError(404, 'FILE_NOT_FOUND', 'Không tìm thấy file, hoặc bạn không có quyền xem.')
  }
  // Ảnh giao dịch của mock khoản tiền (chỉ trong phiên trình duyệt này).
  const money = mockMoneyFile(id, readStore())
  if (money) return money
  throw new ApiError(404, 'FILE_NOT_FOUND', 'Không tìm thấy file, hoặc bạn không có quyền xem.')
}
