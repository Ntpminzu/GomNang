import { expect, test, type Page } from '@playwright/test'
import { DEMO_IDS } from '@gomnang/domain/demo-data.ts'
import { startLocalServers, stopLocalServers } from './local-servers.ts'
import { E2E_PASSWORD } from './fixtures.ts'

test.beforeAll(async () => { test.setTimeout(120_000); await startLocalServers({ agent: true }) })
test.afterAll(stopLocalServers)

async function login(page: Page, email: string, next: string) {
  await page.goto('/login?next=' + encodeURIComponent(next))
  await page.getByLabel(/^Email/).fill(email)
  await page.getByLabel(/^Mật khẩu/).fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page).toHaveURL('http://127.0.0.1:3100' + next)
}
const panel = (page: Page) => page.getByRole('region', { name: 'Trợ lý GOM NẮNG', exact: true })
async function send(page: Page, message?: string) {
  if (message) await panel(page).getByRole('textbox', { name: 'Câu hỏi cho trợ lý' }).fill(message)
  await panel(page).getByRole('button', { name: 'Gửi câu hỏi' }).click()
}
const chat = (page: Page) => page.getByRole('button', { name: 'Mở trợ lý GOM NẮNG', exact: true })
const close = (page: Page) => panel(page).getByRole('button', { name: 'Đóng trợ lý', exact: true }).click()

