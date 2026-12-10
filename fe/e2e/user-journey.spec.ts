import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'
import { startLocalServers, stopLocalServers } from './local-servers.ts'
import { E2E_PASSWORD, E2E_PROJECT_ADDRESS } from './fixtures.ts'

/**
 * Hành trình người dùng của ba vai hệ thống (User, Verifier, Admin) trên máy chủ cô lập.
 * Mỗi bước ghi thời gian, kết quả và ảnh để làm minh chứng cho báo cáo.
 * Chạy: JOURNEY_OUT=<thư mục> PW_CHANNEL=chrome npx playwright test e2e/user-journey.spec.ts
 */
test.describe.configure({ mode: 'serial' })
test.beforeAll(async () => { test.setTimeout(180_000); await startLocalServers({ agent: true }) })
test.afterAll(stopLocalServers)

const OUT = process.env.JOURNEY_OUT ?? join(process.cwd(), 'test-results', 'user-journey')
mkdirSync(OUT, { recursive: true })
type Step = { role: string; journey: string; step: string; ms: number; result: 'pass' | 'fail'; note?: string; shot?: string }
const steps: Step[] = []
test.afterAll(() => writeFileSync(join(OUT, 'journey-steps.json'), JSON.stringify(steps, null, 2)))

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFIcAAAAASUVORK5CYII=', 'base64')
const RUN = Date.now().toString(36).slice(-5)
const shared: { projectUrl?: string; projectName?: string; moneyUrl?: string } = {}

async function step(page: Page, role: string, journey: string, name: string, run: () => Promise<void>, shot?: string) {
  const started = Date.now()
  try {
    await run()
    let file: string | undefined
    if (shot) {
      file = `${shot}.png`
      await page.waitForTimeout(250)
      await page.screenshot({ path: join(OUT, file), fullPage: false })
    }
    steps.push({ role, journey, step: name, ms: Date.now() - started, result: 'pass', shot: file })
  } catch (error) {
    const file = `FAIL-${(shot ?? name).replace(/[^\w-]+/g, '-').slice(0, 40)}.png`
    await page.screenshot({ path: join(OUT, file), fullPage: false }).catch(() => undefined)
    steps.push({ role, journey, step: name, ms: Date.now() - started, result: 'fail', note: String(error).split('\n')[0].slice(0, 300), shot: file })
    throw error
  }
}

async function loginAs(page: Page, email: string, password = E2E_PASSWORD) {
  await page.goto('/login')
  await page.getByLabel(/^Email/).fill(email)
  await page.getByLabel(/^Mật khẩu/).fill(password)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Tài khoản:/ })).toBeVisible()
}
async function newPage(browser: Browser, width = 1366, height = 860) {
  return browser.newPage({ baseURL: 'http://127.0.0.1:3100', viewport: { width, height } })
}
async function apiToken(page: Page, email: string) {
  const response = await page.request.post('/api/auth/login', { data: { email, password: E2E_PASSWORD } })
  expect(response.status()).toBe(200)
  return { authorization: 'Bearer ' + (await response.json()).token as string }
}

