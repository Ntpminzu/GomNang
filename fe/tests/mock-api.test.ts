import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'
import type { ProjectWriteInput } from '@gomnang/domain/types.ts'
import {
  ApiError,
  commitContribution,
  configureMock,
  createProject,
  updateProject,
  deleteProject,
  getProject,
  getFile,
  getVerificationQueue,
  getSubmissionHistory,
  listProjects,
  listProvinces,
  listProvinceWards,
  resetMockData,
  reviewProject,
  requestAiAssessment,
  submitProject,
  transitionContribution,
  startProject,
  completeProject,
  cancelProject,
  postUpdate,
  recordExpense,
  reviewExpense,
  uploadReceipt,
  submitMoney,
  resubmitMoney,
  actOnMoney,
  listProjectMoney,
  listMyMoney,
  getMoneyHistory,
  getOwnerContributionProof,
  recordOwnContribution,
  submitChangeRequest,
  getChangeRequest,
  withdrawChangeRequest,
  reviewChangeRequest,
} from '../src/libs/api/mock/index.ts'
import { setSessionUser, getSessionUser, DEMO_ACCOUNTS } from '../src/libs/api/mock/session.ts'
import { readStore, writeStore, seedStore, STORE_KEY } from '../src/libs/api/mock/store.ts'

/**
 * Test cho mock API của Homework 3B: toàn bộ luồng người dùng phải chạy được trên dữ liệu giả,
 * và mock phải từ chối đúng những gì backend từ chối, với cùng mã HTTP và mã lỗi.
 */

// Node không có localStorage — giả lập bằng một Map.
const memory = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, String(value)),
    removeItem: (key: string) => void memory.delete(key),
  },
})

const U = DEMO_IDS.users
/** Unit-only actor fixture. Privileged login acceptance uses real HTTP/password E2E. */
function verifierFixture() {
  const store = readStore()
  store.users.find((u) => u.id === U.hung)!.role = 'verifier'
  writeStore(store)
  setSessionUser(U.hung)
}

beforeEach(() => {
  memory.clear()
  resetMockData()
  configureMock({ delayMs: 0, slowDelayMs: 0, today: '2026-09-14' })
})

test('legacy mock user fields migrate without losing projects or restoring privileged identity', () => {
  const original = seedStore()
  const legacy = { ...original, users: original.users.map(({ role, identityVerified, ...user }) => ({ ...user, verified: identityVerified, isVerifier: role === 'verifier' })) }
  memory.set(STORE_KEY, JSON.stringify(legacy))
  memory.set('gomnang.currentUserId', U.tam)
  const migrated = readStore()
  assert.deepEqual(migrated.projects, original.projects)
  assert.equal(migrated.users.find((u) => u.id === U.tam)?.role, 'verifier')
  assert.equal(migrated.users.find((u) => u.id === U.mai)?.identityVerified, true)
  assert.equal(getSessionUser(), null)
  assert.ok(!DEMO_ACCOUNTS.some((u) => u.id === U.tam))
})

const projectAddress = { provinceCode: '79', wardCode: '26800', detail: 'Khu phố 2' }
const draftInput = (): ProjectWriteInput => ({
  name: 'Góc sách thiếu nhi khu phố 2',
  goal: 'Gom 200 cuốn sách thiếu nhi cho góc đọc tại nhà văn hoá khu phố.',
  beneficiaryGroup: 'Học sinh thiếu điều kiện học tập',
  address: projectAddress,
  startDate: '2026-10-01',
  endDate: '2026-10-01',
  treasurerId: null,
  needItems: [{ label: 'Sách thiếu nhi', unit: 'cuốn', kind: 'goods', targetQty: 200 }],
})

async function rejectsWith(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (err: unknown) => {
    assert.ok(err instanceof ApiError, 'phải ném ApiError')
    assert.equal(err.status, status)
    assert.equal(err.code, code)
    return true
  })
}

test('danh sách công khai không lộ dự án đang chờ xác minh', async () => {
  const ids = (await listProjects()).items.map((p) => p.id)
  assert.ok(ids.includes(DEMO_IDS.projects.hoaMai))
  assert.ok(!ids.includes(DEMO_IDS.projects.boKenh))
})

