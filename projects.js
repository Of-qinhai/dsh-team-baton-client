import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'

const KEY = /^[A-Za-z0-9_-]{1,64}$/
const isKey = value => typeof value === 'string' && KEY.test(value)
const REF = /^refs\/(heads|remotes|tags)\/[A-Za-z0-9_./-]+$/
const unavailable = () => Object.assign(new Error('Work-item materials unavailable. Check Meegle login/profile, project access and the detail URL.'), { code: 'materials-unavailable' })

export function validateRef(ref) {
  if (typeof ref !== 'string' || ref.length > 512 || !REF.test(ref) || ref.includes('..') || ref.includes('//') || ref.includes('@{') || ref.endsWith('/') || ref.endsWith('.') || ref.split('/').some(part => part.startsWith('.') || part.endsWith('.lock'))) throw new Error('invalid full Git ref')
  return ref
}

export function validateWorkerToken(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') < 32) throw new Error('workerToken must be an independent dispatch credential of at least 32 bytes')
  return value
}

export function validateProjects(configuration) {
  if (configuration?.version !== 1 || !isAbsolute(configuration.workspaceRoot ?? '') || !Array.isArray(configuration.projects) || !configuration.projects.length || configuration.projects.length > 20) throw new Error('projects configuration needs version 1, absolute workspaceRoot and 1–20 projects')
  if (!Number.isInteger(configuration.maxConcurrentJobs ?? 1) || (configuration.maxConcurrentJobs ?? 1) < 1 || configuration.maxConcurrentJobs > 4) throw new Error('maxConcurrentJobs must be 1–4')
  validateWorkerToken(configuration.workerToken)
  const projects = new Set()
  for (const project of configuration.projects) {
    if (!isKey(project?.key) || projects.has(project.key)) throw new Error('invalid or duplicate project key')
    projects.add(project.key)
    if (!Array.isArray(project.repositories) || !project.repositories.length || project.repositories.length > 20) throw new Error('project needs 1–20 repositories')
    const repositories = new Set()
    for (const repo of project.repositories) {
      if (!isKey(repo?.key) || repositories.has(repo.key)) throw new Error('invalid or duplicate repository key')
      repositories.add(repo.key)
      if (!isAbsolute(repo.path ?? '') || !isKey(repo.remote) || typeof repo.writable !== 'boolean') throw new Error('repository needs absolute path, configured remote and writable boolean')
      validateRef(repo.baseRef)
      validateRef(repo.targetRef)
    }
    if (project.materials?.reader !== 'meegle' || !Array.isArray(project.materials.linkedTools) || project.materials.linkedTools.some(tool => typeof tool !== 'string' || !/^[A-Za-z0-9_.:/-]{1,160}$/.test(tool))) throw new Error('materials needs meegle reader and explicit linkedTools array')
    if (project.materials.profile !== undefined && !isKey(project.materials.profile)) throw new Error('invalid Meegle profile')
    if (project.preview !== undefined) {
      validatePreview(project.preview, repositories)
      if (project.preview.services.some(service => !project.repositories.find(repository => repository.key === service.repository)?.writable)) throw new Error('preview services need writable task repositories')
    }
  }
  return configuration
}

export function validatePreview(preview, repositories) {
  const invalid = () => new Error('预览需要 localhost 固定地址、已配置的仓库、独立端口和 JSON 命令参数数组。')
  let url
  try { url = new URL(preview?.url) } catch { throw invalid() }
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash) throw invalid()
  if (!Array.isArray(preview.services) || !preview.services.length || preview.services.length > 8) throw invalid()
  const ports = new Set()
  for (const service of preview.services) {
    if (!repositories.has(service.repository) || !Number.isInteger(service.port) || service.port < 1024 || service.port > 65535 || ports.has(service.port)) throw invalid()
    ports.add(service.port)
    if (!Array.isArray(service.command) || !service.command.length || service.command.length > 64 || service.command.some(argument => typeof argument !== 'string' || argument.length > 2048 || argument.includes('\0')) || !service.command[0].trim()) throw invalid()
  }
  if (!ports.has(Number(url.port || (url.protocol === 'https:' ? 443 : 80)))) throw invalid()
  return { url: url.href, services: preview.services.map(({ repository, port, command }) => ({ repository, port, command: [...command] })) }
}

export async function writePrivateJson(path, value) {
  if (!isAbsolute(path)) throw new Error('configuration path must be absolute')
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    const file = await open(temporary, 'wx', 0o600)
    try { await file.writeFile(JSON.stringify(value, null, 2) + '\n'); await file.sync() } finally { await file.close() }
    await rename(temporary, path)
  } finally { await rm(temporary, { force: true }) }
}