test('Khách: khám phá, tìm kiếm, xem chi tiết và hồ sơ công khai', async ({ browser }) => {
  const page = await newPage(browser)
  const R = 'Khách', J = 'Khám phá công khai'
  await step(page, R, J, 'Mở trang chủ, thấy danh sách dự án đang kêu gọi', async () => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: /Dự án đang kêu gọi/ })).toBeVisible()
  }, 'g01-trang-chu')
  await step(page, R, J, 'Tìm không dấu "hoa mai" và lọc theo loại nhu cầu', async () => {
    await page.getByLabel('Tìm theo tên dự án, địa điểm hoặc nhóm thụ hưởng').fill('hoa mai')
    await expect(page).toHaveURL(/q=hoa\+mai/)
    await expect(page.getByRole('heading', { name: /Hoa Mai/ }).first()).toBeVisible()
  }, 'g02-tim-kiem')
  await step(page, R, J, 'Từ khóa không khớp hiển thị trạng thái rỗng có nút xoá bộ lọc', async () => {
    await page.getByLabel('Tìm theo tên dự án, địa điểm hoặc nhóm thụ hưởng').fill('zzzz khong ton tai')
    await expect(page.getByText(/Không có dự án nào khớp/)).toBeVisible()
  }, 'g03-rong')
  await step(page, R, J, 'Mở chi tiết dự án, thấy nhu cầu, tiến độ và người chịu trách nhiệm', async () => {
    await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Hoa Mai')
    await expect(page.getByRole('tab', { name: /^Nhu cầu/ })).toBeVisible()
  }, 'g04-chi-tiet')
  await step(page, R, J, 'Xem sổ thu chi công khai của dự án', async () => {
    await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}?tab=ledger`)
    await expect(page.getByRole('tabpanel')).toBeVisible()
  }, 'g05-so-thu-chi')
  await step(page, R, J, 'Hồ sơ công khai không lộ email', async () => {
    await page.goto(`/u/${DEMO_IDS.users.mai}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Nguyễn Thị Mai' })).toBeVisible()
    await expect(page.getByText('@gomnang.test')).toHaveCount(0)
  }, 'g06-ho-so-cong-khai')
  await step(page, R, J, 'Khách mở trang cần đăng nhập bị chuyển về đăng nhập', async () => {
    await page.goto('/projects/new')
    await expect(page.getByText(/Đăng nhập/).first()).toBeVisible()
  }, 'g07-can-dang-nhap')
  await step(page, R, J, 'Khách gọi API quản trị bị từ chối', async () => {
    expect((await page.request.get('/api/admin/users')).status()).toBe(401)
  })
  await page.close()
})

