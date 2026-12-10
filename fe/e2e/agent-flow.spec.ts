import { expect, test, type Page } from '@playwright/test'
import type { AgentChatResult } from '@gomnang/domain/agent.ts'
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

test('history expiry, missing drafts and failed sends reconcile with the current session snapshot', async ({ page }) => {
  await login(page, 'mai@gomnang.test', '/me')
  const conversationId = crypto.randomUUID()
  const draftId = crypto.randomUUID()
  const requestId = crypto.randomUUID()
  const choices = [{ id: DEMO_IDS.projects.hoaMai, label: 'Chọn Hoa Mai' }]
  let active = true
  let draftPending = true
  let expiresAt = new Date(Date.now() + 60_000).toISOString()
  let expiredHistory = false
  const attempts: { message: string; clientMessageId: string }[] = []
  await page.route('**/api/agent/history*', async route => {
    const session = new URL(route.request().url()).searchParams.get('conversationId')
    if (session && Date.parse(expiresAt) <= Date.now()) {
      await route.fulfill({ status: 404, json: { error: { code: 'AGENT_CONVERSATION_NOT_FOUND', message: 'Phiên hết hạn.' } } })
      return
    }
    const oldItems = expiredHistory ? [{
      id: 'old:1', role: 'assistant', kind: 'message', interactionId: null, occurredAt: '2026-01-01T00:00:00Z',
      expiresAt: new Date(Date.now() - 1000).toISOString(), text: 'Tin từ phiên cũ',
    }] : []
    await route.fulfill({ json: { items: oldItems, nextCursor: null,
      ...(session ? { conversationExpiresAt: expiresAt, activeClarification: active ? { requestId, choices } : null } : {}) } })
  })
  await page.route('**/api/agent/drafts/pending*', route => route.fulfill({ json: {
    items: draftPending ? [{ id: draftId, type: 'create_contribution', version: 1, expiresAt: '2030-01-01T00:00:00Z',
      target: { projectId: DEMO_IDS.projects.hoaMai, projectName: 'Hoa Mai', needItemId: DEMO_IDS.needs.com,
        needLabel: 'Cơm', needKind: 'goods', unit: 'phần' }, input: { quantity: 2 } }] : [], nextCursor: null,
  } }))
  await page.route('**/api/agent/drafts/*/confirm', route => route.abort())
  await page.route('**/api/agent/chat', async route => {
    const body = route.request().postDataJSON() as { message: string; clientMessageId: string }
    attempts.push(body)
    if (body.message === 'Đổi chủ đề') {
      if (attempts.filter(item => item.message === body.message).length === 1) return route.abort()
      active = false
      return route.fulfill({ status: 503, json: { error: { code: 'AGENT_GUARD_UNAVAILABLE', message: 'Guard tạm ngừng.' } } })
    }
    return route.fulfill({ json: { kind: 'clarification', runId: requestId, conversationId, choices,
      message: 'Bạn muốn chọn dự án nào?', sources: [], steps: [] } })
  })
  await chat(page).click()
  await send(page, 'Tôi muốn góp')
  const choice = panel(page).getByRole('button', { name: 'Chọn Hoa Mai' })
  await expect(choice).toBeVisible()
  expiredHistory = true
  await close(page)
  await chat(page).click()
  await expect(choice).toBeVisible()
  await expect(panel(page).getByText('Tin từ phiên cũ')).toHaveCount(0)
  expect(await page.evaluate(id => sessionStorage.getItem('gomnang:agent:conversation:' + id), DEMO_IDS.users.mai)).toBe(conversationId)
  expiredHistory = false

  await send(page, 'Đổi chủ đề')
  await expect(panel(page).getByText(/Không hoàn tất câu trả lời/)).toBeVisible()
  await expect(choice).toBeVisible()
  await panel(page).getByRole('textbox', { name: 'Câu hỏi cho trợ lý' }).fill('Tin khác khi chưa rõ kết quả')
  await expect(panel(page).getByRole('button', { name: 'Gửi câu hỏi' })).toBeDisabled()
  await panel(page).getByRole('button', { name: 'Thử lại' }).click()
  await expect(panel(page).getByText(/Guard tạm ngừng/)).toBeVisible()
  await expect(choice).toHaveCount(0)
  expect(attempts[1].clientMessageId).toBe(attempts[2].clientMessageId)

  await panel(page).getByRole('button', { name: /Bản nháp chờ xác nhận/ }).click()
  await panel(page).getByRole('button', { name: 'Mở nháp' }).click()
  const card = panel(page).getByRole('region', { name: 'Bản nháp Agent' })
  await card.getByRole('button', { name: 'Xác nhận góp' }).click()
  await expect(card.getByRole('button', { name: 'Kiểm tra lại kết quả' })).toBeVisible()
  draftPending = false
  await panel(page).getByRole('button', { name: 'Tải lại', exact: true }).click()
  await expect(card).toHaveCount(0)
  const input = panel(page).getByRole('textbox', { name: 'Câu hỏi cho trợ lý' })
  await expect(input).toBeEnabled()

  await input.fill('Hoa Mai')
  expiresAt = new Date(Date.now() - 1000).toISOString()
  await close(page)
  await chat(page).click()
  await expect(panel(page).getByText(/phiên chat đã hết hạn/i)).toBeVisible()
  await expect(input).toHaveValue('Hoa Mai')
  expect(attempts).toHaveLength(3)
})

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