test('mock cho khách tải cùng phiên bản danh mục tỉnh và phường, giữ mã đầu 0', async () => {
  setSessionUser(null)
  const provinces = await listProvinces()
  const wards = await listProvinceWards('01')
  assert.equal(wards.catalogVersion, provinces.catalogVersion)
  assert.ok(provinces.items.some((province) => province.code === '01'))
  assert.ok(wards.items.some((ward) => ward.code.startsWith('0')))
  assert.ok(wards.items.every((ward) => ward.provinceCode === '01'))
  await rejectsWith(listProvinceWards('1'), 400, 'BAD_REQUEST')
  await rejectsWith(listProvinceWards('00'), 404, 'PROVINCE_NOT_FOUND')
})

test('mock ghi địa chỉ chuẩn và giữ địa chỉ từng lần gửi xác minh khi sửa nháp bị trả lại', async () => {
  setSessionUser(U.khanh)
  const created = await createProject(draftInput())
  assert.equal(created.address?.wardCode, '26800')
  assert.equal(created.address?.detail, 'Khu phố 2')
  await submitProject(created.id)
  verifierFixture()
  await reviewProject(created.id, { expectedSubmissionNo: 1, decision: 'reject', reason: 'Cần sửa địa chỉ.' })
  setSessionUser(U.khanh)
  await updateProject(created.id, { ...draftInput(), address: { ...projectAddress, detail: '  Cổng trường  ' } })
  await submitProject(created.id)
  const history = await getSubmissionHistory(created.id)
  assert.deepEqual(history.items.map((item) => [item.schemaVersion, item.snapshot.address?.detail]), [[2, 'Cổng trường'], [2, 'Khu phố 2']])
})

test('mock chỉ đổi địa chỉ công khai khi duyệt và bắt bổ sung địa chỉ cho đề nghị mới của dự án cũ', async () => {
  const id = DEMO_IDS.projects.hoaMai
  setSessionUser(U.khanh)
  const previous = (await getProject(id)).location
  await rejectsWith(submitChangeRequest(id, { goal: 'Góp sách' }), 422, 'VALIDATION_FAILED')
  const request = await submitChangeRequest(id, { address: projectAddress })
  assert.equal(request.before.address?.location, previous)
  assert.equal(request.proposed.address?.address?.wardCode, '26800')
  setSessionUser(null)
  assert.equal((await getProject(id)).location, previous)
  verifierFixture()
  await reviewChangeRequest(id, request.id, { decision: 'approve' })
  setSessionUser(null)
  assert.equal((await getProject(id)).location, request.proposed.address?.location)
  assert.equal((await getProject(id)).address?.detail, 'Khu phố 2')
})

test('mock phân biệt địa chỉ sai shape, cặp mã sai và nháp cũ chưa có địa chỉ chuẩn', async () => {
  setSessionUser(U.khanh)
  await rejectsWith(createProject({ ...draftInput(), address: { ...projectAddress, detail: ' ' } }), 400, 'BAD_REQUEST')
  await assert.rejects(createProject({ ...draftInput(), address: { ...projectAddress, provinceCode: '01' } }), (err: unknown) => {
    assert.ok(err instanceof ApiError)
    assert.equal(err.status, 422)
    assert.ok(err.details?.['address.wardCode'])
    return true
  })
  const store = readStore()
  const seed = store.projects.find((project) => project.id === DEMO_IDS.projects.hoaMai)!
  seed.status = 'draft'
  writeStore(store)
  await assert.rejects(submitProject(seed.id), (err: unknown) => {
    assert.ok(err instanceof ApiError)
    assert.equal(err.status, 422)
    assert.ok(err.details?.address)
    return true
  })
})

test('US-3 danh sách ở bản chạy thử: cùng hợp đồng trang/tổng với backend, tìm không dấu, chế độ rỗng', async () => {
  const all = await listProjects({ pageSize: 48 })
  assert.equal(all.items.length, all.total)
  const second = await listProjects({ pageSize: 1, page: 2 })
  assert.deepEqual([second.page, second.pageSize, second.totalPages, second.items.length], [2, 1, all.total, 1])
  assert.deepEqual((await listProjects({ q: 'hoa mai' })).items.map((p) => p.id), [DEMO_IDS.projects.hoaMai])
  const empty = await listProjects({}, 'empty')
  assert.deepEqual([empty.total, empty.items.length], [0, 0])
})