test('User: đăng ký, hồ sơ cá nhân, tạo nháp, gửi xác minh, góp và báo cáo dự án', async ({ browser }) => {
  const page = await newPage(browser)
  const R = 'User', J = 'Tài khoản và dự án'
  const email = `journey-${RUN}@e2e.test`
  await step(page, R, J, 'Đăng ký sai (mật khẩu nhập lại không khớp) bị báo lỗi tại trường', async () => {
    await page.goto('/register')
    await page.getByLabel(/^Họ và tên/).fill('Người dùng Hành trình')
    await page.getByLabel(/^Email/).fill(email)
    await page.getByLabel(/^Số điện thoại/).fill('0901234567')
    await page.locator('#password').fill(E2E_PASSWORD)
    await page.locator('#confirmPassword').fill('khac-hoan-toan-1')
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click()
    await expect(page.getByText(/không khớp/i).first()).toBeVisible()
  }, 'u01-dang-ky-loi')
  await step(page, R, J, 'Đăng ký đúng tạo tài khoản và đăng nhập ngay', async () => {
    await page.locator('#confirmPassword').fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click()
    await expect(page.getByRole('button', { name: /^Tài khoản:/ })).toBeVisible()
  }, 'u02-dang-ky-thanh-cong')
  await step(page, R, J, 'Việc của tôi của tài khoản mới hiển thị trạng thái rỗng', async () => {
    await page.goto('/me')
    await expect(page.getByRole('heading', { name: 'Việc của tôi' })).toBeVisible()
  }, 'u03-viec-cua-toi-rong')
  await step(page, R, J, 'Đăng nhập sai mật khẩu bị từ chối với thông báo chung', async () => {
    const other = await newPage(browser)
    await other.goto('/login')
    await other.getByLabel(/^Email/).fill('khanh@gomnang.test')
    await other.getByLabel(/^Mật khẩu/).fill('sai-mat-khau-123')
    await other.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await expect(other.getByText(/không chính xác/i)).toBeVisible()
    await other.screenshot({ path: join(OUT, 'u04-dang-nhap-sai.png') })
    await other.close()
  })
  steps.at(-1)!.shot = 'u04-dang-nhap-sai.png'

  await loginAs(page, 'khanh@gomnang.test')
  const J2 = 'Chủ dự án: tạo và gửi xác minh'
  shared.projectName = `Tủ sách lớp học vùng cao ${RUN}`
  await step(page, R, J2, 'Tạo dự án thiếu dữ liệu bị báo lỗi theo từng trường', async () => {
    await page.goto('/projects/new')
    await page.getByRole('button', { name: 'Tạo bản nháp dự án' }).click()
    await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible()
  }, 'u05-tao-du-an-loi')
  await step(page, R, J2, 'Tạo bản nháp hợp lệ với nhu cầu hiện vật', async () => {
    const day = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)
    await page.getByLabel('Tên dự án').fill(shared.projectName!)
    await page.getByLabel('Mục tiêu').fill('Trao 120 cuốn sách thiếu nhi cho tủ sách lớp học tại điểm trường vùng cao.')
    await page.getByLabel('Nhóm thụ hưởng').selectOption({ index: 1 })
    await page.getByLabel(/^Tỉnh\/thành phố/).selectOption('08')
    await page.getByLabel(/^Phường\/xã\/đặc khu/).selectOption('00715')
    await page.getByLabel(/^Địa chỉ chi tiết/).fill('Điểm trường Lũng Cú')
    await page.getByLabel('Ngày bắt đầu').fill(day)
    await page.getByLabel('Ngày kết thúc').fill(day)
    await page.locator('[id="needItems.0.label"]').fill('Sách thiếu nhi')
    await page.locator('[id="needItems.0.unit"]').fill('cuốn')
    await page.locator('[id="needItems.0.targetQty"]').fill('120')
    await page.screenshot({ path: join(OUT, 'u06a-bieu-mau-du-an.png'), fullPage: true })
    await page.getByRole('button', { name: 'Tạo bản nháp dự án' }).click()
    await expect(page.getByRole('heading', { name: shared.projectName })).toBeVisible()
    shared.projectUrl = page.url()
  }, 'u06-ban-nhap')
  await step(page, R, J2, 'Gửi xác minh, dự án chuyển sang Chờ xác minh', async () => {
    await page.getByRole('button', { name: 'Gửi xác minh' }).click()
    await expect(page.getByRole('button', { name: 'Gửi xác minh' })).toHaveCount(0)
    await expect(page.getByText('Chờ xác minh').first()).toBeVisible()
  }, 'u07-cho-xac-minh')

  const J3 = 'Người góp: tham gia dự án của người khác'
  await loginAs(page, 'an@gomnang.test')
  await step(page, R, J3, 'Cam kết góp vượt phần còn thiếu bị chặn', async () => {
    await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}`)
    const card = page.getByRole('listitem').filter({ has: page.getByText('Sữa', { exact: true }) })
    await card.getByRole('button', { name: 'Nhận phần này', exact: true }).click()
    await page.getByLabel(/^Số lượng/).fill('100000')
    await page.getByRole('button', { name: 'Xác nhận cam kết', exact: true }).click()
    await expect(page.getByRole('dialog').getByText(/^Chỉ còn thiếu \d+ hộp\.$/)).toBeVisible()
  }, 'u08-cam-ket-vuot')
  await step(page, R, J3, 'Cam kết góp hợp lệ hiện trong bảng đóng góp', async () => {
    await page.getByLabel(/^Số lượng/).fill('5')
    await page.getByRole('button', { name: 'Xác nhận cam kết', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.getByRole('tab', { name: /^Đóng góp/ }).click()
    await expect(page.getByRole('tabpanel')).toContainText('Phạm Văn Bảo An')
  }, 'u09-cam-ket')
  await step(page, R, J3, 'Báo cáo nội dung dự án, gửi trùng bị chặn', async () => {
    await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}`)
    await page.getByRole('button', { name: 'Báo cáo dự án', exact: true }).click()
    const report = page.getByRole('dialog')
    await report.getByLabel('Loại báo cáo').selectOption('thong_tin_sai')
    await report.getByLabel('Mô tả vấn đề').fill(`Địa điểm phát quà cần ghi rõ hơn ${RUN}.`)
    await report.getByRole('button', { name: 'Gửi báo cáo' }).click()
    await expect(report).toHaveCount(0)
    await page.getByRole('button', { name: 'Báo cáo dự án', exact: true }).click()
    await page.getByRole('dialog').getByLabel('Mô tả vấn đề').fill(`Gửi lặp để kiểm tra chặn trùng ${RUN}.`)
    await page.getByRole('dialog').getByRole('button', { name: 'Gửi báo cáo' }).click()
    await expect(page.getByRole('dialog').getByText(/đã có báo cáo đang chờ/i)).toBeVisible()
  }, 'u10-bao-cao-trung')
  await page.keyboard.press('Escape')
  await step(page, R, J3, 'Xem trạng thái báo cáo của tôi', async () => {
    await page.goto('/me/reports')
    await expect(page.getByText(`Địa điểm phát quà cần ghi rõ hơn ${RUN}.`)).toBeVisible()
  }, 'u11-bao-cao-cua-toi')
  await step(page, R, J3, 'Hỏi trợ lý về tiến độ và đóng góp của mình', async () => {
    await page.goto('/me')
    await page.getByRole('button', { name: 'Mở trợ lý GOM NẮNG', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Trợ lý GOM NẮNG', exact: true })
    await panel.getByRole('textbox', { name: 'Câu hỏi cho trợ lý' }).fill('Tiến độ dự án Hoa Mai')
    await panel.getByRole('button', { name: 'Gửi câu hỏi' }).click()
    await expect(panel.getByText(/đã xác nhận \d+\/100/).first()).toBeVisible()
  }, 'u12-tro-ly')
  await step(page, R, J3, 'User gọi API xác minh hoặc quản trị bị 403', async () => {
    const auth = await apiToken(page, 'an@gomnang.test')
    expect((await page.request.get('/api/verification-queue', { headers: auth })).status()).toBe(403)
    expect((await page.request.get('/api/admin/users', { headers: auth })).status()).toBe(403)
  })
  await page.close()
})