test('Agent searches province aliases and asks for a ward when the district is ambiguous', async ({ page }) => {
  await login(page, 'mai@gomnang.test', '/me')
  await chat(page).click()
  async function search(message: string) {
    const pending = page.waitForResponse(response => response.url().endsWith('/api/agent/chat') && response.request().method() === 'POST')
    await send(page, message)
    const response = await pending
    expect(response.ok()).toBe(true)
    return await response.json() as AgentChatResult
  }

  for (const alias of ['HCM', 'Hồ Chí Minh', 'TP.HCM']) {
    const result = await search(`Tìm dự án ở ${alias}`)
    expect(result.kind).toBe('reply')
    expect(result.steps).toMatchObject([{ tool: 'findProjects', status: 'ok', resultCount: 2 }])
    expect(result.message).toMatch(/Hoa Mai/)
    expect(result.message).toMatch(/Sách giáo khoa/)
  }
  const keyword = await search('Tìm dự án Hoa Mai ở Hồ Chí Minh')
  expect(keyword.steps).toMatchObject([{ tool: 'findProjects', status: 'ok', resultCount: 1 }])
  expect(keyword.message).toMatch(/Hoa Mai/)

  const ambiguous = await search('Tìm dự án ở quận Gò Vấp cũ')
  expect(ambiguous.kind).toBe('clarification')
  expect(ambiguous.steps).toMatchObject([{ tool: 'findProjects' }])
  await expect(panel(page).getByText(/phường\/xã.*toàn.*Hồ Chí Minh/)).toBeVisible()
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

test('tab reload keeps session, new/duplicated tabs isolate context, topic switch closes choices, and explicit draft edit keeps parallel drafts', async ({ browser, page }) => {
  test.setTimeout(120_000)
  await login(page, 'hung@gomnang.test', '/me')
  await chat(page).click()
  const hoaMaiChoice = (target: Page) => panel(target).getByRole('button', { name: '100 phần cơm cho mái ấm Hoa Mai', exact: true })

  // 1. Câu hỏi có lựa chọn dự án được khôi phục sau reload cùng tab.
  await send(page, 'Tôi muốn góp ở TP.HCM')
  await expect(panel(page).getByText('Bạn muốn góp cho dự án nào?', { exact: true }).last()).toBeVisible()
  await expect(hoaMaiChoice(page)).toBeVisible()
  const storedSession = await page.evaluate((userId) => sessionStorage.getItem('gomnang:agent:conversation:' + userId), DEMO_IDS.users.hung)
  expect(storedSession).toMatch(/^[\da-f-]{36}$/i)

  await page.reload()
  await chat(page).click()
  await expect(hoaMaiChoice(page)).toBeVisible()

  // 2. Tab mở qua window.open (có opener + trình duyệt sao chép sessionStorage) và thao tác Duplicate Tab (sao chép sessionStorage, navigation=navigate) đều mở mạch mới.
  const [openedTab] = await Promise.all([
    page.context().waitForEvent('page'),
    page.evaluate(() => { window.open('/me', '_blank') }),
  ])
  try {
    await openedTab.waitForLoadState('domcontentloaded')
    await chat(openedTab).click()
    await expect(panel(openedTab).getByText('Bạn muốn góp cho dự án nào?').last()).toBeVisible()
    await expect(hoaMaiChoice(openedTab)).toHaveCount(0)
    expect(await openedTab.evaluate((userId) => sessionStorage.getItem('gomnang:agent:conversation:' + userId), DEMO_IDS.users.hung)).toBeNull()
    await send(openedTab, 'Hoa Mai')
    await expect(panel(openedTab).getByText('Bạn có thể nói rõ thông tin hoặc thao tác bạn cần không?', { exact: true }).last()).toBeVisible()
  } finally {
    await openedTab.close()
  }

  const storageEntries = await page.evaluate(() => Object.entries(sessionStorage))
  const duplicatedTab = await page.context().newPage()
  try {
    await duplicatedTab.addInitScript((entries) => {
      if (!sessionStorage.getItem('__dup_seeded')) {
        sessionStorage.setItem('__dup_seeded', '1')
        for (const [key, value] of entries) sessionStorage.setItem(key, value)
      }
    }, storageEntries)
    await duplicatedTab.goto('http://127.0.0.1:3100/me')
    await chat(duplicatedTab).click()
    await expect(panel(duplicatedTab).getByText('Bạn muốn góp cho dự án nào?').last()).toBeVisible()
    await expect(hoaMaiChoice(duplicatedTab)).toHaveCount(0)
    expect(await duplicatedTab.evaluate((userId) => sessionStorage.getItem('gomnang:agent:conversation:' + userId), DEMO_IDS.users.hung)).toBeNull()
  } finally {
    await duplicatedTab.close()
  }

  // 3. Trên tab gốc: đổi chủ đề sẽ đóng câu hỏi cũ và tắt nút dự án; nhắn tên riêng sau đó sẽ được hỏi rõ.
  await send(page, 'Tiến độ dự án Hoa Mai')
  await expect(panel(page).getByText(/đã xác nhận 30\/100/).last()).toBeVisible()
  await expect(hoaMaiChoice(page)).toHaveCount(0)
  await send(page, 'Hoa Mai')
  await expect(panel(page).getByText('Bạn có thể nói rõ thông tin hoặc thao tác bạn cần không?', { exact: true }).last()).toBeVisible()

  // 4. Reload nối tiếp câu trả lời ngắn trong cùng phiên; nút dự án chỉ hoạt động ở câu mới nhất.
  await send(page, 'Tôi muốn góp, cần thêm thông tin')
  await expect(panel(page).getByText('Bạn có thể nói rõ thông tin hoặc thao tác bạn cần không?', { exact: true }).last()).toBeVisible()
  await page.reload()
  await chat(page).click()
  await send(page, 'Hoa Mai')
  const card = panel(page).getByRole('region', { name: 'Bản nháp Agent' })
  await expect(card.getByRole('spinbutton')).toHaveValue('5')
  await expect(hoaMaiChoice(page)).toHaveCount(0)

  // 5. Không chọn nháp thì câu sửa được hướng dẫn mở nháp; sau reload mục Bản nháp chờ xác nhận mặc định thu gọn.
  await send(page, 'Đổi thành 8 phần')
  await expect(panel(page).getByText(/Mở bản nháp cần sửa trong mục Bản nháp chờ xác nhận và bấm Sửa bằng chat/)).toBeVisible()
  await page.reload()
  await chat(page).click()
  const draftsToggle = panel(page).getByRole('button', { name: /Bản nháp chờ xác nhận \(1\)/ })
  await expect(draftsToggle).toHaveAttribute('aria-expanded', 'false')
  await expect(card).toHaveCount(0)

  // 6. Mở thẻ để xem không đổi chế độ compose; bấm Sửa bằng chat mới gắn selectedDraft, sửa xong hoặc đổi đối tượng giữ song song nhiều nháp.
  await draftsToggle.click()
  await expect(draftsToggle).toHaveAttribute('aria-expanded', 'true')
  await panel(page).getByRole('button', { name: 'Mở nháp' }).click()
  await expect(card.getByRole('spinbutton')).toHaveValue('5')
  await expect(panel(page).getByText(/Đang sửa nháp:/)).toHaveCount(0)

  await card.getByRole('button', { name: 'Sửa bằng chat' }).click()
  await expect(panel(page).getByText(/Đang sửa nháp:/)).toBeVisible()
  await send(page, 'Đổi thành 8 phần')
  await expect(card.getByRole('spinbutton')).toHaveValue('8')
  await expect(panel(page).getByText(/Đang sửa nháp:/)).toHaveCount(0)

  await card.getByRole('button', { name: 'Sửa bằng chat' }).click()
  await send(page, 'Đổi sang 6 hộp sữa')
  await expect(panel(page).getByRole('button', { name: /Bản nháp chờ xác nhận \(2\)/ })).toBeVisible()
  await expect(card.getByText(/Góp Sữa/)).toBeVisible()
  await expect(card.getByRole('spinbutton')).toHaveValue('6')
  await card.getByRole('button', { name: 'Xác nhận góp' }).click()
  await expect(panel(page).getByText('Đã ghi nhận cam kết góp.').last()).toBeVisible()

  await expect(panel(page).getByRole('button', { name: /Bản nháp chờ xác nhận \(1\)/ })).toBeVisible()
  const remainingItem = panel(page).getByRole('list', { name: 'Danh sách bản nháp chờ xác nhận' }).getByRole('listitem')
  await expect(remainingItem).toContainText('Góp Cơm')
  await remainingItem.getByRole('button', { name: 'Mở nháp' }).click()
  await expect(card.getByRole('spinbutton')).toHaveValue('8')
  await card.getByRole('button', { name: 'Xác nhận góp' }).click()
  await expect(panel(page).getByText('Đã ghi nhận cam kết góp.').last()).toBeVisible()

  // 7. Admin kiểm tra request mới chỉ có mẫu Xử lý, không sinh Phân luồng.
  const admin = await browser.newPage({ baseURL: 'http://127.0.0.1:3100' })
  try {
    await login(admin, 'admin@e2e.test', '/admin/ai-usage')
    const rows = admin.getByRole('region', { name: 'Hoạt động gần đây' }).locator('tbody tr')
    const row = rows.filter({ has: admin.getByRole('button', { name: 'Hoa Mai', exact: true }) }).filter({ hasText: 'Đã ghi nghiệp vụ' }).first()
    await expect(row).toContainText('Đã ghi nghiệp vụ')
    await row.getByRole('button', { name: 'Hoa Mai', exact: true }).click()
    const dialog = admin.getByRole('dialog')
    await expect(dialog.getByText(/Xử lý · Classifier/).first()).toBeVisible()
    await expect(dialog.getByText(/Phân luồng/)).toHaveCount(0)
  } finally {
    await admin.close()
  }
})