test('khách chưa đăng nhập tạo dự án → 401', async () => {
  setSessionUser(null)
  await rejectsWith(createProject(draftInput()), 401, 'AUTH_REQUIRED')
})

test('dữ liệu sai quy tắc → 422 kèm lỗi theo từng trường, giống backend', async () => {
  setSessionUser(U.khanh)
  const input = { ...draftInput(), name: '' }
  await assert.rejects(createProject(input), (err: unknown) => {
    assert.ok(err instanceof ApiError)
    assert.equal(err.status, 422)
    assert.ok(err.details?.name)
    return true
  })
})

test('luồng đầy đủ chạy được trên mock: tạo → gửi xác minh → duyệt → cam kết → bàn giao → xác nhận', async () => {
  setSessionUser(U.khanh)
  const created = await createProject(draftInput())
  assert.equal(created.status, 'draft')
  const needId = created.needs[0].id

  const submitted = await submitProject(created.id)
  assert.equal(submitted.status, 'pending_verification')
  assert.ok(submitted.latestAssessment, 'phải có kết quả của người gác cổng')

  verifierFixture()
  await rejectsWith(reviewProject(created.id, { expectedSubmissionNo: 1, decision: 'reject' }), 422, 'REASON_REQUIRED')
  assert.equal((await reviewProject(created.id, { expectedSubmissionNo: 1, decision: 'approve' })).status, 'published')

  setSessionUser(U.an)
  const contribution = await commitContribution(created.id, { needItemId: needId, quantity: 150 })
  await rejectsWith(commitContribution(created.id, { needItemId: needId, quantity: 51 }), 422, 'EXCEEDS_REMAINING')
  await transitionContribution(contribution.id, { to: 'delivered' })
  await rejectsWith(transitionContribution(contribution.id, { to: 'confirmed' }), 403, 'SELF_CONFIRMATION')

  setSessionUser(U.khanh)
  assert.equal((await transitionContribution(contribution.id, { to: 'confirmed' })).status, 'confirmed')

  const detail = await getProject(created.id)
  assert.deepEqual([detail.needs[0].committedQty, detail.needs[0].confirmedQty], [150, 150])
  assert.deepEqual(
    detail.auditLog.map((a) => a.toState),
    ['draft', 'pending_verification', 'published', 'committed', 'delivered', 'confirmed'],
  )
})

test('người không phải người xác minh mở hàng chờ → 403', async () => {
  setSessionUser(U.an)
  await rejectsWith(getVerificationQueue(), 403, 'NOT_VERIFIER')
})

test('bản nháp bị ẩn với người ngoài dự án → 404', async () => {
  setSessionUser(U.khanh)
  const created = await createProject(draftInput())
  setSessionUser(U.hung)
  await rejectsWith(getProject(created.id), 404, 'PROJECT_NOT_FOUND')
})

test('Q-03 xoá bản nháp: chỉ người điều phối, chỉ bản nháp; xoá xong không mở lại được', async () => {
  setSessionUser(U.khanh)
  const created = await createProject(draftInput())
  setSessionUser(U.hung)
  await rejectsWith(deleteProject(created.id), 404, 'PROJECT_NOT_FOUND')
  setSessionUser(U.khanh)
  await rejectsWith(deleteProject(DEMO_IDS.projects.hoaMai), 409, 'PROJECT_NOT_DRAFT')
  await deleteProject(created.id)
  await rejectsWith(getProject(created.id), 404, 'PROJECT_NOT_FOUND')
})

test('chế độ "máy chủ lỗi" → 503 và không ghi gì vào dữ liệu', async () => {
  setSessionUser(U.khanh)
  const before = (await listProjects()).total
  await rejectsWith(createProject(draftInput(), 'error'), 503, 'SERVICE_UNAVAILABLE')
  verifierFixture()
  assert.equal((await getVerificationQueue()).length, 1, 'chỉ còn đúng dự án mẫu đang chờ')
  assert.equal((await listProjects()).total, before)
})

