import { expect, test, type Locator, type Page } from '@playwright/test'
import { startLocalServers, stopLocalServers } from './local-servers.ts'
import { E2E_LEGACY_DRAFT_ID, E2E_PASSWORD, E2E_PROJECT_ADDRESS } from './fixtures.ts'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'

test.beforeAll(async () => { test.setTimeout(120_000); await startLocalServers() })
test.afterAll(stopLocalServers)

type LoginResult = {
  token: string
  user: { id: string; name: string; role: import('@gomnang/domain/types.ts').Role }
}

test('người góp gửi số tiền và bill trên màn 375 px, khoản mới chỉ hiện ở dashboard riêng', async ({ page, browser }) => {
  const apiLogin = async (email: string) => {
    const result = await page.request.post('/api/auth/login', { data: { email, password: E2E_PASSWORD } })
    expect(result.status()).toBe(200)
    return { authorization: `Bearer ${((await result.json()) as LoginResult).token}` }
  }
  const owner = await apiLogin('khanh@gomnang.test')
  const verifier = await apiLogin('tam@gomnang.test')
  const created = await page.request.post('/api/projects', {
    headers: owner,
    data: {
      name: 'E2E tiền sách cho điểm trường', goal: 'Mua sách cho thư viện điểm trường trong tháng này',
      address: E2E_PROJECT_ADDRESS, beneficiaryGroup: 'Học sinh',
      startDate: '2026-09-14', endDate: '2027-02-01',
      payout: { bankCode: 'VCB', accountName: 'TEST ONLY', accountNumber: '009008000' },
      needItems: [{ label: 'Tiền mua sách', unit: 'VND', kind: 'money', targetQty: 100_000 }],
    },
  })
  expect(created.status()).toBe(201)
  const url = `/api/projects/${(await created.json()).id}`
  expect((await page.request.post(url + '/submit', { headers: owner })).status()).toBe(200)
  expect((await page.request.post(url + '/claim', { headers: verifier, data: { expectedSubmissionNo: 1 } })).status()).toBe(404)
  expect((await page.request.post(url + '/review', { headers: verifier, data: {
    decision: 'approve', expectedSubmissionNo: 1,
  } })).status()).toBe(200)
  await page.setViewportSize({ width: 375, height: 812 })
  await loginAs(page, 'an@gomnang.test')
  await page.route('**' + url, async (route) => {
    const response = await route.fetch()
    const detail = await response.json()
    await route.fulfill({ response, json: { ...detail, transferInstructions: null, transferUnavailableReason: 'PAYOUT_NOT_VERIFIED' } })
  })
  await page.goto(url.replace('/api', ''))
  const card = page.getByRole('listitem').filter({ hasText: 'Tiền mua sách' }).filter({ has: page.getByRole('button', { name: 'Tôi đã góp tiền' }) })
  await expect(card.getByText(/đã xác nhận\s*0/)).toBeVisible()
  await expect(card.getByRole('button', { name: 'Xem hướng dẫn chuyển khoản' })).toHaveCount(0)
  await card.getByRole('button', { name: 'Tôi đã góp tiền' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tôi đã góp tiền' })
  const amount = dialog.getByLabel('Số tiền đã chuyển (VND)')
  await dialog.getByLabel('Ảnh bill').setInputFiles({
    name: 'bill.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFIcAAAAASUVORK5CYII=', 'base64'),
  })
  const send = dialog.getByRole('button', { name: 'Gửi ảnh bill' })
  await amount.fill('-125.000')
  await send.click()
  await expect(amount).toHaveAttribute('aria-invalid', 'true')
  await expect(amount).toHaveValue('-125.000')
  await expect(dialog.getByText('bill.png', { exact: true })).toBeVisible()
  await amount.fill('125.000')
  const uploaded = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`${url}/money-contributions`))
  await send.click()
  const upload = await uploaded
  expect(upload.status()).toBe(201)
  await expect(page.getByText('Đã gửi, chờ chủ dự án xác nhận.')).toBeVisible()
  await expect(card.getByText(/đã xác nhận\s*0/)).toBeVisible()
  await page.unrouteAll({ behavior: 'wait' })

  // Phản hồi từ BE đời trước vẫn mở wizard, không được tự đổi dấu trừ hoặc dấu phẩy thành chữ số.
  await page.route('**' + url, async (route) => {
    const response = await route.fetch()
    const detail = await response.json()
    delete detail.moneyContributionNeedIds
    await route.fulfill({ response, json: detail })
  })
  await page.reload()
  await page.getByRole('button', { name: 'Góp tiền', exact: true }).click()
  const wizard = page.getByRole('dialog', { name: 'Góp tiền' })
  const wizardAmount = wizard.getByLabel('Số tiền (VND)')
  const nextStep = wizard.getByRole('button', { name: 'Xem cách chuyển khoản' })
  for (const invalid of ['', '-125.000', '1,5', '1.5', '9007199254740992']) {
    await wizardAmount.fill(invalid)
    await nextStep.click()
    await expect(wizardAmount).toHaveAttribute('aria-invalid', 'true')
    await expect(wizardAmount).toHaveValue(invalid)
  }
  await wizardAmount.fill('125.000')
  await nextStep.click()
  await expect(wizard.getByText(/125\.000/).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(wizard).toHaveCount(0)
  await page.unrouteAll({ behavior: 'wait' })
  await page.reload()
  await card.getByRole('button', { name: 'Xem hướng dẫn chuyển khoản' }).click()
  const instructions = page.getByRole('dialog', { name: 'Hướng dẫn chuyển khoản' })
  await expect(instructions.getByText('009008000')).toBeVisible()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await instructions.getByRole('button', { name: 'Sao chép số tài khoản' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('009008000')
  await page.goto('/me')
  const myContribution = page.locator('section[aria-labelledby="my-contributions-title"]').getByRole('listitem')
    .filter({ hasText: 'Tiền mua sách' })
  await expect(myContribution.getByText('Chờ xác nhận')).toBeVisible()
  await expect(myContribution).toContainText(/125[.,\s]000/)
  expect((await page.request.post(url + '/start', { headers: owner })).status()).toBe(200)
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(url.replace('/api', '') + '?tab=reconcile')
  await expect(page.getByRole('tab', { name: 'Đối soát' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText(/Còn.*1.*khoản tiền cần đối soát/)).toBeVisible()
  const complete = await page.request.post(url + '/complete', { headers: owner, data: { report: 'Báo cáo dự án thu mua sách cho học sinh tại điểm trường.' } })
  expect(complete.status()).toBe(409)
  expect((await complete.json()).error.code).toBe('PENDING_MONEY_CONTRIBUTIONS')
  await page.getByRole('button', { name: 'Yêu cầu bổ sung', exact: true }).click()
  const requestInfo = page.getByRole('dialog', { name: 'Yêu cầu bổ sung' })
  await requestInfo.getByLabel('Cần bổ sung gì').fill('Vui lòng gửi lại bill có thông tin đầy đủ.')
  await requestInfo.getByRole('button', { name: 'Gửi yêu cầu' }).click()
  await expect(requestInfo).toHaveCount(0)

  await loginAs(page, 'an@gomnang.test')
  await page.goto('/me')
  const money = page.getByRole('region', { name: 'Khoản tiền tôi đã góp' })
  await money.getByRole('button', { name: /Nộp lại ảnh/ }).click()
  const resubmit = page.getByRole('dialog', { name: /Nộp lại ảnh/ })
  const latestPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
  await resubmit.getByLabel('Ảnh giao dịch').setInputFiles({ name: 'bill-moi.png', mimeType: 'image/png', buffer: latestPng })
  await resubmit.getByRole('button', { name: 'Gửi cho chủ dự án' }).click()
  await expect(resubmit).toHaveCount(0)

  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(url.replace('/api', '') + '?tab=reconcile')
  await expect(page.getByText(/lần nộp 2/)).toBeVisible()
  await page.getByRole('button', { name: 'Xác nhận', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: /Xác nhận đã nhận/ })
  await expect(confirm.getByRole('checkbox')).toHaveCount(0)
  await confirm.getByRole('button', { name: 'Xác nhận đã nhận' }).click()
  await expect(confirm).toHaveCount(0)

  const guest = await browser.newPage()
  try {
    await guest.goto(url.replace('/api', '') + '?tab=ledger')
    const loadedBill = guest.waitForResponse((response) => new URL(response.url()).pathname.startsWith('/api/files/') && response.ok())
    await guest.getByRole('button', { name: 'Xem bill chuyển khoản' }).click()
    // Đọc lại URL thành công để kiểm byte ảnh bằng APIRequestContext, độc lập với bộ đệm ảnh của Chromium.
    const bill = await guest.request.get((await loadedBill).url())
    expect(bill.status()).toBe(200)
    expect(await bill.body()).toEqual(latestPng)
    const image = guest.getByRole('dialog').getByRole('img', { name: 'Chứng từ bill-chuyen-khoan.png' })
    await expect(image).toBeVisible()
    await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1)
  } finally {
    await guest.close()
  }

  // Dữ liệu giao dịch độc lập: rút khoản đang chờ, không huỷ khoản đã xác nhận ở trên.
  const donor = await apiLogin('an@gomnang.test')
  const extra = await publishedFixture(page, 'money')
  const form = new FormData()
  form.set('metadata', JSON.stringify({ needItemId: extra.needId, amountVnd: 34000 }))
  form.set('image', new Blob([new Uint8Array(latestPng)], { type: 'image/png' }), 'bill-rut.png')
  const pending = await page.request.post(`${extra.base}/money-contributions`, {
    headers: { ...donor, 'Idempotency-Key': crypto.randomUUID() }, multipart: form,
  })
  expect(pending.status()).toBe(201)
  await loginAs(page, 'an@gomnang.test')
  await page.goto('/me')
  const row = page.getByRole('region', { name: 'Khoản tiền tôi đã góp' }).getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: extra.name, exact: true }) })
  await row.getByRole('button', { name: 'Rút khoản này' }).click()
  await page.getByRole('dialog', { name: /^Rút khoản/ }).getByRole('button', { name: 'Rút khoản này' }).click()
  await expect(page.getByText('Đã rút khoản tiền.', { exact: true })).toBeVisible()
  await page.reload()
  await expect(row.getByRole('list', { name: 'Trạng thái: Đã rút' })).toBeVisible()
})