test('shared widget reads knowledge and business data, handles stop and unavailable models', async ({ page }) => {
  await login(page, 'mai@gomnang.test', '/me')
  await chat(page).click()
  for (const [message, expected] of [
    ['Cách tạo dự án?', /Bạn cần đăng nhập để tạo dự án/],
    ['Tìm dự án Hoa Mai', /Hoa Mai.*Mái ấm/i],
    ['Tiến độ dự án Hoa Mai', /đã xác nhận 30\/100/],
    ['Khoản góp của tôi', /40 phần/],
  ] as const) {
    await send(page, message)
    await expect(panel(page).getByText(expected).first()).toBeVisible()
  }
  const source = panel(page).getByRole('link', { name: /Cách tạo dự án/ })
  await expect(source).toHaveAttribute('href', /^\/help#/)
  const href = await source.getAttribute('href')
  await page.reload()
  await chat(page).click()
  await expect(source).toHaveAttribute('href', href!)
  await send(page, '__e2e_cancel_agent__')
  await panel(page).getByRole('button', { name: 'Dừng', exact: true }).click()
  await expect(panel(page).getByRole('textbox')).toHaveValue('__e2e_cancel_agent__')
  await send(page, '__e2e_agent_offline__')
  await expect(panel(page).getByText(/Model Agent không khả dụng/)).toBeVisible()
})

test('User creates a draft and reports handover from the dashboard and the project dialog', async ({ page }) => {
  await login(page, 'mai@gomnang.test', '/me')
  await page.getByRole('button', { name: /^Soạn báo bàn giao/ }).first().click()
  await send(page)
  const draft = panel(page).getByRole('region', { name: 'Bản nháp Agent' })
  await expect(draft).toBeVisible()
  await draft.getByRole('textbox', { name: 'Ghi chú bàn giao' }).fill('Đã giao cho người nhận')
  await draft.getByRole('button', { name: 'Lưu chỉnh sửa' }).click()
  await page.route('**/api/agent/drafts/*/confirm', async route => {
    const applied = await route.fetch()
    expect(applied.ok()).toBe(true)
    await route.abort()
  }, { times: 1 })
  await draft.getByRole('button', { name: 'Đã bàn giao', exact: true }).click()
  await draft.getByRole('button', { name: 'Kiểm tra lại kết quả' }).click()
  await expect(panel(page).getByText('Đã báo bàn giao. Người điều phối sẽ xác nhận.')).toBeVisible()
  await send(page, 'Nhận góp 5 phần cơm')
  await expect(draft.getByRole('spinbutton')).toHaveValue('5')
  await draft.getByRole('button', { name: 'Xác nhận góp' }).click()
  await expect(panel(page).getByText('Đã ghi nhận cam kết góp.')).toBeVisible()
  await close(page)
  await page.goto(`/projects/${DEMO_IDS.projects.hoaMai}?tab=contributions`)
  await page.getByRole('button', { name: 'Đã bàn giao', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Soạn với trợ lý' }).click()
  await send(page)
  await draft.getByRole('button', { name: 'Đã bàn giao', exact: true }).click()
  await expect(panel(page).getByText('Đã báo bàn giao. Người điều phối sẽ xác nhận.')).toBeVisible()
})

test('Verifier checks the legacy dossier, confirms a rejection, and Admin sees the exact Agent message', async ({ browser, page }) => {
  const verifier = await browser.newPage({ baseURL: 'http://127.0.0.1:3100' })
  await login(verifier, 'tam@gomnang.test', '/verify')
  await verifier.goto(`/projects/${DEMO_IDS.projects.boKenh}?view=verification`)
  await verifier.getByRole('button', { name: 'Rà với trợ lý' }).click()
  await send(verifier)
  await expect(panel(verifier).getByText(/Hồ sơ cũ chưa có số lần nộp/)).toBeVisible()
  await close(verifier)
  await verifier.getByRole('button', { name: 'Soạn nháp trả hồ sơ' }).click()
  await send(verifier)
  const draft = panel(verifier).getByRole('region', { name: 'Bản nháp Agent' })
  await expect(draft.getByText(/Trả hồ sơ/)).toBeVisible()
  await draft.getByRole('button', { name: 'Xác nhận trả hồ sơ' }).click()
  await expect(verifier).toHaveURL('http://127.0.0.1:3100/verify')
  await verifier.close()

  await login(page, 'admin@e2e.test', '/admin/ai-usage')
  const recent = page.getByRole('region', { name: 'Hoạt động gần đây' })
  await expect(page.getByRole('heading', { name: 'Yêu cầu Agent mới' })).toBeVisible()
  await page.getByLabel('Vai trò').selectOption('verifier')
  const row = recent.getByRole('row').filter({ hasText: 'Soạn lý do và chuẩn bị nháp trả hồ sơ này.' })
  await expect(row).toContainText('prepareReview')
  await row.getByRole('button', { name: 'Soạn lý do và chuẩn bị nháp trả hồ sơ này.' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Soạn lý do và chuẩn bị nháp trả hồ sơ này.', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Bạn kiểm tra bản nháp rồi xác nhận.', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/prepareReview/)).toBeVisible()
  await expect(dialog.getByText(/Classifier/)).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('Khoảng đo').selectOption('custom')
  await page.getByLabel('Từ ngày').fill('2000-01-01')
  await page.getByLabel('Đến ngày').fill('2000-01-02')
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByText('Không có hoạt động khớp bộ lọc.')).toBeVisible()
})

test('User resumes A after asking B on another device and Admin sees two distinct requests', async ({ browser, page }) => {
  const second = await browser.newPage({ baseURL: 'http://127.0.0.1:3100' })
  try {
    await login(page, 'mai@gomnang.test', '/me')
    await chat(page).click()
    await send(page, 'Tôi muốn góp, cần thêm thông tin')
    await expect(panel(page).getByText('Bạn có thể nói rõ thông tin hoặc thao tác bạn cần không?', { exact: true }).last()).toBeVisible()
    await send(page, 'Tiến độ dự án Hoa Mai')
    await expect(panel(page).getByText(/đã xác nhận/).last()).toBeVisible()
    await login(second, 'mai@gomnang.test', '/me')
    await chat(second).click()
    await expect(panel(second).getByText('Tôi muốn góp, cần thêm thông tin', { exact: true }).last()).toBeVisible()
    await send(second, 'Hoa Mai')
    const card = panel(second).getByRole('region', { name: 'Bản nháp Agent' })
    await card.getByRole('button', { name: 'Xác nhận góp' }).click()
    await expect(panel(second).getByText('Đã ghi nhận cam kết góp.', { exact: true }).last()).toBeVisible()
    await second.reload()
    await chat(second).click()
    await expect(panel(second).getByText('Đã ghi nhận cam kết góp.', { exact: true }).last()).toBeVisible()
    const admin = await browser.newPage({ baseURL: 'http://127.0.0.1:3100' })
    try {
      await login(admin, 'admin@e2e.test', '/admin/ai-usage')
      const rows = admin.getByRole('region', { name: 'Hoạt động gần đây' }).locator('tbody tr')
      const row = rows.filter({ hasText: 'Tôi muốn góp, cần thêm thông tin' })
      await expect(row).toContainText('2 request')
      await expect(row).toContainText('Đã ghi nghiệp vụ')
      await row.getByRole('button', { name: 'Tôi muốn góp, cần thêm thông tin' }).click()
      await expect(admin.getByRole('dialog').getByText('Hoa Mai', { exact: true })).toBeVisible()
      await expect(admin.getByRole('dialog').getByText('Đã ghi nhận cam kết góp.', { exact: true })).toBeVisible()
    } finally { await admin.close() }
  } finally { await second.close() }
})