test('dữ liệu giữ lại giữa các lần gọi, và đặt lại thì về dữ liệu mẫu', async () => {
  setSessionUser(U.khanh)
  const created = await createProject(draftInput())
  assert.equal((await getProject(created.id)).name, 'Góc sách thiếu nhi khu phố 2')

  resetMockData()
  await rejectsWith(getProject(created.id), 404, 'PROJECT_NOT_FOUND')
})

test('vòng đời: chốt sổ cần mọi đóng góp có kết cục; huỷ cần lý do và ghi vết', async () => {
  const P = DEMO_IDS.projects
  setSessionUser(U.an)
  const report = { report: 'Đã trao đủ vở và sách giáo khoa cho 40 em, kèm biên nhận của nhà trường.' }
  await rejectsWith(completeProject(P.sachGiaoKhoa, report), 409, 'OPEN_CONTRIBUTIONS')
  const open = (await getProject(P.sachGiaoKhoa)).contributions.filter((c) => c.status === 'delivered')
  for (const c of open) await transitionContribution(c.id, { to: 'confirmed', note: 'Đã nhận đủ' })
  const done = await completeProject(P.sachGiaoKhoa, report)
  assert.equal(done.status, 'completed')
  assert.equal(done.report, report.report)
  await rejectsWith(startProject(P.sachGiaoKhoa), 409, 'PROJECT_NOT_PUBLISHED')

  setSessionUser(U.khanh)
  await rejectsWith(cancelProject(P.hoaMai, { reason: 'bận' }), 422, 'REASON_REQUIRED')
  // C5: đã có khoản Đã xác nhận thì bắt buộc phương án xử lý, và phương án công khai cùng lý do.
  await rejectsWith(cancelProject(P.hoaMai, { reason: 'Mái ấm đã được đơn vị khác tài trợ đủ.' }), 422, 'VALIDATION_FAILED')
  const plan = 'Gạo và sữa đã nhận chuyển cho bếp ăn phường Linh Trung.'
  const cancelled = await cancelProject(P.hoaMai, { reason: 'Mái ấm đã được đơn vị khác tài trợ đủ.', dispositionPlan: plan })
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.dispositionPlan, plan)
  assert.equal(cancelled.auditLog.find((e) => e.entityType === 'project' && e.toState === 'cancelled')?.reason, 'Mái ấm đã được đơn vị khác tài trợ đủ.')
  assert.ok(!cancelled.contributions.some((c) => c.status === 'committed'), 'cam kết chưa bàn giao được giải phóng')
  assert.ok((await listProjects({ status: 'cancelled' })).items.some((p) => p.id === P.hoaMai), 'dự án huỷ vẫn công khai')
})

test('SCRUM-26: mock bảng tin dùng quyền và giới hạn nội dung của HTTP', async () => {
  const projectId = DEMO_IDS.projects.hoaMai
  const body = 'Thứ Bảy 9h tập kết ở mái ấm, cần 5 bạn phụ bếp.'
  for (const actor of [U.an, U.mai]) {
    setSessionUser(actor)
    assert.equal((await getProject(projectId)).permissions.actions.postUpdate, false)
    await rejectsWith(postUpdate(projectId, { body }), 403, 'NOT_COORDINATOR')
  }
  setSessionUser(U.khanh)
  await rejectsWith(postUpdate(projectId, { body: ' ' + 'a'.repeat(2000) }), 400, 'BAD_REQUEST')
  await rejectsWith(postUpdate(projectId, { body: ' ' + 'a'.repeat(19) + ' ' }), 422, 'UPDATE_TOO_SHORT')
  const update = await postUpdate(projectId, { body: `  ${body}  ` })
  assert.equal(update.body, body)
  assert.equal(update.author.id, U.khanh)
  assert.equal((await getProject(projectId)).updates[0].id, update.id)
})