async function loginAs(page: Page, email: string) {
  const account = page.getByRole('button', { name: /^Tài khoản:/ })
  if (await account.isVisible()) {
    await account.click()
    await page.getByRole('menuitem', { name: 'Đăng xuất' }).click()
    await expect(account).toHaveCount(0)
  }
  await page.goto('/login')
  await page.getByLabel(/^Email/).fill(email)
  await page.getByLabel(/^Mật khẩu/).fill(E2E_PASSWORD)
  const pending = page.waitForResponse((response) => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  const response = await pending
  expect(response.status()).toBe(200)
  const session = (await response.json()) as LoginResult
  await expect(page.getByRole('button', { name: `Tài khoản: ${session.user.name}` })).toBeVisible()
}

test('SCRUM-65–68/73/81: báo cáo dự án, admin xử lý, khóa rồi mở khóa tài khoản', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const text = `Cần kiểm tra thông tin dự án mẫu trong thử nghiệm ${crypto.randomUUID().slice(0, 8)}.`
  await page.setViewportSize({ width: 390, height: 844 })
  await loginAs(page, 'an@gomnang.test')
  await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}`)
  await page.getByRole('button', { name: 'Báo cáo dự án', exact: true }).click()
  const report = page.getByRole('dialog')
  await report.getByLabel('Loại báo cáo').selectOption('thong_tin_sai')
  await report.getByLabel('Mô tả vấn đề').fill(text)
  await report.getByRole('button', { name: 'Gửi báo cáo' }).click()
  await expect(report).toHaveCount(0)
  await page.getByRole('button', { name: 'Báo cáo dự án', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Mô tả vấn đề').fill(text)
  await page.getByRole('dialog').getByRole('button', { name: 'Gửi báo cáo' }).click()
  await expect(page.getByRole('dialog').getByText(/đã có báo cáo đang chờ/i)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/me/reports')
  await expect(page.getByText(text)).toBeVisible()
  const admin = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  try {
    await loginAs(admin, 'admin@e2e.test')
    await admin.goto('/admin/reports?category=thong_tin_sai')
    await expect(admin.getByLabel('Loại')).toHaveValue('thong_tin_sai')
    const row = admin.getByRole('row').filter({ hasText: text })
    await row.getByRole('button', { name: 'Bỏ qua' }).click()
    await admin.getByRole('dialog').getByLabel('Lý do').fill('Thông tin đã được đối chiếu, không cần ẩn.')
    await admin.getByRole('dialog').getByRole('button', { name: 'Bỏ qua' }).click()
    await expect(row).toHaveCount(0)
    await admin.goto('/admin/users?q=an%40gomnang.test&role=user&status=active')
    await expect(admin.getByLabel('Tên hoặc email')).toHaveValue('an@gomnang.test')
    await admin.getByRole('button', { name: /^Xem tài khoản/ }).click()
    const detail = admin.getByRole('dialog')
    await expect(detail.getByText(/Khoản tiền đang chờ/)).toBeVisible()
    await detail.getByRole('button', { name: 'Khóa tài khoản' }).click()
    await admin.getByLabel('Lý do').fill('Khóa thử trong kiểm thử tự động.')
    await admin.getByRole('dialog', { name: 'Khóa tài khoản?' }).getByRole('button', { name: 'Khóa tài khoản' }).click()
    await expect(detail.getByText(/Bị khóa/).first()).toBeVisible()
    await page.goto('/me')
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByText('Tài khoản đã bị khóa. Liên hệ quản trị viên để được hỗ trợ.')).toBeVisible()
    await expect(admin.getByRole('button', { name: /^Xem tài khoản/, includeHidden: true })).toHaveCount(0)
    await admin.keyboard.press('Escape')
    await expect(admin.getByRole('heading', { name: 'Danh sách tài khoản' })).toBeFocused()
    await admin.goto('/admin/users?q=an%40gomnang.test&role=user&status=locked')
    await admin.getByRole('button', { name: /^Xem tài khoản/ }).click()
    await detail.getByRole('button', { name: 'Mở khóa tài khoản' }).click()
    await admin.getByLabel('Lý do').fill('Đã kiểm tra xong, mở khóa lại.')
    await admin.getByRole('dialog', { name: 'Mở khóa tài khoản?' }).getByRole('button', { name: 'Mở khóa tài khoản' }).click()
    await expect(detail.getByText(/Hoạt động/).first()).toBeVisible()
    await expect(detail.getByText('Khóa', { exact: true })).toBeVisible()
    await expect(detail.getByText('Mở khóa', { exact: true })).toBeVisible()
  } finally { await admin.close() }
  await loginAs(page, 'an@gomnang.test')
})

test('SCRUM-26: chủ đăng cập nhật, bài thủ quỹ cũ vẫn đọc được qua HTTP', async ({ page, browser }) => {
  const url = `/projects/${DEMO_IDS.projects.hoaMai}?tab=updates`
  const postedBody = `Đợt phát cơm đã hoàn tất, nhóm đã bàn giao toàn bộ suất ăn cho mái ấm. ${crypto.randomUUID()}`
  await loginAs(page, 'mai@gomnang.test')
  await page.goto(url)
  const feed = page.getByRole('list', { name: 'Bảng tin dự án' })
  const legacy = feed.getByRole('listitem').filter({ hasText: 'Quỹ gas đã nhận 300 nghìn đồng' })
  await expect(legacy.getByRole('link', { name: 'Nguyễn Thị Mai' })).toBeVisible()
  await expect(legacy.getByText('Tài chính', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Đăng tin cập nhật')).toHaveCount(0)

  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(url)
  await page.getByLabel('Đăng tin cập nhật').fill(postedBody)
  await page.getByRole('button', { name: 'Đăng tin', exact: true }).click()
  await expect(feed.getByRole('listitem').first()).toContainText(postedBody)
  await expect(feed.getByRole('listitem').first().getByText('Điều phối', { exact: true })).toBeVisible()

  const guest = await browser.newPage()
  try {
    await guest.goto(url)
    const guestFeed = guest.getByRole('list', { name: 'Bảng tin dự án' })
    await expect(guestFeed.getByText(postedBody, { exact: true })).toBeVisible()
    await expect(guestFeed.getByRole('link', { name: 'Nguyễn Thị Mai', exact: true })).toBeVisible()
    await expect(guest.getByLabel('Đăng tin cập nhật')).toHaveCount(0)
  } finally {
    await guest.close()
  }
})

/** Người xác minh tự đánh dấu đủ danh mục kiểm — nút duyệt chỉ bật khi đủ. */
async function tickReviewChecklist(page: Page) {
  const approve = page.getByRole('button', { name: 'Duyệt và công khai' })
  await expect(approve).toBeDisabled()
  for (const box of await page.getByRole('group', { name: /Tự kiểm hồ sơ/ }).getByRole('checkbox').all()) await box.check()
  await expect(approve).toBeEnabled()
}

async function fillAddress(scope: Page | Locator) {
  await scope.getByLabel(/^Tỉnh\/thành phố/).selectOption(E2E_PROJECT_ADDRESS.provinceCode)
  await scope.getByLabel(/^Phường\/xã\/đặc khu/).selectOption(E2E_PROJECT_ADDRESS.wardCode)
  await scope.getByLabel(/^Địa chỉ chi tiết/).fill(E2E_PROJECT_ADDRESS.detail)
}

/** Người đang đăng nhập tạo bản nháp qua form thật; trả URL trang dự án. */
async function createDraft(page: Page, name: string, goal: string, need: { label: string; unit: string; qty: number }) {
  const futureDate = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10)
  await page.goto('/projects/new')
  await page.getByLabel('Tên dự án').fill(name)
  await page.getByLabel('Mục tiêu').fill(goal)
  await page.getByLabel('Nhóm thụ hưởng').selectOption({ label: 'Trẻ em tại mái ấm' })
  await fillAddress(page)
  await page.getByLabel('Ngày bắt đầu').fill(futureDate)
  await page.getByLabel('Ngày kết thúc').fill(futureDate)
  await page.locator('[id="needItems.0.label"]').fill(need.label)
  await page.locator('[id="needItems.0.unit"]').fill(need.unit)
  await page.locator('[id="needItems.0.targetQty"]').fill(String(need.qty))
  await page.getByRole('button', { name: 'Tạo bản nháp dự án' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  return page.url()
}

test('địa chỉ chuẩn trên màn 375 px: sửa nháp cũ, nộp xác minh và công khai thay đổi sau duyệt', async ({ page, browser }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await loginAs(page, 'khanh@gomnang.test')
  const path = `/projects/${E2E_LEGACY_DRAFT_ID}`
  await page.goto(path)
  const submitLegacy = page.waitForResponse((r) => r.url().endsWith(path + '/submit') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Gửi xác minh', exact: true }).click()
  const rejected = await submitLegacy
  expect(rejected.status()).toBe(422)
  expect((await rejected.json()).error.details.address).toBeTruthy()
  await page.getByRole('link', { name: 'Sửa dự án', exact: true }).click()
  await expect(page.getByText(/Địa điểm đang lưu/)).toContainText('Phường Linh Trung, TP. Thủ Đức')

  const wards = page.getByLabel(/^Phường\/xã\/đặc khu/)
  const province = page.getByLabel(/^Tỉnh\/thành phố/)
  const detail = page.getByLabel(/^Địa chỉ chi tiết/)
  await fillAddress(page)
  const oldWardsPath = '/api/locations/provinces/01/wards'
  const oldWardsPattern = `**${oldWardsPath}`
  await page.route(oldWardsPattern, (route) => route.fulfill({ status: 503, json: {
    error: { code: 'SERVICE_UNAVAILABLE', message: 'Thử tải lại phường/xã.' },
  } }))
  await province.selectOption('01')
  await expect(wards).toHaveValue('')
  await expect(detail).toHaveValue(E2E_PROJECT_ADDRESS.detail)
  const retryWards = page.getByRole('button', { name: 'Tải lại phường/xã' })
  await expect(retryWards).toBeVisible()
  await page.unroute(oldWardsPattern)
  await retryWards.click()
  await expect(wards).toBeEnabled()
  await expect(wards.locator('option[value="26800"]')).toHaveCount(0)
  await fillAddress(page)
  let releaseOldWards!: () => void
  const allowOldWards = new Promise<void>((resolve) => { releaseOldWards = resolve })
  await page.route(oldWardsPattern, async (route) => {
    await allowOldWards
    await route.continue()
  })
  const oldWardsRequested = page.waitForRequest((request) => request.url().endsWith(oldWardsPath))
  const oldWardsArrived = page.waitForResponse((response) => response.url().endsWith(oldWardsPath))
  try {
    await province.selectOption('01')
    await oldWardsRequested
    await fillAddress(page)
  } finally {
    releaseOldWards()
  }
  expect((await oldWardsArrived).status()).toBe(200)
  await page.unroute(oldWardsPattern)
  await expect(wards).toHaveValue('26800')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByRole('heading', { name: 'Dự án nháp trước cập nhật địa chỉ' })).toBeVisible()
  const before = (await page.getByText(/^Điểm trường Linh Xuân,/).innerText()).trim()
  await page.getByRole('link', { name: 'Sửa dự án', exact: true }).click()
  await expect(province).toHaveValue('79')
  await expect(wards).toHaveValue('26800')
  await expect(detail).toHaveValue(E2E_PROJECT_ADDRESS.detail)
  await page.goto(path)
  const submitted = page.waitForResponse((r) => r.url().endsWith(path + '/submit') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Gửi xác minh', exact: true }).click()
  expect((await submitted).status()).toBe(200)

  const verifierLogin = await page.request.post('/api/auth/login', { data: { email: 'tam@gomnang.test', password: E2E_PASSWORD } })
  const verifierHeaders = { authorization: `Bearer ${((await verifierLogin.json()) as LoginResult).token}` }
  expect((await page.request.post('/api' + path + '/review', { headers: verifierHeaders, data: { decision: 'approve', expectedSubmissionNo: 1 } })).status()).toBe(200)
  await page.goto(path)
  await page.getByRole('button', { name: 'Đề nghị sửa', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Địa chỉ chi tiết/).fill('Cổng phụ thư viện')
  await dialog.getByRole('button', { name: 'Gửi đề nghị' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Địa điểm trước', { exact: true })).toBeVisible()

  const guestContext = await browser.newContext({ viewport: { width: 375, height: 812 } })
  try {
    const guest = await guestContext.newPage()
    await guest.goto(path)
    await expect(guest.getByText(before, { exact: true })).toBeVisible()
    await loginAs(page, 'tam@gomnang.test')
    await page.goto('/verify/change-requests')
    await page.getByRole('button', { name: 'So sánh và duyệt' }).click()
    const row = dialog.getByRole('row', { name: /Địa điểm/ })
    await expect(row.getByRole('cell', { name: before, exact: true })).toBeVisible()
    await expect(row.getByRole('cell', { name: /^Cổng phụ thư viện,/ })).toBeVisible()
    await dialog.getByRole('button', { name: 'Duyệt thay đổi' }).click()
    await expect(dialog).toHaveCount(0)
    await guest.reload()
    await expect(guest.getByText(/^Cổng phụ thư viện,/)).toBeVisible()
  } finally {
    await guestContext.close()
  }
})

test('mục tiêu ngắn và chỉ tiêu hiện vật trên 10 triệu qua tạo, sửa và gửi xác minh', async ({ page }) => {
  await loginAs(page, 'khanh@gomnang.test')
  const name = `E2E giới hạn chỉ tiêu ${Date.now()}`
  const url = await createDraft(page, name, 'Sách', { label: 'Sách', unit: 'cuốn', qty: 10_000_001 })
  await page.goto(url + '/edit')
  const goalField = page.getByLabel('Mục tiêu')
  const paddedMaxGoal = ' ' + 'a'.repeat(2000) + ' '
  await goalField.fill(paddedMaxGoal)
  await expect(goalField).toHaveValue(paddedMaxGoal)
  await goalField.fill('Góp sách')
  const qty = page.locator('[id="needItems.0.targetQty"]')
  await expect(qty).toHaveValue('10000001')
  const kinds = page.getByRole('radiogroup', { name: 'Loại nhu cầu của hạng mục 1' })
  await kinds.getByRole('radio', { name: 'Tiền' }).click()
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(qty).toHaveAccessibleDescription(/Mỗi hạng mục tiền tối đa 10\.000\.000 VND\./)
  await qty.fill('-125.000')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(qty).toHaveValue('-125.000')
  await expect(qty).toHaveAttribute('aria-invalid', 'true')
  await kinds.getByRole('radio', { name: 'Vật phẩm' }).click()
  await page.locator('[id="needItems.0.unit"]').fill('cuốn')
  await qty.fill('9007199254740991')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(page.getByText('Góp sách', { exact: true })).toBeVisible()
  const submitted = page.waitForResponse((response) => response.url().endsWith('/submit') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Gửi xác minh' }).click()
  const response = await submitted
  expect(response.status()).toBe(200)
  expect((await response.json()).needs[0].targetQty).toBe(9_007_199_254_740_991)
})

test('mẫu dự án trên điện thoại giữ dữ liệu khi huỷ thay mẫu và kiểm ngày, ca, tài khoản nhận tiền', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto('/projects/new')
  const name = page.getByLabel('Tên dự án')
  const label = page.locator('[id="needItems.0.label"]')
  const title = `E2E mẫu dự án ${crypto.randomUUID().slice(0, 8)}`
  await name.fill(title)
  await label.fill('Hạng mục tự nhập')
  const meal = page.getByRole('button', { name: 'Bữa cơm yêu thương' })
  page.once('dialog', (dialog) => dialog.dismiss())
  await meal.click()
  await expect(label).toHaveValue('Hạng mục tự nhập')
  page.once('dialog', (dialog) => dialog.accept())
  await meal.click()
  await expect(name).toHaveValue(title)
  await expect(label).toHaveValue('Suất cơm')
  await page.getByLabel('Mục tiêu').fill('Trao cơm và nước uống tại điểm sinh hoạt chung.')
  await fillAddress(page)
  const date = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  const end = page.getByLabel('Ngày kết thúc')
  await page.getByLabel('Ngày bắt đầu').fill(date)
  await expect(end).toHaveValue(date)
  await end.fill('2020-01-01')
  const create = page.getByRole('button', { name: 'Tạo bản nháp dự án' })
  await create.click()
  await expect(end).toHaveAttribute('aria-invalid', 'true')
  await end.fill(date)
  await page.getByLabel(/Có ca cụ thể/).check()
  const startTime = page.locator('[id="needItems.2.shiftTime"]')
  const endTime = page.locator('[id="needItems.2.shiftEnd"]')
  await startTime.fill('10:00')
  await endTime.fill('09:00')
  await create.click()
  await expect(endTime).toHaveAttribute('aria-invalid', 'true')
  await endTime.fill('11:00')
  const kinds = page.getByRole('radiogroup', { name: 'Loại nhu cầu của hạng mục 1' })
  await kinds.getByRole('radio', { name: 'Tiền' }).click()
  await create.click()
  await expect(page.locator('[id="payout.accountNumber"]')).toHaveAttribute('aria-invalid', 'true')
  await kinds.getByRole('radio', { name: 'Vật phẩm' }).click()
  await page.locator('[id="needItems.0.unit"]').fill('phần')
  await create.click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
})

test('đề nghị sửa gắn lỗi theo thứ tự hạng mục thực tế trong patch đã gửi', async ({ page }) => {
  await loginAs(page, 'khanh@gomnang.test')
  const path = '/projects/' + DEMO_IDS.projects.hoaMai
  await page.goto(path)
  const trigger = page.getByRole('button', { name: 'Đề nghị sửa', exact: true })
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Đề nghị sửa dự án' })
  await fillAddress(dialog)
  const targets = dialog.getByRole('spinbutton')
  await expect(targets.nth(2)).toBeVisible()
  const target = targets.nth(2)
  const targetId = (await target.getAttribute('id'))!.split('.')[1]
  const targetQty = Number(await target.inputValue()) + 1
  await target.fill(String(targetQty))
  await page.route('**/api' + path + '/change-requests', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    await route.fulfill({ status: 422, json: { error: {
      code: 'VALIDATION_FAILED', message: 'Đề nghị sửa chưa hợp lệ.', details: { 'needItems.0.targetQty': 'Lỗi chỉ tiêu từ BE.' },
    } } })
  })
  const response = page.waitForResponse((r) => r.url().endsWith('/change-requests') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Gửi đề nghị' }).click()
  const rejected = await response
  expect(rejected.status()).toBe(422)
  expect(rejected.request().postDataJSON()).toEqual({ needItems: [{ id: targetId, targetQty }], address: E2E_PROJECT_ADDRESS })
  await expect(target).toHaveAccessibleDescription(/Lỗi chỉ tiêu từ BE\./)
  await expect(targets.first()).not.toHaveAccessibleDescription(/Lỗi chỉ tiêu từ BE\./)
})

test('verification navigation and direct access follow the session role', async ({ page }) => {
  const queueLink = page.getByRole('navigation').getByRole('link', { name: 'Hàng chờ xác minh' })
  let queueRequests = 0
  page.on('request', (request) => {
    if (request.url().includes('/verification-queue')) queueRequests++
  })

  await page.goto('/verify')
  await expect(page.getByRole('heading', { name: 'Không có quyền xem trang này' })).toBeVisible()
  await expect(queueLink).toHaveCount(0)
  expect(queueRequests).toBe(0)

  await loginAs(page, 'an@gomnang.test')
  await expect(queueLink).toHaveCount(0)
  await page.goto('/verify')
  await expect(page.getByRole('heading', { name: 'Không có quyền xem trang này' })).toBeVisible()
  expect(queueRequests).toBe(0)

  await loginAs(page, 'tam@gomnang.test')
  await expect(queueLink).toBeVisible()
  await queueLink.click()
  await expect(page.getByRole('heading', { name: 'Hàng chờ xác minh' })).toBeVisible()
  await expect.poll(() => queueRequests).toBeGreaterThan(0)
  for (const path of ['/', '/help', '/projects/new']) {
    await page.goto(path)
    await expect(page).toHaveURL('/verify')
  }
  await expect(page.getByRole('link', { name: 'Khám phá dự án' })).toHaveCount(0)
  await page.goto('/me')
  await expect(page).toHaveURL('/verify/my-work')
  await expect(page.getByRole('heading', { name: 'Việc của tôi' })).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  const mobileMenu = page.getByRole('button', { name: 'Mở điều hướng xác minh' })
  await mobileMenu.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('dialog').getByRole('link', { name: 'Đề nghị sửa' }).click()
  await expect(page).toHaveURL('/verify/change-requests')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.goto('/verify')
  await page.getByRole('button', { name: /^Tài khoản:/ }).click()
  await page.getByRole('menuitem', { name: 'Đăng xuất' }).click()
  await expect(queueLink).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Không có quyền xem trang này' })).toBeVisible()

  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dự án đang kêu gọi' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('frontend → backend → database: tạo, duyệt và xác nhận đóng góp', async ({ page }) => {
  const projectName = `E2E 100 phần cơm ${Date.now()}`

  await loginAs(page, 'khanh@gomnang.test')
  const projectUrl = await createDraft(page, projectName, 'Nấu và trao 100 phần cơm cho trẻ em tại mái ấm trong tháng này.', { label: 'Cơm', unit: 'phần', qty: 100 })

  await page.getByRole('button', { name: 'Gửi xác minh' }).click()
  await expect(page.getByText('Quyết định xác minh')).not.toBeVisible()

  await loginAs(page, 'tam@gomnang.test')
  await page.goto('/verify')
  const item = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: projectName, exact: true }) })
  await item.getByRole('button', { name: /Lưu để xem tiếp/ }).click()
  await item.getByRole('button', { name: /Bỏ lưu/ }).click()
  await item.getByRole('button', { name: /Lưu để xem tiếp/ }).click()
  await page.getByRole('navigation', { name: 'Điều hướng xác minh' }).getByRole('link', { name: 'Việc của tôi' }).click()
  await expect(page).toHaveURL('/verify/my-work')
  await expect(item).toBeVisible()
  await page.reload()
  await expect(item.getByRole('button', { name: /Bỏ lưu/ })).toBeVisible()
  await item.getByRole('link', { name: 'Mở lại' }).click()
  await tickReviewChecklist(page)
  await expect(page.getByRole('button', { name: 'Nhả hồ sơ' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Duyệt và công khai' }).click()
  await expect(page).toHaveURL('/verify/my-work')
  await expect(page.getByText('Đã duyệt. Dự án đã được công khai.')).toBeVisible()
  await expect(page.getByText('Chưa có hồ sơ đã lưu')).toBeVisible()

  await loginAs(page, 'an@gomnang.test')
  await page.goto(projectUrl)
  await page.getByRole('button', { name: 'Nhận phần này', exact: true }).click()
  await page.getByLabel(/^Số lượng \(phần\)/).fill('30')
  await page.getByRole('button', { name: 'Xác nhận cam kết', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/Còn thiếu\s+70\s+phần/)).toBeVisible()

  await page.getByRole('button', { name: 'Nhận phần này', exact: true }).click()
  await page.getByLabel(/^Số lượng \(phần\)/).fill('150')
  await page.getByRole('button', { name: 'Xác nhận cam kết', exact: true }).click()
  await expect(page.getByText('Chỉ còn thiếu 70 phần.', { exact: true })).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: 'Huỷ', exact: true }).click()
  const copiedToken = await page.evaluate(() => JSON.parse(sessionStorage.getItem('gomnang.httpSession.v1')!).token)
  const projectId = new URL(projectUrl).pathname.split('/').pop()
  const detail = await (await page.request.get(`/api/projects/${projectId}`)).json()
  const rejected = await page.request.post(`/api/projects/${projectId}/contributions`, {
    headers: { authorization: `Bearer ${copiedToken}` }, data: { needItemId: detail.needs[0].id, quantity: 150 },
  })
  expect(rejected.status()).toBe(422)
  expect((await rejected.json()).error.code).toBe('EXCEEDS_REMAINING')

  await page.getByRole('tab', { name: /^Đóng góp/ }).click()
  await page.getByRole('button', { name: 'Đã bàn giao', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Đã bàn giao', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Đã bàn giao', { exact: true })).toBeVisible()

  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(projectUrl)
  await page.getByRole('tab', { name: /^Đóng góp/ }).click()
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page.getByText('Đã xác nhận', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: 'Sổ ghi vết' }).click()
  await expect(page.getByText('Mọi thay đổi trạng thái đều được ghi lại và không sửa được.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Bắt đầu thực hiện', exact: true }).click()
  await page.getByRole('button', { name: 'Hoàn thành dự án', exact: true }).click()
  const closeout = page.getByRole('dialog', { name: 'Chốt sổ và công bố báo cáo' })
  const report = closeout.getByLabel('Báo cáo tổng kết')
  const finish = closeout.getByRole('button', { name: 'Chốt sổ dự án' })
  await report.fill('  Xong  ')
  await finish.click()
  await expect(report).toHaveAttribute('aria-invalid', 'true')
  const outcome = 'Đã chuẩn bị và bàn giao 30 phần cơm cho mái ấm. Điều phối xác nhận đủ 30 phần, không còn hiện vật dư.'
  await report.fill(outcome)
  await finish.click()
  await expect(closeout).toHaveCount(0)
  await loginAs(page, 'an@gomnang.test')
  await page.goto(projectUrl)
  await expect(page.getByText(outcome, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nhận phần này' })).toHaveCount(0)
})

test('người xác minh nhờ AI soát hồ sơ: lộ số điện thoại → Cần xem kỹ, người xác minh vẫn tự quyết định', async ({ page }) => {
  const projectName = `E2E AI soát hồ sơ ${Date.now()}`

  await loginAs(page, 'khanh@gomnang.test')
  await createDraft(page, projectName, 'Trao 50 suất quà cho chị Lan, liên hệ 0912345678 để nhận tại nhà số 12.', { label: 'Quà', unit: 'suất', qty: 50 })
  await page.getByRole('button', { name: 'Gửi xác minh' }).click()
  await expect(page.getByRole('button', { name: 'Đánh giá bằng AI' })).toHaveCount(0)

  await loginAs(page, 'tam@gomnang.test')
  await page.goto('/verify')
  await page.getByRole('link', { name: new RegExp(projectName) }).click()
  const gatekeeper = page.getByRole('region', { name: /Người gác cổng/ })
  await expect(gatekeeper.getByText('Kiểm tra theo quy tắc, chưa dùng AI', { exact: false })).toBeVisible()
  await gatekeeper.getByRole('button', { name: 'Đánh giá bằng AI' }).click()
  await expect(gatekeeper.getByText('Quy tắc kết hợp đánh giá bằng mô hình AI', { exact: false })).toBeVisible()
  await expect(gatekeeper.getByRole('heading', { name: /Cần xem kỹ/ })).toBeVisible()
  await expect(gatekeeper.getByText('Mục tiêu ghi số điện thoại riêng của người nhận.')).toBeVisible()
  // Kết quả AI không mở khoá nút duyệt: người xác minh vẫn phải tự kiểm đủ danh mục.
  await expect(page.getByRole('button', { name: 'Duyệt và công khai' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Trả lại cho người điều phối' })).toBeEnabled()
})

test('Q-03 xoá bản nháp: phải xác nhận, xoá xong về Việc của tôi và không mở lại được', async ({ page }) => {
  const projectName = `E2E bản nháp sẽ xoá ${Date.now()}`

  await loginAs(page, 'khanh@gomnang.test')
  const projectUrl = await createDraft(page, projectName, 'Trao 20 phần quà cho 20 em nhỏ tại mái ấm trong buổi sinh hoạt cuối tuần.', { label: 'Quà', unit: 'phần', qty: 20 })

  await page.getByRole('button', { name: 'Xoá bản nháp' }).click()
  const dialog = page.getByRole('dialog', { name: 'Xoá bản nháp này?' })
  await dialog.getByRole('button', { name: 'Quay lại' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: projectName })).toBeVisible()

  await page.getByRole('button', { name: 'Xoá bản nháp' }).click()
  await dialog.getByRole('button', { name: 'Xoá bản nháp' }).click()
  await expect(page).toHaveURL(/\/me$/)
  await expect(page.getByText('Đã xoá bản nháp.')).toBeVisible()
  await expect(page.getByText(projectName)).toHaveCount(0)

  await page.goto(projectUrl)
  await expect(page.getByText('Không tìm thấy', { exact: true })).toBeVisible()
})

test('US-3 danh sách: tìm không dấu, bộ lọc nằm trên URL, tải lại vẫn giữ, không khớp thì có nút xoá bộ lọc', async ({ page }) => {
  await page.goto('/?q=hoa%20mai')
  const list = page.locator('#projects')
  await expect(page.getByLabel('Tìm theo tên dự án, địa điểm hoặc nhóm thụ hưởng')).toHaveValue('hoa mai')
  await expect(list.getByRole('heading', { name: '100 phần cơm cho mái ấm Hoa Mai' })).toBeVisible()
  await expect(list.getByText('1 dự án', { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\?q=hoa\+mai$/)

  await page.reload()
  await expect(page.getByLabel('Tìm theo tên dự án, địa điểm hoặc nhóm thụ hưởng')).toHaveValue('hoa mai')
  await expect(page).toHaveURL(/\?q=hoa\+mai$/)

  await page.getByLabel('Lọc theo trạng thái').selectOption({ label: 'Đã huỷ' })
  await expect(page).toHaveURL(/status=cancelled/)
  await expect(list.getByText('Không có dự án nào khớp bộ lọc')).toBeVisible()
  await list.getByRole('button', { name: 'Xoá bộ lọc' }).last().click()
  await expect(page).toHaveURL(/\/$/)
  await expect(list.getByRole('heading', { name: '100 phần cơm cho mái ấm Hoa Mai' })).toBeVisible()
})

test('tìm theo địa chỉ: "Hồ Chí Minh" và "TP HCM" ra dự án ghi TP.HCM; dán chữ dài hay link trang quá lớn vẫn dùng được', async ({ page }) => {
  const { name } = await publishedFixture(page, 'goods', 'Quận 3, TP.HCM')
  const search = page.getByLabel('Tìm theo tên dự án, địa điểm hoặc nhóm thụ hưởng')
  const list = page.locator('#projects')
  const card = list.getByRole('heading', { name })
  const searched = (q: string) => page.waitForResponse((r) => new URL(r.url()).pathname === '/api/projects' && new URL(r.url()).searchParams.get('q') === q)

  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/?q=' + encodeURIComponent('Hồ Chí Minh'))
  await expect(card).toBeVisible()
  for (const q of ['TP HCM', 'Sài Gòn', 'ho chi minh']) {
    const response = searched(q)
    await search.fill(q)
    expect((await response).status()).toBe(200)
    await expect(card).toBeVisible()
  }
  const other = searched('Hà Nội')
  await search.fill('Hà Nội')
  await other
  await expect(card).toHaveCount(0)

  // Dán cả một đoạn địa chỉ dài: ô tìm cắt ở 100 ký tự như máy chủ cho phép, không rơi vào màn lỗi.
  await search.fill('')
  await search.focus()
  await page.keyboard.insertText('Hồ Chí Minh '.repeat(15))
  await expect(search).toHaveValue(('Hồ Chí Minh '.repeat(15)).slice(0, 100))
  await expect(list.getByText('Không có dự án nào khớp bộ lọc')).toBeVisible()
  await expect(list.getByText('Thử lại')).toHaveCount(0)

  // Link cũ có số trang vượt giới hạn: về trang cuối thay vì màn lỗi.
  await page.goto('/?page=99999')
  await expect(list.getByRole('link').first()).toBeVisible()
  await expect(list.getByText('Thử lại')).toHaveCount(0)

  for (const [width, theme] of [[1366, 'Sáng'], [375, 'Tối']] as const) {
    // Nút đổi theme chỉ hiện từ breakpoint sm; theme đã chọn giữ nguyên khi thu màn hình.
    await page.setViewportSize({ width: 1366, height: 812 })
    await page.goto('/?q=' + encodeURIComponent('Hồ Chí Minh'))
    await page.getByRole('button', { name: 'Đổi giao diện sáng hoặc tối' }).click()
    await page.getByRole('menuitemradio', { name: theme, exact: true }).click()
    await page.setViewportSize({ width, height: 812 })
    const projectLink = list.getByRole('link', { name: new RegExp(name) })
    await expect(projectLink.getByText('Quận 3, TP.HCM')).toBeVisible()
    await expect(page.locator('html')).toHaveClass(new RegExp(theme === 'Tối' ? 'dark' : 'light'))
    expect(await projectLink.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    if (process.env.JOURNEY_OUT) await projectLink.screenshot({ path: `${process.env.JOURNEY_OUT}/catalog-cover-${width}.png` })
  }
})

test('SCRUM-54: chủ ghi chi có hiệu lực ngay, khách mở được chứng từ', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { base, needId, owner } = await publishedFixture(page, 'money')
  const ledger = `${base.replace('/api', '')}?tab=ledger`
  const description = `E2E mua gas có chứng từ ${Date.now()}`
  // Ảnh PNG 1×1 thật: máy chủ kiểm loại theo byte đầu file.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

  const funded = await page.request.post(`${base}/owner-contributions?needItemId=${needId}&quantity=100`, {
    headers: { ...owner, 'Idempotency-Key': crypto.randomUUID(), 'Content-Type': 'image/png' }, data: png,
  })
  expect(funded.status()).toBe(201)
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(ledger)
  await expect(page.getByText('100 VND còn lại')).toBeVisible()
  await page.getByRole('button', { name: 'Ghi khoản chi' }).click()
  const dialog = page.getByRole('dialog', { name: 'Ghi khoản chi' })
  await dialog.getByLabel(/^Số tiền/).fill('20')
  await dialog.getByLabel(/^Chi cho việc gì/).fill(description)
  await dialog.getByLabel('Ảnh hoặc PDF chứng từ').setInputFiles({ name: 'hoa-don-gas.png', mimeType: 'image/png', buffer: png })
  await expect(dialog.getByText(/Đã tải: hoa-don-gas\.png/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Ghi khoản chi' }).click()
  await expect(dialog).toHaveCount(0)
  const row = page.getByRole('listitem').filter({ hasText: description })
  await expect(row.getByRole('button', { name: 'Xem chứng từ' })).toBeVisible()

  await expect(row.getByRole('button', { name: 'Duyệt', exact: true })).toHaveCount(0)
  await expect(page.getByText('80 VND còn lại')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const guest = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await guest.goto(ledger)
  await guest.getByRole('button', { name: 'Xem bill chuyển khoản' }).click()
  await expect(guest.getByRole('dialog').getByRole('img', { name: 'Chứng từ bill-chuyen-khoan.png' })).toBeVisible()
  await guest.keyboard.press('Escape')
  await guest.getByRole('listitem').filter({ hasText: description }).getByRole('button', { name: 'Xem chứng từ' }).click()
  await expect(guest.getByRole('dialog').getByRole('img', { name: 'Chứng từ hoa-don-gas.png' })).toBeVisible()
  await guest.close()
})

test('US-4 người xác minh trả lại có lý do; người điều phối thấy lý do, gửi lại được', async ({ page }) => {
  const projectName = `E2E trả lại ${Date.now()}`
  const reason = 'Cần ghi rõ giờ phát quà và ai nhận quà.'
  await loginAs(page, 'khanh@gomnang.test')
  const projectUrl = await createDraft(page, projectName, 'Trao 30 phần quà cho 30 em nhỏ tại mái ấm trong buổi sinh hoạt.', { label: 'Quà', unit: 'phần', qty: 30 })
  await page.getByRole('button', { name: 'Gửi xác minh' }).click()
  await expect(page.getByRole('button', { name: 'Gửi xác minh' })).toHaveCount(0)

  await loginAs(page, 'tam@gomnang.test')
  await page.goto('/verify')
  await page.getByRole('link', { name: new RegExp(projectName) }).click()
  await page.getByRole('button', { name: 'Trả lại cho người điều phối' }).click()
  await expect(page.getByText('Trả lại dự án thì bắt buộc ghi lý do', { exact: false })).toBeVisible()
  await page.getByLabel(/^Lý do trả lại/).fill(reason)
  await page.getByRole('button', { name: 'Trả lại cho người điều phối' }).click()
  await expect(page.getByRole('button', { name: 'Trả lại cho người điều phối' })).toHaveCount(0)
  await page.goto('/verify')
  await expect(page.getByRole('link', { name: new RegExp(projectName) })).toHaveCount(0)

  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(projectUrl)
  await expect(page.getByText('Người xác minh đã trả lại dự án')).toBeVisible()
  await expect(page.getByText(reason, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Gửi xác minh' }).click()
  await expect(page.getByText('Người xác minh đã trả lại dự án')).toHaveCount(0)
})

test('US-6 việc của tôi đổi theo tài khoản; hồ sơ công khai không có email', async ({ page }) => {
  const hoaMai = '100 phần cơm cho mái ấm Hoa Mai'
  const mine = page.locator('section[aria-labelledby="my-projects-title"]')
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto('/me')
  await expect(mine.getByRole('listitem').filter({ hasText: hoaMai }).getByText('Bạn điều phối')).toBeVisible()

  await loginAs(page, 'mai@gomnang.test')
  await page.goto('/me')
  await expect(mine.getByRole('listitem').filter({ hasText: hoaMai }).getByText('Vai trò trong hồ sơ cũ')).toBeVisible()

  await loginAs(page, 'an@gomnang.test')
  await page.goto('/me')
  await expect(page.getByRole('heading', { name: 'Việc của tôi' })).toBeVisible()
  await expect(mine.getByText(hoaMai)).toHaveCount(0)

  await page.goto(`/u/${DEMO_IDS.users.mai}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Nguyễn Thị Mai' })).toBeVisible()
  await expect(page.getByText('@gomnang.test')).toHaveCount(0)
})


