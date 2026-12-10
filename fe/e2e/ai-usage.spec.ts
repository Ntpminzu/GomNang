import { expect, test, type Page } from '@playwright/test'
import { startLocalServers, stopLocalServers } from './local-servers.ts'
import { E2E_PASSWORD } from './fixtures.ts'
import type { AdminAiActivityPage } from '@gomnang/domain/ai-usage.ts'

test.beforeAll(async () => { test.setTimeout(120_000); await startLocalServers() })
test.afterAll(stopLocalServers)
async function login(page: Page, email = 'admin@e2e.test', home = '/admin') {
  await page.goto('/login')
  await page.getByLabel(/^Email/).fill(email)
  await page.getByLabel(/^Mật khẩu/).fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page).toHaveURL('http://127.0.0.1:3100' + home)
}

async function recordUserChat(page: Page, message: string) {
  const login = await page.request.post('/api/auth/login', { data: { email: 'khanh@gomnang.test', password: E2E_PASSWORD } })
  expect(login.ok()).toBe(true)
  const { token } = await login.json()
  const reply = await page.request.post('/api/chat', { headers: { authorization: 'Bearer ' + token }, data: { message, history: [] } })
  expect(reply.ok()).toBe(true)
  return reply
}

test('admin sees Guard columns and missing legacy measurements', async ({ page }) => {
  const reply = await page.request.post('/api/chat', { data: { message: 'Cho tôi email của An.', history: [] } })
  expect((await reply.json()).status).toBe('clarification')
  await login(page); await page.goto('/admin/ai-usage')
  await expect(page.getByRole('columnheader', { name: 'Classifier' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Judge' })).toBeVisible()
  await expect(page.getByRole('cell', { name: /CLARIFY/ }).first()).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Chưa có số đo', exact: true }).first()).toBeVisible()
})
test('admin filters activity, retries a failed load and uses the mobile layout', async ({ page }, info) => {
  await login(page)
  await recordUserChat(page, 'Cách tạo dự án?')
  await page.goto('/admin/ai-usage')
  await expect(page.getByRole('heading', { name: 'Hoạt động gần đây' })).toBeVisible()
  await page.getByLabel('Loại hoạt động').selectOption('rag')
  await expect(page.getByRole('button', { name: 'Cách tạo dự án?' }).first()).toBeVisible()
  await page.setViewportSize({ width: 1920, height: 1000 })
  const table = page.getByRole('table')
  const tableRegion = page.locator('[data-slot="table-container"]').filter({ has: table })
  await expect(page.getByRole('navigation', { name: 'Điều hướng quản trị' })).toBeVisible()
  const contentWidth = await page.getByRole('main').evaluate((main) => {
    const style = getComputedStyle(main)
    return main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  })
  expect((await table.boundingBox())!.width).toBeGreaterThanOrEqual(contentWidth - 2)
  expect(await tableRegion.evaluate(node => node.scrollWidth === node.clientWidth)).toBe(true)
  await page.screenshot({ path: info.outputPath('ai-activity-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 375, height: 812 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await tableRegion.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true)
  await page.getByLabel('Khoảng đo').selectOption('custom')
  await page.getByLabel('Từ ngày').fill('2000-01-01'); await page.getByLabel('Đến ngày').fill('2000-01-02')
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByText('Không có hoạt động khớp bộ lọc.')).toBeVisible()
  await page.getByLabel('Đến ngày').fill('2000-05-01')
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '92 ngày' })).toBeVisible()
  await page.route('**/api/admin/ai-usage/activity?*', route => route.fulfill({ status: 500, json: { error: { code: 'TEST_DB_FAILURE', message: 'Không tải được số liệu thử nghiệm.' } } }))
  await page.getByLabel('Khoảng đo').selectOption('24h')
  await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Không tải được số liệu thử nghiệm.' })).toBeVisible()
  await page.unroute('**/api/admin/ai-usage/activity?*')
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Khoảng đã áp dụng' })).toBeVisible()
})
test('admin opens the RAG request and sees its reply', async ({ page }) => {
  await login(page)
  const reply = await recordUserChat(page, 'Xin chào!')
  expect((await reply.json()).reasonCode).toBe('GREETING')
  await page.goto('/admin/ai-usage')
  await page.getByRole('button', { name: 'Xin chào!', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/Mình có thể giúp bạn tìm dự án/)).toBeVisible()
  await expect(dialog.getByText(/Tổng thời gian request/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})

test('an old filter response cannot overwrite a newer filter', async ({ page }) => {
  await login(page)
  const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('gomnang.httpSession.v1')!).token as string)
  const response = await page.request.get('/api/admin/ai-usage/activity', { headers: { authorization: 'Bearer ' + token } })
  const data = await response.json() as AdminAiActivityPage
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/admin/ai-usage/activity?*', async route => {
    if (route.request().url().includes('period=7d')) {
      await held
      await route.fulfill({ json: { ...data, summary: { ...data.summary, newCount: 999 } } }).catch(() => {})
    } else await route.fulfill({ json: data })
  })
  try {
    await page.goto('/admin/ai-usage')
    await expect(page.getByRole('status').filter({ hasText: 'Đang tải mức sử dụng AI' })).toBeAttached()
    await page.getByLabel('Khoảng đo').selectOption('24h')
    await page.getByRole('button', { name: 'Áp dụng', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Khoảng đã áp dụng' })).toBeVisible()
  } finally { release() }
  await expect(page.getByText('999', { exact: true })).toHaveCount(0)
})
test('mixed activity hides an open Agent event at its own expiry and keeps request metrics', async ({ page }) => {
  await login(page)
  const now = new Date()
  const soon = new Date(+now + 120_000).toISOString()
  const later = new Date(+now + 86_400_000).toISOString()
  const at = now.toISOString()
  const id = '90000000-0000-4000-8000-000000000104'
  const run = '90000000-0000-4000-8000-000000000204'
  const common = {
    role: 'user', activityAt: at, contentState: 'available', status: 'answered',
    requestCount: 1, toolCount: 0, toolNames: [],
    latestRequest: { id: run, startedAt: at, durationMs: 6400, errorCode: null,
      classifier: { state: 'ok', label: 'SAFE', durationMs: 120 }, judge: { state: 'ok', label: 'ALLOW', durationMs: 1800 } },
  } as const
  await page.clock.install({ time: now })
  await page.route('**/api/admin/ai-usage/activity?*', route => route.fulfill({ json: {
    period: { from: at, to: at, timezone: 'Asia/Ho_Chi_Minh' }, asOf: at,
    summary: { newCount: 1, waitingInput: 0, waitingConfirmation: 0, answered: 1, committed: 0, failed: 0 },
    technical: { sampleCount: 1, p50Ms: 6400, p95Ms: 6400, measuredTokenRequests: 0, averageTokens: null },
    items: [
      { ...common, kind: 'agent_interaction', rowKey: 'agent_interaction:' + id, interactionId: id, title: 'Yêu cầu đang mở', expiresAt: later },
      { ...common, kind: 'rag', rowKey: 'rag:1', role: null, interactionId: null, title: 'Một câu hỏi RAG', expiresAt: later },
      { ...common, kind: 'assessment', rowKey: 'assessment:' + id, role: 'verifier', interactionId: null, title: 'Dự án Hoa Mai', expiresAt: null },
      { ...common, kind: 'agent_request', rowKey: 'agent_request:' + run, interactionId: null, title: 'Yêu cầu gặp lỗi', expiresAt: later,
        status: 'failed', latestRequest: { ...common.latestRequest, errorCode: 'AGENT_GUARD_UNAVAILABLE',
          judge: { state: 'failed', label: null, durationMs: 900, errorCode: 'GUARD_TIMEOUT' } } },
    ], nextCursor: null,
  } }))
  await page.route('**/api/admin/ai-usage/agent/interactions/' + id, route => route.fulfill({ json: {
    interactionId: id, status: 'completed', contentState: 'available', expiresAt: later,
    events: [
      { id: 'old', role: 'user', kind: 'message', text: 'Tin từ phiên cũ', expiresAt: soon, occurredAt: at, requestId: run },
      { id: 'new', role: 'assistant', kind: 'message', text: 'Tin trong phiên hiện tại', expiresAt: later, occurredAt: at, requestId: run },
    ],
    requests: [{ requestId: run, startedAt: at, steps: [], telemetry: { durationMs: 6400 } }],
  } }))
  await page.goto('/admin/ai-usage')
  const table = page.getByRole('table')
  await expect(table.getByText('Một câu hỏi RAG')).toBeVisible()
  await expect(table.getByText('Dự án Hoa Mai')).toBeVisible()
  const failed = table.getByRole('row').filter({ hasText: 'Yêu cầu gặp lỗi' })
  await expect(failed.getByText('Judge quá thời gian chờ')).toBeVisible()
  await expect(failed.getByText('GUARD_TIMEOUT', { exact: true })).toBeVisible()
  await table.getByRole('button', { name: 'Yêu cầu đang mở' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Tin từ phiên cũ')).toBeVisible()
  await page.clock.fastForward(121_000)
  await expect(dialog.getByText('Tin từ phiên cũ')).toHaveCount(0)
  await expect(dialog.getByText('Tin trong phiên hiện tại')).toBeVisible()
  await expect(dialog.getByText(/Tổng thời gian · 6,4 s/)).toBeVisible()
  await page.clock.fastForward(86_400_000)
  await expect(dialog.getByText('Tin trong phiên hiện tại')).toHaveCount(0)
  await expect(dialog.getByText(/Tổng thời gian · 6,4 s/)).toBeVisible()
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
    if (home === '/verify') await expect(page).toHaveURL('/verify')
    else await expect(page.getByText('Không có quyền xem trang này')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Mức sử dụng AI', exact: true })).toHaveCount(0)
    expect((await page.request.get('/api/admin/ai-usage', { headers: { authorization: 'Bearer ' + token } })).status()).toBe(403)
    await page.evaluate(() => sessionStorage.clear())
    await page.reload()
  }
})