test('SCRUM-54/55: chủ xử lý khoản cũ, chi mới có hiệu lực ngay và chứng từ được mở đúng quyền', async () => {
  const projectId = DEMO_IDS.projects.hoaMai
  const needItemId = DEMO_IDS.needs.gas
  const store = readStore()
  store.needs.find((n) => n.id === needItemId)!.unit = 'VND'
  const pending = store.expenses.find((e) => e.projectId === projectId && e.status === 'pending')!
  writeStore(store)
  const png = new Blob([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' })
  setSessionUser(null)
  await rejectsWith(uploadReceipt(projectId, png, 'a.png'), 401, 'AUTH_REQUIRED')
  setSessionUser(U.mai)
  await rejectsWith(uploadReceipt(projectId, png, 'a.png'), 403, 'NOT_COORDINATOR')
  setSessionUser(U.khanh)
  const proof = await uploadReceipt(projectId, png, 'a.png')
  const input = { needItemId, amount: 60, description: 'Mua thêm 1 bình gas mini cho nồi canh', receiptFileId: proof.id }
  setSessionUser(null)
  await rejectsWith(getFile(proof.id), 404, 'FILE_NOT_FOUND')
  setSessionUser(U.khanh)
  await rejectsWith(recordExpense(projectId, input), 409, 'PENDING_LEGACY_EXPENSES')
  await rejectsWith(reviewExpense(pending.id, { decision: 'reject' }), 422, 'REASON_REQUIRED')
  assert.equal((await reviewExpense(pending.id, { decision: 'approve' })).reviewedBy?.id, U.khanh)
  await rejectsWith(recordExpense(projectId, { ...input, receiptFileId: crypto.randomUUID() }), 422, 'INVALID_RECEIPT_FILE')
  await rejectsWith(recordExpense(projectId, { ...input, amount: 61 }), 409, 'EXCEEDS_BALANCE')
  const recorded = await recordExpense(projectId, input)
  assert.equal(recorded.status, 'approved')
  assert.equal(recorded.reviewedBy, null)
  await rejectsWith(recordExpense(projectId, input), 422, 'INVALID_RECEIPT_FILE')
  const nextProof = await uploadReceipt(projectId, png, 'b.png')
  await rejectsWith(recordExpense(projectId, { ...input, amount: 1, receiptFileId: nextProof.id }), 409, 'EXCEEDS_BALANCE')
  setSessionUser(null)
  assert.deepEqual((await getProject(projectId)).expenses.find((e) => e.id === recorded.id)?.receipt, proof)
  assert.equal((await getFile(proof.id)).type, 'image/png')
  const hidden = readStore()
  hidden.projects.find((project) => project.id === projectId)!.hiddenAt = '2026-09-15T00:00:00Z'
  writeStore(hidden)
  setSessionUser(U.khanh)
  assert.equal((await getProject(projectId)).expenses.find((e) => e.id === recorded.id)?.receipt, null)
  await rejectsWith(getFile(proof.id), 404, 'FILE_NOT_FOUND')
})

test('đánh giá AI ở bản chạy thử: kiểm quyền như backend, rồi báo không có máy chủ AI', async () => {
  const P = DEMO_IDS.projects
  setSessionUser(U.an)
  await rejectsWith(requestAiAssessment(P.boKenh, { expectedSubmissionNo: null }), 404, 'PROJECT_NOT_FOUND')
  verifierFixture()
  await rejectsWith(requestAiAssessment(P.hoaMai, { expectedSubmissionNo: null }), 409, 'PROJECT_NOT_PENDING')
  await rejectsWith(requestAiAssessment(P.boKenh, { expectedSubmissionNo: (await getSubmissionHistory(P.boKenh)).activeSubmissionNo }), 503, 'AI_MODEL_UNAVAILABLE')
})

test('khoản tiền: chặn chủ dự án tự khai, cảnh báo trùng chỉ cho chủ dự án, xác nhận đúng một lần, tối đa 3 lần nộp lại', async () => {
  const P = DEMO_IDS.projects
  const gas = DEMO_IDS.needs.gas
  // Dự án Hoa Mai nhận tiền: có tài khoản và hạng mục tiền đã chuẩn VND.
  const store = readStore()
  store.projects.find((p) => p.id === P.hoaMai)!.payout = { bankCode: 'VCB', accountName: 'VO TUAN KHANH', accountNumber: '001' }
  const gasNeed = store.needs.find((n) => n.id === gas)!
  gasNeed.unit = 'VND'
  gasNeed.targetQty = 5_000_000
  writeStore(store)
  const png = (name = 'a.png') => ({ blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], { type: 'image/png' }), name })
  const key = () => crypto.randomUUID()

  setSessionUser(U.khanh)
  const owner = await getProject(P.hoaMai)
  assert.equal(owner.transferInstructions, null)
  assert.equal(owner.transferUnavailableReason, 'OWNER_CANNOT_CONTRIBUTE')
  await rejectsWith(submitMoney(P.hoaMai, { needItemId: gas, amountVnd: 100_000 }, png(), key()), 403, 'SELF_PLEDGE')

  setSessionUser(U.an)
  assert.deepEqual((await getProject(P.hoaMai)).transferInstructions?.eligibleNeedItemIds, [gas], 'chỉ hạng mục tiền VND còn thiếu')
  const first = await submitMoney(P.hoaMai, { needItemId: gas, amountVnd: 100_000, anonymous: true, transactionCode: 'FT1' }, png(), key())
  assert.equal(first.submissionNo, 1)
  const second = await submitMoney(P.hoaMai, { needItemId: gas, amountVnd: 50_000, transactionCode: 'FT1' }, png('b.png'), key())
  assert.equal(((await listMyMoney()).find((m) => m.id === second.id))?.duplicate, null, 'người góp không thấy cảnh báo trùng')
  await rejectsWith(actOnMoney(first.id, { action: 'confirm' }), 403, 'SELF_CONFIRMATION')

  setSessionUser(U.khanh)
  const queue = await listProjectMoney(P.hoaMai)
  assert.deepEqual(queue.find((m) => m.id === second.id)?.duplicate, { image: true, transactionCode: true })
  const before = (await getProject(P.hoaMai)).needs.find((n) => n.id === gas)!.confirmedQty
  await actOnMoney(first.id, { action: 'confirm' })
  await rejectsWith(actOnMoney(first.id, { action: 'confirm' }), 409, 'INVALID_TRANSITION')
  assert.equal((await getProject(P.hoaMai)).needs.find((n) => n.id === gas)!.confirmedQty, before + 100_000, 'tổng thu tăng đúng một lần')
  const firstBill = queue.find((m) => m.id === first.id)!.proofs[0].image
  const waitingBill = queue.find((m) => m.id === second.id)!.proofs[0].image
  const own = await recordOwnContribution(P.hoaMai, { needItemId: gas, quantity: 1, idempotencyKey: key() }, png().blob)
  setSessionUser(null)
  const history = await getMoneyHistory(P.hoaMai)
  assert.equal(history.find((row) => row.id === first.id)?.donorName, 'Nhà hảo tâm ẩn danh')
  assert.equal(history.find((row) => row.id === first.id)?.publicImage?.id, firstBill.id)
  assert.equal(history.find((row) => row.id === own.id)?.publicImage?.id, own.id)
  assert.deepEqual(await (await getFile(firstBill.id)).arrayBuffer(), await png().blob.arrayBuffer())
  assert.deepEqual(await (await getOwnerContributionProof(own.id)).arrayBuffer(), await png().blob.arrayBuffer())
  await rejectsWith(getFile(waitingBill.id), 404, 'FILE_NOT_FOUND')
  setSessionUser(U.khanh)

  await rejectsWith(actOnMoney(second.id, { action: 'request_info', reason: ' ' }), 422, 'REASON_REQUIRED')
  await actOnMoney(second.id, { action: 'request_info', reason: 'Ảnh mờ' })
  setSessionUser(U.an)
  for (let i = 0; i < 3; i++) {
    assert.equal((await resubmitMoney(second.id, {}, png('c.png'))).status, 'submitted')
    setSessionUser(U.khanh)
    await actOnMoney(second.id, { action: 'request_info', reason: 'Vẫn mờ' })
    setSessionUser(U.an)
  }
  assert.equal((await resubmitMoney(second.id, {}, png('d.png'))).status, 'rejected', 'lần nộp lại thứ 4 tự chuyển Bị từ chối')
  await rejectsWith(actOnMoney(second.id, { action: 'withdraw' }), 409, 'INVALID_TRANSITION')
})