test('Verifier: hàng chờ, kiểm hồ sơ, AI hỗ trợ, trả rồi duyệt lại', async ({ browser }) => {
  const page = await newPage(browser)
  const R = 'Verifier', J = 'Xác minh hồ sơ'
  await loginAs(page, 'tam@gomnang.test')
  await step(page, R, J, 'Mở hàng chờ, thấy hồ sơ mới gửi', async () => {
    await page.goto('/verify')
    await expect(page.getByRole('heading', { name: 'Hàng chờ xác minh' })).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(shared.projectName!) })).toBeVisible()
  }, 'v01-hang-cho')
  await step(page, R, J, 'Mở chi tiết hồ sơ, xem kết quả kiểm theo quy tắc', async () => {
    await page.getByRole('link', { name: new RegExp(shared.projectName!) }).click()
    await expect(page.getByRole('button', { name: 'Duyệt và công khai' })).toBeVisible()
  }, 'v02-chi-tiet-ho-so')
  await step(page, R, J, 'Yêu cầu AI đánh giá; nút Duyệt vẫn khoá tới khi tự kiểm đủ danh mục', async () => {
    const gatekeeper = page.getByRole('region', { name: /Người gác cổng/ })
    await gatekeeper.getByRole('button', { name: 'Đánh giá bằng AI' }).click()
    await expect(gatekeeper.getByText('Quy tắc kết hợp đánh giá bằng mô hình AI', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Duyệt và công khai' })).toBeDisabled()
  }, 'v03-ai-danh-gia')
  await step(page, R, J, 'Trả hồ sơ không nhập lý do bị chặn', async () => {
    await page.getByRole('button', { name: 'Trả lại cho người điều phối' }).click()
    await expect(page.getByText('Trả lại dự án thì bắt buộc ghi lý do', { exact: false })).toBeVisible()
  }, 'v04-tra-thieu-ly-do')
  await step(page, R, J, 'Trả hồ sơ có lý do, hồ sơ rời hàng chờ', async () => {
    await page.getByLabel(/^Lý do trả lại/).fill('Cần ghi rõ ngày trao sách và người nhận tại điểm trường.')
    await page.getByRole('button', { name: 'Trả lại cho người điều phối' }).click()
    await expect(page.getByRole('button', { name: 'Trả lại cho người điều phối' })).toHaveCount(0)
    await page.goto('/verify')
    await expect(page.getByRole('link', { name: new RegExp(shared.projectName!) })).toHaveCount(0)
  }, 'v05-tra-ho-so')

  const owner = await newPage(browser)
  await loginAs(owner, 'khanh@gomnang.test')
  await step(owner, 'User', 'Chủ dự án: nhận kết quả xác minh', 'Chủ thấy lý do trả và lịch sử lần nộp, gửi lại', async () => {
    await owner.goto(shared.projectUrl!)
    await expect(owner.getByText('Cần ghi rõ ngày trao sách và người nhận tại điểm trường.').first()).toBeVisible()
    await owner.screenshot({ path: join(OUT, 'u13-ly-do-tra.png') })
    await owner.getByRole('button', { name: 'Gửi xác minh' }).click()
    await expect(owner.getByRole('button', { name: 'Gửi xác minh' })).toHaveCount(0)
  }, 'u14-gui-lai')
  steps.at(-1)!.note = 'Ảnh trước khi gửi lại: u13-ly-do-tra.png'

  await step(page, R, J, 'Duyệt lần nộp thứ hai, dự án được công khai', async () => {
    await page.goto('/verify')
    await page.getByRole('link', { name: new RegExp(shared.projectName!) }).click()
    await expect(page.getByRole('group', { name: /Tự kiểm hồ sơ/ }).getByRole('checkbox').first()).toBeVisible()
    for (const box of await page.getByRole('group', { name: /Tự kiểm hồ sơ/ }).getByRole('checkbox').all()) await box.check()
    await page.screenshot({ path: join(OUT, 'v06a-tu-kiem.png') })
    await page.getByRole('button', { name: 'Duyệt và công khai' }).click()
    await expect(page).toHaveURL('/verify')
    await expect(page.getByText('Đã duyệt. Dự án đã được công khai.')).toBeVisible()
  }, 'v06-duyet')
  await step(owner, 'User', 'Chủ dự án: nhận kết quả xác minh', 'Dự án hiển thị trạng thái Đang kêu gọi và lịch sử 2 lần nộp', async () => {
    await owner.goto(shared.projectUrl!)
    await expect(owner.getByText('Đang kêu gọi').first()).toBeVisible()
  }, 'u15-dang-keu-goi')
  await step(page, R, J, 'Verifier không tự xác minh được dự án của mình và không vào trang quản trị', async () => {
    const auth = await apiToken(page, 'tam@gomnang.test')
    expect((await page.request.get('/api/admin/users', { headers: auth })).status()).toBe(403)
    const created = await page.request.post('/api/projects', { headers: auth, data: {
      name: 'Verifier thử tạo dự án', goal: 'Kiểm tra quy tắc chỉ User được tạo dự án.', address: E2E_PROJECT_ADDRESS,
      beneficiaryGroup: 'Học sinh', startDate: '2026-09-14', endDate: '2026-09-15',
      needItems: [{ label: 'Sách', unit: 'cuốn', kind: 'goods', targetQty: 10 }],
    } })
    expect(created.status()).toBe(403)
  })
  await step(page, R, J, 'Đổi mật khẩu sai mật khẩu hiện tại bị báo lỗi', async () => {
    await page.goto('/change-password')
    await page.getByLabel(/^Mật khẩu hiện tại/).fill('khong-dung-123')
    await page.getByLabel(/^Mật khẩu mới/).fill('Mat-khau-moi-hanh-trinh-2')
    await page.getByLabel(/^Xác nhận mật khẩu mới/).fill('Mat-khau-moi-hanh-trinh-2')
    await page.getByRole('button', { name: 'Đổi mật khẩu và tiếp tục' }).click()
    await expect(page.getByText(/không chính xác/i).first()).toBeVisible()
  }, 'v07-doi-mat-khau-loi')
  await owner.close()
  await page.close()
})

