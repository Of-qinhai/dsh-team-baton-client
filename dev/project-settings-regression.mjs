import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const { chromium, expect } = createRequire(import.meta.url)('playwright/test')
const base = process.env.BATON_PREVIEW_URL ?? 'http://127.0.0.1:4371'
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
const failures = []
async function check(name, run, options = {}) {
  const page = await browser.newPage(options)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.request.post(base + '/__preview', { data: { reset: true } })
    await page.goto(base)
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: '自动接单配置', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '自动接单配置', exact: true })
    await expect(dialog.getByRole('button', { name: '保存配置', exact: true })).toBeEnabled()
    await run(page, dialog)
    assert.deepEqual(errors, [])
    console.log('PASS: ' + name)
  } catch (error) {
    failures.push(name)
    console.error('FAIL: ' + name + '\n' + error.message)
  } finally { await page.close() }
}

async function addProject(dialog) {
  await dialog.getByRole('button', { name: '添加项目', exact: true }).click()
  await dialog.getByLabel('项目标识', { exact: true }).fill('example-project')
  return dialog.getByRole('group', { name: '项目 1', exact: true })
}

async function configureRepository(group, index, environment, key) {
  const repository = group.getByRole('group', { name: '仓库 ' + index, exact: true })
  await repository.getByLabel('仓库标识', { exact: true }).fill(key)
  await repository.getByLabel('从已有工作目录选择', { exact: true }).selectOption(environment)
  await repository.getByRole('button', { name: '读取分支', exact: true }).click()
  await repository.getByLabel('开发基准分支', { exact: true }).selectOption('refs/remotes/origin/dev')
  await repository.getByLabel('交付目标分支', { exact: true }).selectOption('refs/heads/release')
  return repository
}

try {
  await check('saves multiple repositories, defaults to disabled and restores selected branches', async (page, dialog) => {
    await expect(dialog.getByLabel('插件重载后自动接单', { exact: true })).not.toBeChecked()
    const project = await addProject(dialog)
    await configureRepository(project, 1, 'frontend', 'web')
    await project.getByRole('button', { name: '添加仓库', exact: true }).click()
    const reference = await configureRepository(project, 2, 'backend', 'api')
    await reference.getByLabel('允许 Agent 修改此任务工作区中的仓库', { exact: true }).uncheck()
    if (process.env.BATON_SCREENSHOT_DIR) {
      await mkdir(process.env.BATON_SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: join(process.env.BATON_SCREENSHOT_DIR, 'project-settings-desktop.png'), fullPage: true })
    }
    await dialog.getByRole('button', { name: '保存配置', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: '请重载 Baton' })).toBeVisible()
    const state = await (await page.request.get(base + '/__preview/state')).json()
    assert.equal(state.projectSettings.enabled, false)
    assert.equal(state.projectSettings.configuration.projects[0].repositories.length, 2)
    assert.equal(Object.hasOwn(state.projectSettings.configuration, 'workerToken'), false)
    await page.getByRole('button', { name: '自动接单配置', exact: true }).click()
    await expect(dialog.getByLabel('开发基准分支', { exact: true }).first()).toHaveValue('refs/remotes/origin/dev')
    await expect(dialog.getByLabel('交付目标分支', { exact: true }).last()).toHaveValue('refs/heads/release')
    await expect(dialog.getByLabel('允许 Agent 修改此任务工作区中的仓库', { exact: true }).last()).not.toBeChecked()
  })

  await check('changing remote clears branch choices and requires a new explicit baseline', async (_page, dialog) => {
    const project = await addProject(dialog)
    const repository = await configureRepository(project, 1, 'frontend', 'web')
    await repository.getByLabel('远端', { exact: true }).selectOption('upstream')
    await expect(repository.getByLabel('开发基准分支', { exact: true })).toHaveValue('')
    await expect(repository.getByLabel('交付目标分支', { exact: true })).toHaveValue('')
    await repository.getByLabel('开发基准分支', { exact: true }).selectOption('refs/remotes/upstream/main')
    await repository.getByLabel('交付目标分支', { exact: true }).selectOption('refs/heads/main')
    await dialog.getByLabel('插件重载后自动接单', { exact: true }).check()
    await dialog.getByRole('button', { name: '保存配置', exact: true }).click()
    await expect(dialog).not.toBeVisible()
  })

  await check('invalid directory shows a clear error and does not retain stale branches', async (_page, dialog) => {
    const project = await addProject(dialog)
    const repository = await configureRepository(project, 1, 'frontend', 'web')
    await repository.getByLabel('本机 Git 仓库目录', { exact: true }).fill('/invalid/repository')
    await repository.getByRole('button', { name: '读取分支', exact: true }).click()
    await expect(repository.getByRole('alert')).toContainText('Git 仓库根目录')
    await expect(repository.getByLabel('开发基准分支', { exact: true })).toHaveValue('')
  })

  await check('server validation errors preserve edits and focus the error summary', async (page, dialog) => {
    await addProject(dialog)
    await dialog.getByRole('button', { name: '移除仓库', exact: true }).click()
    await dialog.getByRole('button', { name: '保存配置', exact: true }).click()
    await expect(dialog.getByRole('alert')).toContainText('至少需要一个项目和仓库')
    await expect(dialog.getByRole('alert')).toBeFocused()
    await expect(dialog.getByLabel('项目标识', { exact: true })).toHaveValue('example-project')
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('button', { name: '自动接单配置', exact: true })).toBeFocused()
  })

  await check('project form fits a narrow panel and dark theme', async (page, dialog) => {
    const project = await addProject(dialog)
    await configureRepository(project, 1, 'frontend', 'web')
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    assert.equal(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1), true)
    await dialog.getByRole('button', { name: '保存配置', exact: true }).scrollIntoViewIfNeeded()
    if (process.env.BATON_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.BATON_SCREENSHOT_DIR, 'project-settings-narrow-dark.png'), fullPage: true })
  }, { viewport: { width: 480, height: 900 } })

  await check('disable-only bypasses invalid draft fields and preserves saved repositories', async (page, dialog) => {
    const project = await addProject(dialog)
    await configureRepository(project, 1, 'frontend', 'web')
    await dialog.getByLabel('插件重载后自动接单', { exact: true }).check()
    await dialog.getByRole('button', { name: '保存配置', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const before = await (await page.request.get(base + '/__preview/state')).json()
    await page.getByRole('button', { name: '自动接单配置', exact: true }).click()
    await dialog.getByLabel('本机 Git 仓库目录', { exact: true }).fill('/unavailable/volume')
    await dialog.getByRole('button', { name: '仅关闭接单', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    const after = await (await page.request.get(base + '/__preview/state')).json()
    assert.equal(after.projectSettings.enabled, false)
    assert.deepEqual(after.projectSettings.configuration, before.projectSettings.configuration)
  })
} finally { await browser.close() }

if (failures.length) throw new Error(failures.length + ' project settings regression(s) failed')