test('khách nhận lý do đăng nhập và không đọc lịch sử xác minh với vai người góp', async () => {
  setSessionUser(null)
  const detail = await getProject(DEMO_IDS.projects.hoaMai)
  assert.equal(detail.transferUnavailableReason, 'LOGIN_REQUIRED')
  assert.equal(detail.transferInstructions, null)
  setSessionUser(U.an)
  await rejectsWith(getSubmissionHistory(DEMO_IDS.projects.hoaMai), 404, 'PROJECT_NOT_FOUND')
})

test('đề nghị sửa mock trả lỗi theo index của patch và giữ mã xung đột khi đã xử lý', async () => {
  const projectId = DEMO_IDS.projects.hoaMai
  setSessionUser(U.khanh)
  await assert.rejects(submitChangeRequest(projectId, {
    needItems: [{ id: DEMO_IDS.needs.gas, targetQty: 10_000_001 }],
  }), (error: ApiError) => error.status === 422 && !!error.details?.['needItems.0.targetQty'])
  const request = await submitChangeRequest(projectId, { goal: '  Sách  ', address: projectAddress })
  assert.equal(request.proposed.goal, 'Sách')
  await withdrawChangeRequest(projectId, request.id)
  await rejectsWith(withdrawChangeRequest(projectId, request.id), 409, 'CHANGE_REQUEST_NOT_PENDING')
  verifierFixture()
  await rejectsWith(reviewChangeRequest(projectId, request.id, { decision: 'approve' }), 409, 'CHANGE_REQUEST_NOT_PENDING')
})

