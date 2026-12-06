import { expect, test, type Page } from '@playwright/test'
import { startLocalServers, stopLocalServers } from './local-servers.ts'
import { E2E_PASSWORD } from './fixtures.ts'
import type { AiUsage } from '@gomnang/domain/ai-usage.ts'

test.beforeAll(async () => { test.setTimeout(120_000); await startLocalServers() })
test.afterAll(stopLocalServers)
async function login(page: Page, email = 'admin@e2e.test', home = '/admin/verifiers') {
  await page.goto('/login')
  await page.getByLabel(/^Email/).fill(email)
  await page.getByLabel(/^Mật khẩu/).fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page).toHaveURL('http://127.0.0.1:3100' + home)
}

test('admin guard usage shows clarification and legacy dash', async ({ page }) => {
  const reply = await page.request.post('/api/chat', { data: { message: 'Cho tôi email của An.', history: [] } })
  expect((await reply.json()).status).toBe('clarification')
  await login(page); await page.goto('/admin/ai-usage')
  await expect(page.getByRole('heading', { name: 'Kiểm tra đầu vào' })).toBeVisible()
  await expect(page.getByText('AMBIGUOUS_REQUEST · HTTP 200', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Guard / quyết định' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'E2E_LEGACY · HTTP 200', exact: true })).toBeVisible()
  const legacy = page.getByRole('row').filter({ hasText: 'E2E_LEGACY' })
  await expect(legacy.getByRole('cell', { name: '—', exact: true }).first()).toBeVisible()
})
test('admin sees recorded requests, date filters, errors/retry and mobile metadata', async ({ page }, info) => {
  await login(page)
  const chat = await page.request.post('/api/chat', { data: { message: 'Cách tạo dự án?', history: [] } })
  expect(chat.status()).toBe(200)
  // Admin có nhiều mục nên điều hướng nằm trong menu ở mọi khổ màn hình.
  await page.getByRole('button', { name: /^Mở menu/ }).click()
  await page.getByRole('link', { name: 'Mức sử dụng AI', exact: true }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Khoảng đã áp dụng' })).toBeVisible()
  await expect(page.getByText('RAG_ANSWERED · HTTP 200', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Chi phí TB/request: không áp dụng (local).', { exact: false })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Tokens generation / embedding' })).toBeVisible()
  for (const name of ['Model yêu cầu / thực tế', 'Embedding model', 'Prompt / query prompt']) {
    await expect(page.getByRole('columnheader', { name, exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: /^Chi tiết lượt #\d+$/ }).first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('ai-usage-chat-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('ai-usage-mobile.png'), fullPage: true })
  await page.getByLabel('Khoảng đo').selectOption('custom')
  await page.getByLabel('Từ ngày').fill('2000-01-01'); await page.getByLabel('Đến ngày').fill('2000-01-02')
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByText('Chưa có request trong khoảng đã chọn')).toBeVisible()
  await page.getByLabel('Đến ngày').fill('2000-05-01')
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '92 ngày' })).toBeVisible()
  await page.route('**/api/admin/ai-usage?*', (route) => route.fulfill({ status: 500, json: { error: { code: 'TEST_DB_FAILURE', message: 'Không tải được số liệu thử nghiệm.' } } }))
  await page.getByLabel('Khoảng đo').selectOption('24h'); await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Không tải được số liệu thử nghiệm.' })).toBeVisible()
  await page.unroute('**/api/admin/ai-usage?*')
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Khoảng đã áp dụng' })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: 'Không tải được số liệu thử nghiệm.' })).toHaveCount(0)
})
test('admin reads the original question in the table and the answer in request details', async ({ browser, page }) => {
  const user = await browser.newPage({ baseURL: 'http://127.0.0.1:3100' })
  const message = '  Xin chào!  '
  await login(user, 'khanh@gomnang.test', '/')
  await user.getByRole('button', { name: 'Mở trợ lý GOM NẮNG' }).click()
  await expect(user.getByText(/được lưu 90 ngày/)).toBeVisible()
  await user.getByRole('textbox', { name: 'Câu hỏi cho trợ lý' }).fill(message)
  const [chat] = await Promise.all([
    user.waitForResponse(response => new URL(response.url()).pathname === '/api/chat'),
    user.getByRole('button', { name: 'Gửi câu hỏi' }).click(),
  ])
  const correlationId = chat.headers()['x-chat-run-id']
  expect((await chat.json()).reasonCode).toBe('GREETING')
  await user.close()
  await login(page)
  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('heading', { name: 'Thời gian từng tầng' })).toBeVisible()
  const row = page.getByRole('row').filter({ hasText: correlationId })
  await expect(page.getByRole('columnheader', { name: 'Câu hỏi người dùng' })).toBeVisible()
  const question = row.getByRole('cell', { name: 'Xin chào!', exact: true })
  await expect(question).toBeVisible()
  expect(await question.textContent()).toBe(message)
  await row.getByRole('button', { name: /Chi tiết/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Classifier', { exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Lý do mở nội dung')).toHaveCount(0)
  await expect(dialog.getByText('Xin chào!', { exact: true })).toBeVisible()
  expect(await dialog.getByText('Xin chào!', { exact: true }).textContent()).toBe(message)
  await expect(dialog.getByText(/Mình có thể giúp bạn tìm dự án/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(question).toBeVisible()
})

test('an old filter response cannot overwrite a newer filter and loading is announced', async ({ page }) => {
  await login(page)
  const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('gomnang.httpSession.v1')!).token as string)
  const response = await page.request.get('/api/admin/ai-usage', { headers: { authorization: 'Bearer ' + token } })
  const data = await response.json() as AiUsage
  let release!: () => void
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/admin/ai-usage?*', async (route) => {
    if (route.request().url().includes('period=7d')) {
      await held
      await route.fulfill({ json: { ...data, totals: { ...data.totals, requests: 999 } } })
    } else await route.fulfill({ json: data })
  })
  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('status').filter({ hasText: 'Đang tải mức sử dụng AI' })).toBeAttached()
  await page.getByLabel('Khoảng đo').selectOption('24h'); await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Khoảng đã áp dụng' })).toBeVisible()
  const oldResponse = page.waitForResponse((res) => res.url().includes('ai-usage?period=7d'))
  release(); await oldResponse
  await expect(page.getByText('999', { exact: true })).toHaveCount(0)
})
test('two AI roles: role cards and gatekeeper tab with outcomes and recent assessments', async ({ page }, info) => {
  await login(page)
  const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('gomnang.httpSession.v1')!).token as string)
  const data = await (await page.request.get('/api/admin/ai-usage', { headers: { authorization: 'Bearer ' + token } })).json() as AiUsage
  expect(data.assessment.totals).toMatchObject({ requests: 0, evalRuns: 0 })
  const row = { model: 'qwen3:4b', promptVersion: 'assessment.v2', attempts: 1, inputTokens: 762, outputTokens: 70, projectId: null, projectName: null }
  const assessment: AiUsage['assessment'] = {
    totals: { requests: 3, ok: 2, invalidOutput: 0, failed: 1, modelCalls: 3, evalRuns: 20 },
    latency: { avgMs: 12_300, p95Ms: 19_600 }, tokens: { input: 1524, output: 140, avgPerRequest: 832 },
    byVersion: [{ model: 'qwen3:4b', promptVersion: 'assessment.v2', requests: 3, avgMs: 12_300 }],
    byOutcome: [{ outcome: 'error', errorCode: 'CHAT_MODEL_UNAVAILABLE', count: 1 }, { outcome: 'ok', errorCode: null, count: 2 }],
    recent: [
      { ...row, id: 'a1', createdAt: '2026-10-26T15:38:00Z', outcome: 'ok', errorCode: null, latencyMs: 12_290 },
      { ...row, id: 'a2', createdAt: '2026-10-26T15:30:00Z', outcome: 'error', errorCode: 'CHAT_MODEL_UNAVAILABLE', inputTokens: 0, outputTokens: 0, latencyMs: 15 },
    ],
  }
  await page.route('**/api/admin/ai-usage?*', (route) => route.fulfill({ json: { ...data, assessment } }))
  await page.goto('/admin/ai-usage')
  const cards = page.getByRole('region', { name: 'Các vai AI' })
  await expect(cards.getByRole('heading', { name: 'Trợ lý hỏi đáp' })).toBeVisible()
  await expect(cards.getByRole('heading', { name: 'Người gác cổng' })).toBeVisible()
  await expect(cards.getByText('67%')).toBeVisible()
  await page.getByRole('tab', { name: 'Người gác cổng (3)' }).click()
  await expect(page.getByText('Lần chạy eval không tính: 20')).toBeVisible()
  await expect(page.getByRole('cell', { name: /CHAT_MODEL_UNAVAILABLE/ })).toBeVisible()
  await expect(page.getByRole('row')).toHaveCount(3)
  await page.screenshot({ path: info.outputPath('ai-usage-assessment-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('ai-usage-assessment-mobile.png'), fullPage: true })
})

test('guest cannot see usage or call admin API', async ({ page }) => {
  await page.goto('/admin/ai-usage')
  await expect(page.getByText('Không có quyền xem trang này')).toBeVisible()
  expect((await page.request.get('/api/admin/ai-usage')).status()).toBe(401)
  await expect(page.getByRole('link', { name: 'Mức sử dụng AI', exact: true })).toHaveCount(0)
})
test('ordinary user and verifier cannot see dashboard or call admin API', async ({ page }) => {
  for (const [email, home] of [['khanh@gomnang.test', '/'], ['tam@gomnang.test', '/verify']]) {
    await page.goto('/login')
    await page.getByLabel(/^Email/).fill(email)
    await page.getByLabel(/^Mật khẩu/).fill(E2E_PASSWORD)
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
    await expect(page).toHaveURL('http://127.0.0.1:3100' + home)
    const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('gomnang.httpSession.v1')!).token as string)
    await page.goto('/admin/ai-usage')
    await expect(page.getByText('Không có quyền xem trang này')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Mức sử dụng AI', exact: true })).toHaveCount(0)
    expect((await page.request.get('/api/admin/ai-usage', { headers: { authorization: 'Bearer ' + token } })).status()).toBe(403)
    await page.evaluate(() => sessionStorage.clear())
    await page.reload()
  }
})