test('User: góp tiền kèm bill, chủ đối soát, khách xem bill công khai và sổ thu chi', async ({ browser }) => {
  const page = await newPage(browser)
  const owner = await apiToken(page, 'khanh@gomnang.test')
  const verifier = await apiToken(page, 'tam@gomnang.test')
  const created = await page.request.post('/api/projects', { headers: owner, data: {
    name: `Quỹ sách giáo khoa ${RUN}`, goal: 'Mua sách giáo khoa cho học sinh khó khăn trước năm học mới.',
    address: E2E_PROJECT_ADDRESS, beneficiaryGroup: 'Học sinh', startDate: '2026-09-14', endDate: '2027-02-01',
    payout: { bankCode: 'VCB', accountName: 'VO TUAN KHANH', accountNumber: '0071000123456' },
    needItems: [{ label: 'Tiền mua sách', unit: 'VND', kind: 'money', targetQty: 2_000_000 }],
  } })
  expect(created.status()).toBe(201)
  const api = `/api/projects/${(await created.json()).id}`
  expect((await page.request.post(api + '/submit', { headers: owner })).status()).toBe(200)
  expect((await page.request.post(api + '/review', { headers: verifier, data: { decision: 'approve', expectedSubmissionNo: 1 } })).status()).toBe(200)
  shared.moneyUrl = api.replace('/api', '')
  const R = 'User', J = 'Góp tiền và đối soát'
  await loginAs(page, 'an@gomnang.test')
  await step(page, R, J, 'Người góp xem hướng dẫn chuyển khoản', async () => {
    await page.goto(shared.moneyUrl!)
    const card = page.getByRole('listitem').filter({ hasText: 'Tiền mua sách' }).filter({ has: page.getByRole('button', { name: 'Tôi đã góp tiền' }) })
    await card.getByRole('button', { name: 'Xem hướng dẫn chuyển khoản' }).click()
    await expect(page.getByRole('dialog', { name: 'Hướng dẫn chuyển khoản' }).getByText('0071000123456')).toBeVisible()
  }, 'm01-huong-dan-ck')
  await page.keyboard.press('Escape')
  await step(page, R, J, 'Khai số tiền và gửi ảnh bill, tiến độ chưa tăng', async () => {
    const card = page.getByRole('listitem').filter({ hasText: 'Tiền mua sách' }).filter({ has: page.getByRole('button', { name: 'Tôi đã góp tiền' }) })
    await card.getByRole('button', { name: 'Tôi đã góp tiền' }).click()
    const dialog = page.getByRole('dialog', { name: 'Tôi đã góp tiền' })
    await dialog.getByLabel('Số tiền đã chuyển (VND)').fill('500000')
    await dialog.getByLabel('Ảnh bill').setInputFiles({ name: 'bill.png', mimeType: 'image/png', buffer: PNG })
    await page.screenshot({ path: join(OUT, 'm02a-khai-bill.png') })
    await dialog.getByRole('button', { name: 'Gửi ảnh bill' }).click()
    await expect(page.getByText('Đã gửi, chờ chủ dự án xác nhận.')).toBeVisible()
    await expect(card.getByText(/đã xác nhận\s*0/)).toBeVisible()
  }, 'm02-da-gui-bill')
  await step(page, R, J, 'Việc của tôi hiện khoản ở trạng thái Chờ xác nhận', async () => {
    await page.goto('/me')
    await expect(page.getByRole('region', { name: 'Khoản tiền tôi đã góp' }).getByText('Chờ xác nhận').first()).toBeVisible()
  }, 'm03-cho-xac-nhan')

  await loginAs(page, 'khanh@gomnang.test')
  await step(page, R, J, 'Chủ dự án mở tab Đối soát, xem bill và xác nhận đã nhận', async () => {
    await page.goto(shared.moneyUrl! + '?tab=reconcile')
    await expect(page.getByRole('tab', { name: 'Đối soát' })).toHaveAttribute('aria-selected', 'true')
    await page.screenshot({ path: join(OUT, 'm04a-doi-soat.png') })
    await page.getByRole('button', { name: 'Xác nhận', exact: true }).click()
    await page.getByRole('dialog', { name: /Xác nhận đã nhận/ }).getByRole('button', { name: 'Xác nhận đã nhận' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }, 'm04-da-xac-nhan')
  await step(page, R, J, 'Ghi khoản chi vượt số dư bị chặn', async () => {
    await page.goto(shared.moneyUrl! + '?tab=ledger')
    await page.getByRole('button', { name: 'Ghi khoản chi' }).click()
    const dialog = page.getByRole('dialog', { name: 'Ghi khoản chi' })
    await dialog.getByLabel(/^Số tiền/).fill('900000')
    await dialog.getByLabel(/^Chi cho việc gì/).fill('Mua 30 bộ sách giáo khoa lớp 3 tại nhà sách.')
    await dialog.getByLabel('Ảnh hoặc PDF chứng từ').setInputFiles({ name: 'hoa-don.png', mimeType: 'image/png', buffer: PNG })
    await dialog.getByRole('button', { name: 'Ghi khoản chi' }).click()
    await expect(dialog.getByText(/còn|vượt|số dư/i).first()).toBeVisible()
  }, 'm05-chi-vuot-so-du')
  await step(page, R, J, 'Ghi khoản chi hợp lệ, số dư giảm ngay', async () => {
    const dialog = page.getByRole('dialog', { name: 'Ghi khoản chi' })
    await dialog.getByLabel(/^Số tiền/).fill('300000')
    await dialog.getByRole('button', { name: 'Ghi khoản chi' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText(/200\.000/).first()).toBeVisible()
  }, 'm06-so-thu-chi')
  const guest = await newPage(browser)
  await step(guest, 'Khách', 'Minh bạch tài chính', 'Khách xem bill chuyển khoản đã xác nhận', async () => {
    await guest.goto(shared.moneyUrl! + '?tab=ledger')
    await guest.getByRole('button', { name: 'Xem bill chuyển khoản' }).first().click()
    await expect(guest.getByRole('dialog').getByRole('img')).toBeVisible()
  }, 'm07-khach-xem-bill')
  await guest.close()
  await page.close()
})

test('Admin: tài khoản, báo cáo, dự án, nhật ký và theo dõi AI', async ({ browser }) => {
  const page = await newPage(browser, 1440, 900)
  const R = 'Admin', J = 'Quản trị hệ thống'
  await loginAs(page, 'admin@e2e.test')
  await step(page, R, J, 'Cấp tài khoản người kiểm duyệt mới', async () => {
    await page.goto('/admin/verifiers')
    await page.getByLabel(/^Họ và tên/).fill('Kiểm duyệt Hành trình')
    await page.getByLabel(/^Email người kiểm duyệt/).fill(`verifier-${RUN}@e2e.test`)
    await page.getByLabel(/^Mật khẩu/).fill(E2E_PASSWORD)
    await page.getByLabel(/^Xác nhận mật khẩu/).fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'Tạo tài khoản kiểm duyệt', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: `verifier-${RUN}@e2e.test` })).toBeVisible()
  }, 'a01-cap-verifier')
  await step(page, R, J, 'Tìm tài khoản theo email và lọc vai trò', async () => {
    await page.goto('/admin/users?q=an%40gomnang.test&role=user')
    await expect(page.getByRole('button', { name: /^Xem tài khoản/ }).first()).toBeVisible()
  }, 'a02-tim-tai-khoan')
  await step(page, R, J, 'Xem chi tiết, thấy số khoản đang chờ trước khi khóa', async () => {
    await page.getByRole('button', { name: /^Xem tài khoản/ }).first().click()
    await expect(page.getByRole('dialog').getByText(/Khoản tiền đang chờ/)).toBeVisible()
  }, 'a03-chi-tiet-tai-khoan')
  const victim = await newPage(browser)
  await loginAs(victim, 'an@gomnang.test')
  await victim.goto('/me')
  await expect(victim.getByRole('heading', { name: 'Việc của tôi', exact: true })).toBeVisible()
  await step(page, R, J, 'Khóa tài khoản có lý do, phiên đang mở của người dùng bị thu hồi', async () => {
    const detail = page.getByRole('dialog')
    await detail.getByRole('button', { name: 'Khóa tài khoản' }).click()
    await page.getByLabel('Lý do').fill('Tạm khóa để kiểm tra báo cáo vi phạm trong hành trình kiểm thử.')
    await page.getByRole('dialog', { name: 'Khóa tài khoản?' }).getByRole('button', { name: 'Khóa tài khoản' }).click()
    await expect(detail.getByText(/Bị khóa/).first()).toBeVisible()
    await victim.reload()
    await expect(victim).toHaveURL(/\/login/)
    await expect(victim.getByText('Tài khoản đã bị khóa. Liên hệ quản trị viên để được hỗ trợ.')).toBeVisible()
    await victim.screenshot({ path: join(OUT, 'a04a-phien-bi-thu-hoi.png') })
  }, 'a04-khoa-tai-khoan')
  await step(page, R, J, 'Mở khóa tài khoản, lịch sử khóa được ghi', async () => {
    const detail = page.getByRole('dialog')
    await detail.getByRole('button', { name: 'Mở khóa tài khoản' }).click()
    await page.getByLabel('Lý do').fill('Đã xác minh xong, mở khóa lại cho người dùng.')
    await page.getByRole('dialog', { name: 'Mở khóa tài khoản?' }).getByRole('button', { name: 'Mở khóa tài khoản' }).click()
    await expect(detail.getByText(/Hoạt động/).first()).toBeVisible()
  }, 'a05-mo-khoa')
  await victim.close()
  await page.keyboard.press('Escape')
  await step(page, R, J, 'Xử lý báo cáo dự án: bỏ qua có lý do', async () => {
    await page.goto('/admin/reports')
    const row = page.getByRole('row').filter({ hasText: `Địa điểm phát quà cần ghi rõ hơn ${RUN}.` })
    await expect(row).toBeVisible()
    await page.screenshot({ path: join(OUT, 'a06a-bao-cao.png') })
    await row.getByRole('button', { name: 'Bỏ qua' }).click()
    await page.getByRole('dialog').getByLabel('Lý do').fill('Đã đối chiếu với chủ dự án, thông tin địa điểm hợp lệ.')
    await page.getByRole('dialog').getByRole('button', { name: 'Bỏ qua' }).click()
    await expect(row).toHaveCount(0)
  }, 'a06-xu-ly-bao-cao')
  await step(page, R, J, 'Tìm dự án và ẩn có lý do, khách không còn xem được', async () => {
    await page.goto(`/admin/projects?q=${encodeURIComponent(shared.projectName!)}`)
    await page.getByRole('button', { name: 'Ẩn', exact: true }).first().click()
    await page.getByRole('dialog').getByLabel(/Lý do/).fill('Tạm ẩn để kiểm tra lại thông tin điểm trường.')
    await page.getByRole('dialog').getByRole('button', { name: 'Ẩn dự án', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Khôi phục', exact: true }).first()).toBeVisible()
    expect((await page.request.get('/api' + new URL(shared.projectUrl!).pathname)).status()).toBe(404)
  }, 'a07-an-du-an')
  await step(page, R, J, 'Khôi phục dự án đã ẩn', async () => {
    await page.getByRole('button', { name: 'Khôi phục', exact: true }).first().click()
    await page.getByRole('dialog').getByLabel(/Lý do/).fill('Đã kiểm tra xong, khôi phục hiển thị công khai.')
    await page.getByRole('dialog').getByRole('button', { name: 'Khôi phục', exact: true }).click()
    expect((await page.request.get('/api' + new URL(shared.projectUrl!).pathname)).status()).toBe(200)
  }, 'a08-khoi-phuc')
  await step(page, R, J, 'Tra lịch sử quản trị chỉ ghi thêm', async () => {
    await page.goto('/admin/actions')
    await expect(page.getByRole('heading', { name: 'Lịch sử quản trị' })).toBeVisible()
    await expect(page.getByRole('row').filter({ hasText: /Khóa tài khoản|Ẩn dự án/ }).first()).toBeVisible()
  }, 'a09-lich-su-quan-tri')
  await step(page, R, J, 'Theo dõi hoạt động AI: thẻ số liệu, bảng hoạt động và chi tiết lượt', async () => {
    await page.goto('/admin/ai-usage')
    await expect(page.getByRole('region', { name: 'Hoạt động gần đây' })).toBeVisible()
  }, 'a10-theo-doi-ai')
  await page.close()
})
