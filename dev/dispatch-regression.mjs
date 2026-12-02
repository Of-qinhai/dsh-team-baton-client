import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const { chromium, expect } = createRequire(import.meta.url)('playwright/test')
const base = process.env.BATON_PREVIEW_URL ?? 'http://127.0.0.1:4371'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
const failures = []
const job = { id: 'job-example', project: 'example', round: 1, status: 'claimed', phase: 'preparing', progress: { stage: 'fetch', repositoryKey: 'web', label: '拉取远端' } }

async function check(name, run, options = {}) {
  const page = await browser.newPage(options)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.request.post(base + '/__preview', { data: { reset: true, dispatchJobs: [job] } })
    await page.goto(base)
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: '自动任务', exact: true }).click({ timeout: 2000 })
    const dialog = page.getByRole('dialog', { name: '自动任务', exact: true })
    await expect(dialog.getByText('job-example', { exact: true })).toBeVisible()
    await run(page, dialog)
    assert.deepEqual(errors, [])
    console.log('PASS: ' + name)
  } catch (error) {
    failures.push(name)
    console.error('FAIL: ' + name + '\n' + error.message)
  } finally { await page.close() }
}

try {
  await check('preparing task has a stage and no invented session; polling reveals a created session', async (page, dialog) => {
    await expect(dialog.getByText('拉取远端 · web', { exact: true })).toBeVisible()
    await expect(dialog.getByText('尚无可定位的 DSH 会话记录。', { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: '打开会话', exact: true })).toHaveCount(0)
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'running', phase: 'running', sessionId: 'session-dispatch', progress: { stage: 'observe_result', label: '等待 Agent 结果' } }] } })
    const open = dialog.getByRole('button', { name: '打开会话', exact: true })
    await expect(open).toBeVisible({ timeout: 6000 })
    await open.click()
    await expect(page.getByRole('status').filter({ hasText: '已打开示例会话：session-dispatch' })).toBeVisible()
  })

  await check('old failures explain missing diagnostics, paused claiming and absent session', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'needs_review', phase: 'needs_review', progress: undefined }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await expect(dialog.getByText(/部分任务需要人工检查/)).toBeVisible()
    await expect(dialog.getByText(/旧版本未记录具体异常/)).toBeVisible()
    await expect(dialog.getByText('尚无可定位的 DSH 会话记录。', { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: /重试|重新执行/ })).toHaveCount(0)
  })

  await check('safe diagnostic appears and local history remains available offline', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { connection: 'disconnected', dispatchJobs: [{ ...job, status: 'needs_review', phase: 'needs_review', failure: { stage: 'fetch', code: 'command_timeout', message: '拉取远端：命令超时，请检查网络或仓库连接。' } }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await expect(dialog.getByText(/拉取远端：命令超时/)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('button', { name: '自动任务', exact: true })).toBeFocused()
  })

  await check('read errors preserve visible jobs and deleted sessions surface inside the dialog', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'running', phase: 'running', sessionId: 'session-deleted' }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await dialog.getByRole('button', { name: '打开会话', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('会话已删除')
    await page.request.post(base + '/__preview', { data: { failDispatchRead: true } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('自动任务记录无法读取')
    await expect(dialog.getByText('job-example', { exact: true })).toBeVisible()
  })

  await check('interrupted session creation reports uncertainty instead of asserting no session exists', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'needs_review', phase: 'needs_review', progress: { stage: 'create_session', label: '创建 DSH 会话' }, failure: { stage: 'create_session', code: 'operation_failed', message: '创建 DSH 会话：操作未完成。' } }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await expect(dialog.getByText('尚无可定位的 DSH 会话记录。', { exact: true })).toBeVisible()
    await expect(dialog.getByText(/会话创建结果未确认/)).toBeVisible()
    await expect(dialog.getByText('尚未创建 DSH 会话。', { exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('button', { name: '打开会话', exact: true })).toHaveCount(0)
  })

  await check('raw session lookup errors are never displayed by the client', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'running', phase: 'running', sessionId: 'session-dispatch' }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await page.route('**/api/baton', route => route.request().postDataJSON().action === 'session'
      ? route.fulfill({ status: 500, json: { ok: false, error: '/private-error/session token=private-error' } })
      : route.continue())
    await dialog.getByRole('button', { name: '打开会话', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('无法确认会话状态')
    assert.equal((await dialog.textContent()).includes('private-error'), false)
  })

  await check('empty history and narrow dark dialog stay keyboard accessible', async (page, dialog) => {
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    assert.equal(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true)
    await page.keyboard.press('Tab')
    assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true)
    if (process.env.BATON_SCREENSHOT_DIR) {
      await mkdir(process.env.BATON_SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.BATON_SCREENSHOT_DIR, 'dispatch-narrow-dark.png'), fullPage: true })
    }
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await expect(dialog.getByText('暂无本机自动任务', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    const topbar = page.locator('.bt-topbar')
    assert.equal(await topbar.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true)
  }, { viewport: { width: 340, height: 900 } })

  await check('ending an old job requires confirmation and restores claiming without deleting work', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'needs_review', phase: 'needs_review' }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await dialog.getByRole('button', { name: '结束并移除', exact: true }).click()
    const confirmation = page.getByRole('dialog', { name: '结束并移除旧任务', exact: true })
    await expect(confirmation.getByText(/工作区和会话会保留/)).toBeVisible()
    await expect(confirmation.getByRole('button', { name: '确认结束并移除', exact: true })).toBeDisabled()
    if (process.env.BATON_SCREENSHOT_DIR) {
      await mkdir(process.env.BATON_SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.BATON_SCREENSHOT_DIR, 'dispatch-removal-confirmation.png'), fullPage: true })
    }
    await confirmation.getByRole('button', { name: '取消', exact: true }).click()
    const untouched = await (await page.request.get(base + '/__preview/state')).json()
    assert.equal(untouched.dispatchJobs.length, 1)
    await dialog.getByRole('button', { name: '结束并移除', exact: true }).click()
    await confirmation.getByLabel('我已确认该任务没有正在运行或等待批准的 Agent 操作。', { exact: true }).check()
    await confirmation.getByRole('button', { name: '确认结束并移除', exact: true }).click()
    await expect(dialog.getByText('暂无本机自动任务', { exact: true })).toBeVisible()
    await expect(dialog.getByText(/部分任务需要人工检查/)).toHaveCount(0)
    await expect(dialog.getByRole('status').filter({ hasText: '可在飞书重新发送工作项链接' })).toBeVisible()
  })

  await check('an uncertain cancellation keeps the old task visible and preserves confirmation for retry', async (page, dialog) => {
    await page.request.post(base + '/__preview', { data: { dispatchJobs: [{ ...job, status: 'needs_review', phase: 'needs_review' }] } })
    await dialog.getByRole('button', { name: '刷新自动任务', exact: true }).click()
    await dialog.getByRole('button', { name: '结束并移除', exact: true }).click()
    const confirmation = page.getByRole('dialog', { name: '结束并移除旧任务', exact: true })
    await confirmation.getByLabel('我已确认该任务没有正在运行或等待批准的 Agent 操作。', { exact: true }).check()
    await page.route('**/api/baton', route => route.request().postDataJSON().action === 'dispatch.dismiss'
      ? route.fulfill({ status: 409, json: { ok: false, error: '结束结果尚未确认，任务记录保留。' } }) : route.continue())
    await confirmation.getByRole('button', { name: '确认结束并移除', exact: true }).click()
    await expect(confirmation.getByRole('alert')).toContainText('结束结果尚未确认')
    await expect(confirmation.getByLabel('我已确认该任务没有正在运行或等待批准的 Agent 操作。', { exact: true })).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(dialog.getByText('job-example', { exact: true })).toBeVisible()
  })
} finally { await browser.close() }

if (failures.length) throw new Error(failures.length + ' dispatch regression(s) failed')
