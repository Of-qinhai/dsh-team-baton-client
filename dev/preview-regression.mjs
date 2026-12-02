import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const { chromium, expect } = createRequire(import.meta.url)('playwright/test')
const base = process.env.BATON_PREVIEW_URL ?? 'http://127.0.0.1:4389'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
const page = await browser.newPage({ viewport: { width: 1100, height: 940 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.request.post(base + '/__preview', { data: { reset: true, dispatchJobs: ['job-a', 'job-b'].map(id => ({ id, project: 'example', round: 1, status: 'delivered', phase: 'delivered', workspaceReady: true, summary: '已完成，等待验收。', reportPending: false })), projectSettings: { enabled: false, credentialReady: true, configuration: { version: 1, maxConcurrentJobs: 1, workspaceRoot: '/example/baton-workspaces', projects: [{ key: 'example', repositories: [{ key: 'app', path: '/example/workspace/web', remote: 'origin', baseRef: 'refs/remotes/origin/dev', targetRef: 'refs/heads/dev', writable: true }], materials: { reader: 'meegle', linkedTools: [] } }] } } } })
  await page.goto(base)
  await page.getByRole('button', { name: '自动任务', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '自动任务', exact: true })
  const first = dialog.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'job-a', exact: true }) })
  const second = dialog.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'job-b', exact: true }) })
  await first.getByRole('button', { name: '本机验收', exact: true }).click()
  await expect(first.getByRole('link', { name: '打开本机预览', exact: true })).toHaveAttribute('href', 'http://localhost:5173/')
  await second.getByRole('button', { name: '本机验收', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: '切换本机预览', exact: true })
  await expect(confirmation).toContainText('job-a')
  await confirmation.getByRole('button', { name: '取消', exact: true }).click()
  await expect(first.getByRole('link', { name: '打开本机预览', exact: true })).toBeVisible()
  await second.getByRole('button', { name: '本机验收', exact: true }).click()
  await confirmation.getByRole('button', { name: '确认切换', exact: true }).click()
  await expect(second.getByRole('link', { name: '打开本机预览', exact: true })).toHaveAttribute('href', 'http://localhost:5173/')
  if (process.env.BATON_SCREENSHOT_DIR) {
    await mkdir(process.env.BATON_SCREENSHOT_DIR, { recursive: true })
    await page.screenshot({ path: join(process.env.BATON_SCREENSHOT_DIR, 'fixed-port-preview.png'), fullPage: true })
  }
  await second.getByRole('button', { name: '停止预览', exact: true }).click()
  await expect(dialog.getByRole('link', { name: '打开本机预览', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '自动接单配置', exact: true }).click()
  const settings = page.getByRole('dialog', { name: '自动接单配置', exact: true })
  await settings.getByLabel('同时执行任务数').fill('2')
  await settings.getByText('本机预览设置', { exact: true }).click()
  await settings.getByLabel('启用固定端口预览').check()
  await settings.getByLabel('本机预览地址').fill('http://localhost:5173/')
  await settings.getByRole('button', { name: '保存配置', exact: true }).click()
  await expect(settings).not.toBeVisible()
  const state = await (await page.request.get(base + '/__preview/state')).json()
  assert.equal(state.projectSettings.configuration.maxConcurrentJobs, 2)
  assert.equal(state.projectSettings.configuration.projects[0].preview.url, 'http://localhost:5173/')
  assert.deepEqual(errors, [])
  console.log('PASS: shared fixed-port preview, confirmation, unchanged URL and visual configuration')
} finally { await browser.close() }