test('mock tạo và sửa nháp phân biệt mục tiêu quá dài với mục tiêu trống', async () => {
  setSessionUser(U.khanh)
  const input = { ...draftInput(), goal: '  a  ' }
  const draft = await createProject(input)
  assert.equal(draft.goal, 'a')
  const tooLong = { ...input, goal: 'x'.repeat(2001) }
  await rejectsWith(createProject(tooLong), 400, 'BAD_REQUEST')
  await rejectsWith(updateProject(draft.id, tooLong), 400, 'BAD_REQUEST')
  await rejectsWith(updateProject(draft.id, { ...input, goal: ' ' }), 422, 'VALIDATION_FAILED')
})

test('duyệt đề nghị mock kiểm lại vòng đời và bản công khai trước khi ghi', async () => {
  const projectId = DEMO_IDS.projects.hoaMai
  setSessionUser(U.khanh)
  const request = await submitChangeRequest(projectId, { goal: 'Góp sách', address: projectAddress })
  const changeProject = (patch: Partial<{ goal: string; status: 'completed' | 'published' }>) => {
    const store = readStore()
    Object.assign(store.projects.find((p) => p.id === projectId)!, patch)
    writeStore(store)
  }
  verifierFixture()
  changeProject({ status: 'completed' })
  await rejectsWith(reviewChangeRequest(projectId, request.id, { decision: 'approve' }), 409, 'PROJECT_NOT_ACCEPTING')
  changeProject({ status: 'published', goal: 'Mục tiêu đã cập nhật' })
  await rejectsWith(reviewChangeRequest(projectId, request.id, { decision: 'approve' }), 409, 'PROJECT_CONTENT_CHANGED')
  assert.equal((await getChangeRequest(projectId, request.id)).status, 'pending')
  assert.equal((await getProject(projectId)).goal, 'Mục tiêu đã cập nhật')
})