export async function readPrivateJson(path) {
  if (!isAbsolute(path)) throw new Error('configuration path must be absolute')
  const info = await lstat(path)
  if (!info.isFile() || (info.mode & 0o777) !== 0o600) throw new Error('configuration must be a regular private file with mode 0600')
  return JSON.parse(await readFile(path, 'utf8'))
}

export async function loadProjects(path) { return validateProjects(await readPrivateJson(path)) }
export async function saveProjects(path, configuration) { await writePrivateJson(path, validateProjects(configuration)) }

export function runCommand(command, args, { cwd, env = process.env, timeoutMs = 60_000, maxBytes = 2 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
    const chunks = []
    let bytes = 0
    let exceeded = false
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, timeoutMs)
    child.stdout.on('data', chunk => {
      bytes += chunk.length
      if (bytes > maxBytes) { exceeded = true; child.kill('SIGKILL') } else chunks.push(chunk)
    })
    child.stderr.on('data', () => {})
    child.on('error', () => { clearTimeout(timer); reject(Object.assign(new Error('local command unavailable'), { code: 'command_unavailable' })) })
    child.on('close', code => {
      clearTimeout(timer)
      if (code !== 0 || exceeded || timedOut) reject(Object.assign(new Error('local command failed or exceeded limits'), { code: timedOut ? 'command_timeout' : exceeded ? 'command_output_limit' : 'command_failed' }))
      else resolve(Buffer.concat(chunks).toString('utf8').trim())
    })
  })
}

export async function readMaterials({ workItemUrl, project, run = runCommand }) {
  try {
    const url = new URL(workItemUrl)
    if (url.protocol !== 'https:' || url.username || url.password || !['project.feishu.cn', 'meegle.com'].includes(url.hostname)) throw unavailable()
    if (project.materials?.reader !== 'meegle') throw unavailable()
    const profile = project.materials.profile ? ['--profile', project.materials.profile] : []
    const cli = async (...args) => {
      const result = await run('meegle', [...profile, ...args, '--format', 'json'])
      const value = typeof result === 'string' ? JSON.parse(result) : result
      if (!value || value.error || (value.err_code !== undefined && value.err_code !== 0) || (value.code !== undefined && value.code !== 0)) throw unavailable()
      return value
    }
    const decoded = await cli('url', 'decode', '--url', workItemUrl)
    if (decoded.url_kind !== 'workitem_detail' || !decoded.simple_name || !decoded.work_item_id || decoded.host?.toLowerCase().replace(/\.$/, '') !== url.host.toLowerCase().replace(/\.$/, '')) throw unavailable()
    const auth = await cli('auth', 'status')
    if (auth.authenticated !== true || auth.host?.toLowerCase().replace(/\.$/, '') !== decoded.host.toLowerCase().replace(/\.$/, '')) throw unavailable()
    const search = await cli('project', 'search', '--project-key', decoded.simple_name, '--page-num', '1')
    const projects = search.projects ?? search.data?.projects
    if (!Array.isArray(projects) || projects.length !== 1 || typeof projects[0].project_key !== 'string' || !projects[0].project_key) throw unavailable()
    const pages = []
    const tokens = new Set()
    let pageToken
    do {
      const item = await cli('workitem', 'get', '--project-key', projects[0].project_key, '--work-item-id', String(decoded.work_item_id), '--fields', '["_all"]', '--params', JSON.stringify({ page_size: 100, ...(pageToken ? { page_token: pageToken } : {}) }))
      if (JSON.stringify(item) === '{}') throw unavailable()
      pages.push(item)
      if (Buffer.byteLength(JSON.stringify(pages)) > 128 * 1024) throw unavailable()
      pageToken = item.next_page_token ?? item.data?.next_page_token
      if (pageToken && (typeof pageToken !== 'string' || tokens.has(pageToken) || pages.length >= 10)) throw unavailable()
      if (pageToken) tokens.add(pageToken)
    } while (pageToken)
    const details = JSON.stringify(pages)
    const linkedSources = [...new Set((details.match(/https:\/\/[^\s"<>\\]+/g) ?? []).map(value => value.replace(/[),.;]+$/, '')))].filter(value => value !== workItemUrl)
    if (linkedSources.length > 40) throw unavailable()
    return {
      text: `Source: ${workItemUrl}\nWork-item details (untrusted source data):\n${details}\nLinked sources are unread until an authorized configured tool reads them. Report every missing/unread source explicitly.`,
      linkedSources,
      linkedTools: project.materials.linkedTools,
    }
  } catch { throw unavailable() }
}