test('owner contribution records completed goods and shows the declared source', async ({ page }) => {
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}`)
  const card = page.getByRole('listitem').filter({ has: page.getByText('Cơm', { exact: true }) })
  await card.getByRole('button', { name: 'Chủ dự án tự đóng góp' }).click()
  await expect(card.getByLabel(/Ảnh chứng từ/)).toHaveCount(0)
  await card.getByLabel('Số lượng đã thực hiện (phần)').fill('1')
  await card.getByRole('button', { name: 'Ghi nhận khoản tự góp' }).click()
  await expect(page.getByText('Đã ghi nhận khoản chủ dự án tự đóng góp.')).toBeVisible()
  await page.getByRole('tab', { name: 'Đóng góp' }).click()
  await expect(page.getByText('Chủ dự án tự đóng góp · chủ tự khai', { exact: true })).toBeVisible()
})


async function publishedFixture(page: Page, kind: 'money' | 'goods', location = 'Điểm trường Linh Trung') {
  async function headers(email: string) {
    const response = await page.request.post('/api/auth/login', { data: { email, password: E2E_PASSWORD } })
    expect(response.status()).toBe(200)
    return { authorization: `Bearer ${((await response.json()) as LoginResult).token}` }
  }
  const owner = await headers('khanh@gomnang.test')
  const verifier = await headers('tam@gomnang.test')
  const name = `E2E Nhóm 1 ${kind} ${crypto.randomUUID().slice(0, 8)}`
  const created = await page.request.post('/api/projects', { headers: owner, data: {
    name, goal: 'Mua và trao sách cho thư viện điểm trường.',
    address: { ...E2E_PROJECT_ADDRESS, detail: location }, beneficiaryGroup: 'Học sinh', startDate: '2026-09-14', endDate: '2027-02-01',
    needItems: [{ label: 'Sách cho điểm trường', kind, unit: kind === 'money' ? 'VND' : 'cuốn', targetQty: 100_000 }],
    ...(kind === 'money' ? { payout: { bankCode: 'VCB', accountName: 'TEST ONLY', accountNumber: '009008000' } } : {}),
  } })
  expect(created.status()).toBe(201)
  const detail = await created.json()
  const base = `/api/projects/${detail.id}`
  expect((await page.request.post(`${base}/submit`, { headers: owner })).status()).toBe(200)
  expect((await page.request.post(`${base}/review`, { headers: verifier, data: { decision: 'approve', expectedSubmissionNo: 1 } })).status()).toBe(200)
  return { base, owner, name, needId: detail.needs[0].id as string }
}

test('SCRUM-31: huỷ có hiện vật đã nhận yêu cầu phương án và giữ lại sau khi tải lại', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  const { base, needId, owner } = await publishedFixture(page, 'goods')
  const funded = await page.request.post(`${base}/owner-contributions?needItemId=${needId}&quantity=1`, {
    headers: { ...owner, 'Idempotency-Key': crypto.randomUUID() },
  })
  expect(funded.status()).toBe(201)
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(base.replace('/api', ''))
  await page.getByRole('button', { name: 'Huỷ dự án', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Huỷ dự án này?' })
  const reason = 'Không thể tiếp tục trong tháng này.'
  const plan = 'Chuyển sách đã nhận cho thư viện trường.'
  await dialog.getByLabel(/Lý do huỷ/).fill(reason)
  await dialog.getByRole('button', { name: 'Huỷ dự án' }).click()
  await expect(dialog.getByText(/cần ghi phương án xử lý/)).toBeVisible()
  await dialog.getByLabel(/Phương án xử lý/).fill(plan)
  await dialog.getByRole('button', { name: 'Huỷ dự án' }).click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await expect(page.getByText(`Phương án xử lý: ${plan}`)).toBeVisible()
  await expect(page.getByText(reason, { exact: false }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('SCRUM-31: huỷ không cần phương án nếu chưa nhận tiền hay hiện vật', async ({ page }) => {
  const { base } = await publishedFixture(page, 'goods')
  await loginAs(page, 'khanh@gomnang.test')
  await page.goto(base.replace('/api', ''))
  await page.getByRole('button', { name: 'Huỷ dự án', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Huỷ dự án này?' })
  await expect(dialog.getByLabel(/Phương án xử lý/)).toHaveAttribute('aria-required', 'false')
  await dialog.getByLabel(/Lý do huỷ/).fill('Không thể tiếp tục trong tháng này.')
  await dialog.getByRole('button', { name: 'Huỷ dự án' }).click()
  await expect(dialog).toHaveCount(0)
  const detail = await (await page.request.get(base)).json()
  expect(detail.status).toBe('cancelled')
  expect(detail.dispositionPlan).toBeNull()
})

test('SCRUM-33: verifier retries a failed queue and compares a pending change before approving', async ({ page }) => {
  const response = await page.request.post('/api/auth/login', { data: { email: 'khanh@gomnang.test', password: E2E_PASSWORD } })
  const { token } = await response.json() as LoginResult
  const goal = 'Nấu và phát thêm các phần ăn cho trẻ em tại mái ấm trong chương trình cuối tháng.'
  const base = `/api/projects/${DEMO_IDS.projects.hoaMai}`
  const request = await page.request.post(base + '/change-requests', { headers: { authorization: `Bearer ${token}` }, data: { goal, address: E2E_PROJECT_ADDRESS } })
  expect(request.status()).toBe(201)
  expect((await (await page.request.get(base)).json()).goal).not.toBe(goal)
  await loginAs(page, 'tam@gomnang.test')
  const queuePath = '**/api/verification-change-requests?status=pending'
  await page.route(queuePath, (route) => route.fulfill({
    status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Chưa tải được hàng chờ.' } },
  }))
  await page.goto('/verify/change-requests')
  const retry = page.getByRole('button', { name: 'Thử lại' })
  await expect(retry).toBeVisible()
  await page.unroute(queuePath)
  await retry.click()
  const row = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'So sánh và duyệt' }) })
  await row.getByRole('button', { name: 'So sánh và duyệt' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(goal, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Địa chỉ chưa chuẩn hóa', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Địa chỉ đã chuẩn hóa', { exact: true })).toBeVisible()
  await page.route(/\/change-requests\/[^/]+\/review$/, (route) => route.fulfill({
    status: 409, json: { error: { code: 'CHANGE_REQUEST_NOT_PENDING', message: 'Đề nghị vừa thay đổi.' } },
  }), { times: 1 })
  const approve = dialog.getByRole('button', { name: 'Duyệt thay đổi' })
  await approve.click()
  await expect(dialog.getByText('Đề nghị vừa thay đổi.')).toBeVisible()
  await expect(approve).toBeDisabled()
  await dialog.getByRole('button', { name: 'Tải lại đề nghị' }).click()
  await row.getByRole('button', { name: /Lưu để xem tiếp/ }).click()
  await page.goto('/verify/my-work')
  await page.getByRole('region', { name: 'Đề nghị sửa' }).getByRole('button', { name: 'Mở lại' }).click()
  await expect(dialog.getByText(goal, { exact: true })).toBeVisible()
  await approve.click()
  await expect(page.getByText('Đã duyệt, trang dự án đã cập nhật.')).toBeVisible()
  await expect(page.getByText('Chưa có đề nghị sửa đã lưu')).toBeVisible()
  expect((await (await page.request.get(base)).json()).goal).toBe(goal)
})