test('gửi bill mock lặp cùng actor, dự án và khóa trả cùng biên nhận, kể cả khi gửi đồng thời', async () => {
  const projectId = DEMO_IDS.projects.hoaMai
  const needItemId = DEMO_IDS.needs.gas
  const store = readStore()
  const project = store.projects.find((p) => p.id === projectId)!
  project.payout = { bankCode: 'VCB', accountName: 'TEST ONLY', accountNumber: '001' }
  const need = store.needs.find((n) => n.id === needItemId)!
  Object.assign(need, { unit: 'VND', targetQty: 5_000_000, moneyUnitReviewRequired: false })
  const otherProjectId = crypto.randomUUID()
  const otherNeedId = crypto.randomUUID()
  store.projects.push({ ...project, id: otherProjectId })
  store.needs.push({ ...need, id: otherNeedId, projectId: otherProjectId })
  writeStore(store)

  const key = crypto.randomUUID()
  const meta = { needItemId, amountVnd: 100_000, transactionCode: ' FT1 ', transferTime: '2026-09-15T12:00:00+07:00' }
  const image = (byte = 1) => ({ blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, byte])], { type: 'image/png' }), name: 'bill.png' })
  setSessionUser(U.an)
  const [receipt, retry] = await Promise.all([
    submitMoney(projectId, meta, image(), key),
    submitMoney(projectId, { ...meta, anonymous: false, transactionCode: 'FT1', transferTime: '2026-09-15T05:00:00Z' }, image(), key),
  ])
  assert.deepEqual(retry, receipt)
  assert.equal((await listMyMoney()).length, 1)
  await rejectsWith(submitMoney(projectId, { ...meta, amountVnd: 200_000 }, image(), key), 409, 'IDEMPOTENCY_KEY_REUSED')
  await rejectsWith(submitMoney(projectId, meta, image(2), key), 409, 'IDEMPOTENCY_KEY_REUSED')
  assert.notEqual((await submitMoney(otherProjectId, { ...meta, needItemId: otherNeedId }, image(), key)).id, receipt.id)
  setSessionUser(U.mai)
  assert.notEqual((await submitMoney(projectId, meta, image(), key)).id, receipt.id)

  const current = readStore()
  current.projects.find((p) => p.id === projectId)!.status = 'completed'
  writeStore(current)
  setSessionUser(U.an)
  assert.deepEqual(await submitMoney(projectId, meta, image(), key), receipt)
  await rejectsWith(submitMoney(projectId, meta, image(), crypto.randomUUID()), 409, 'PROJECT_NOT_ACCEPTING')
})

test('mock chấp nhận bill trên hạng mục VND đang mở dù chưa có hướng dẫn', async () => {
  const projectId = DEMO_IDS.projects.hoaMai
  const needItemId = DEMO_IDS.needs.gas
  const store = readStore()
  store.projects.find((p) => p.id === projectId)!.payout = null
  Object.assign(store.needs.find((n) => n.id === needItemId)!, { unit: 'VND', targetQty: 5_000_000, moneyUnitReviewRequired: false })
  writeStore(store)
  setSessionUser(U.an)
  const detail = await getProject(projectId)
  assert.equal(detail.transferUnavailableReason, 'PAYOUT_NOT_VERIFIED')
  assert.equal(detail.transferInstructions, null)
  assert.deepEqual(detail.moneyContributionNeedIds, [needItemId])
  const image = { blob: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1])], { type: 'image/png' }), name: 'bill.png' }
  const payload = { needItemId, amountVnd: 100_000 }
  assert.equal((await submitMoney(projectId, payload, image, crypto.randomUUID())).status, 'submitted')
  await rejectsWith(submitMoney(DEMO_IDS.projects.boKenh, payload, image, crypto.randomUUID()), 404, 'PROJECT_NOT_FOUND')
  await rejectsWith(submitMoney(projectId, { ...payload, needItemId: crypto.randomUUID() }, image, crypto.randomUUID()), 404, 'NEED_NOT_FOUND')
  verifierFixture()
  await rejectsWith(submitMoney(projectId, payload, image, crypto.randomUUID()), 403, 'USER_ROLE_REQUIRED')

  const current = readStore()
  current.needs.find((n) => n.id === needItemId)!.moneyUnitReviewRequired = true
  writeStore(current)
  setSessionUser(U.an)
  assert.deepEqual((await getProject(projectId)).moneyContributionNeedIds, [])
  await rejectsWith(submitMoney(projectId, payload, image, crypto.randomUUID()), 409, 'PROJECT_NOT_ACCEPTING')
})
