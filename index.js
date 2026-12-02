/**
 * Host half of Baton: one WebSocket to baton-server, the agent tools, and the
 * authenticated route the panel uses. Session creation lives in session.js so
 * the start state machine stays testable without DSH.
 */
import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { isAbsolute, join } from 'node:path'

import { BatonConnection, readSecret, validateServerUrl } from './connection.js'
import { BatonStartError, LocalState, PHASE, createStarter } from './session.js'
import { acquireDispatchLock, createDshAdapter, DispatchWorker, JobStore, readLocalJobs } from './jobs.js'
import { loadProjects, readPrivateJson, runCommand } from './projects.js'
import { createProjectSettings } from './project-settings.js'
import { PreviewManager } from './previews.js'
import { verifyWorkspace } from './workspaces.js'

export const name = 'baton'
export const inject = ['tools', 'sessionController', 'workspaceRegistry', 'connection']

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SEND_FIELDS = ['room', 'to', 'env', 'title', 'brief']
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

function text(value) {
  return [{ type: 'text', text: value }]
}

async function loadIdentity(base) {
  await mkdir(base, { recursive: true, mode: 0o700 })
  const path = join(base, 'identity.json')
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'))
    if (!UUID.test(parsed?.userId)) throw new Error('invalid installation identity')
    return parsed
  } catch (error) {
    if (error?.code !== 'ENOENT') throw new Error(`identity file is unreadable: ${error.message}`)
  }
  const identity = { userId: randomUUID() }
  await writeFile(path, JSON.stringify(identity), { mode: 0o600 })
  return identity
}

function normalizeEnvironments(entries) {
  if (!Array.isArray(entries)) throw new Error('environments must be an array')
  if (entries.length > 20) throw new Error('at most 20 environments are supported')
  const keys = new Set()
  return entries.map((entry) => {
    if (typeof entry?.key !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(entry.key)) throw new Error(`invalid environment key: ${entry?.key}`)
    if (keys.has(entry.key)) throw new Error(`duplicate environment key: ${entry.key}`)
    keys.add(entry.key)
    if (typeof entry.cwd !== 'string' || !isAbsolute(entry.cwd)) throw new Error(`environment ${entry.key} needs an absolute cwd`)
    const label = typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : entry.key
    if (Array.from(label).length > 40) throw new Error(`environment ${entry.key} label is too long`)
    return { key: entry.key, label, cwd: entry.cwd }
  })
}

function normalizeConfig(config) {
  const environments = normalizeEnvironments(Array.isArray(config?.environments) ? config.environments : [])
  const displayName = config?.displayName?.trim() || (userInfo().username || '未命名').slice(0, 40)
  if (Array.from(displayName).length > 40) throw new Error('displayName must be 1–40 characters')
  return {
    serverUrl: config?.serverUrl,
    secretEnv: config?.secretEnv ?? 'BATON_SECRET',
    secretFile: config?.secretFile,
    displayName,
    environments,
    dispatchEnabled: config?.dispatchEnabled === true,
    projectsFile: config?.projectsFile,
  }
}

async function loadEnvironments(base, seed) {
  const path = join(base, 'environments.json')
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'))
    if (parsed?.version !== 1) throw new Error('unsupported environments file')
    return normalizeEnvironments(parsed.environments)
  } catch (error) {
    if (error?.code === 'ENOENT') return seed
    throw new Error(`environments file is unreadable: ${error.message}`)
  }
}

async function loadSettings(base) {
  const path = join(base, 'settings.json')
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('invalid settings file')
    return {
      ...(typeof parsed.displayName === 'string' && parsed.displayName.trim() ? { displayName: parsed.displayName.trim() } : {}),
      ...(typeof parsed.serverUrl === 'string' && parsed.serverUrl.trim() ? { serverUrl: parsed.serverUrl.trim() } : {}),
      ...(typeof parsed.dispatchEnabled === 'boolean' ? { dispatchEnabled: parsed.dispatchEnabled } : {}),
      ...(typeof parsed.projectsFile === 'string' ? { projectsFile: parsed.projectsFile } : {}),
    }
  } catch (error) {
    if (error?.code === 'ENOENT') return {}
    throw new Error(`settings file is unreadable: ${error.message}`)
  }
}

async function saveEnvironments(base, environments) {
  await mkdir(base, { recursive: true, mode: 0o700 })
  const path = join(base, 'environments.json')
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify({ version: 1, environments }, null, 2), { mode: 0o600, flag: 'wx' })
    await rename(temporary, path)
  } finally {
    await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
}

function advertisedEnvironments(environments) {
  return environments.map(({ key, label }) => ({ key, label }))
}

export async function apply(ctx, config) {
  const base = process.env.BATON_HOME ?? join(homedir(), '.dsh', 'baton')
  const settings = await loadSettings(base)
  const cfg = normalizeConfig({ ...config, ...settings })
  const identity = await loadIdentity(base)
  const projectSettings = createProjectSettings({ base, projectsFile: cfg.projectsFile, userId: identity.userId, enabled: cfg.dispatchEnabled })
  const state = new LocalState(join(base, 'state.json'))
  await state.load()

  let environments = await loadEnvironments(base, cfg.environments)
  let snapshot = { rooms: [], tasks: [] }
  let status = { state: cfg.serverUrl ? 'idle' : 'unconfigured' }
  let connection
  let dispatchWorker
  const previews = new PreviewManager()
  let releaseDispatchLock
  let dispatchStatus = { enabled: cfg.dispatchEnabled, state: cfg.dispatchEnabled ? 'initializing' : 'disabled' }
  let disposed = false
  let preparingSend = Promise.resolve()
  let savingEnvironments = Promise.resolve()
  const details = new Map()

  const adapter = {
    workspaces: new Map(),
    async ensureWorkspace(cwd) {
      const workspace = await ctx.workspaceRegistry.create(cwd, 'Baton')
      this.workspaces.set(workspace.id, workspace)
      return workspace.id
    },
    async create({ workspaceId }) {
      const created = await ctx.sessionController.create({ workspaceId })
      const workspace = this.workspaces.get(workspaceId)
      if (workspace && !workspace.sessionIds.includes(created.sessionId)) await workspace.attachSession(created.sessionId)
      return { sessionId: created.sessionId }
    },
    rename({ sessionId, title }) {
      return ctx.sessionController.rename({ sessionId, title })
    },
    prompt({ sessionId, text: content }) {
      return ctx.sessionController.prompt({
        requestId: randomUUID(),
        sessionId,
        mode: 'queue',
        content: [{ type: 'text', text: content }],
      }, new AbortController().signal)
    },
  }
  const starter = createStarter({ adapter, state })

  const releaseIdleAgentPreview = record => previews.releaseWhenIdle(record, (args, signal) => ctx.sessionController.state(args, signal))

  const normalizeCode = (value) => (typeof value === 'string' ? value.trim().toUpperCase() : '')

  function environmentCwd(key) {
    const entry = environments.find((item) => item.key === key)
    if (!entry) return undefined
    return entry.cwd
  }

  async function canonicalDirectory(path) {
    if (typeof path !== 'string' || !isAbsolute(path)) throw new BatonStartError('invalid-cwd', '请为该环境配置绝对路径。')
    try {
      const canonical = await realpath(path)
      if (!(await stat(canonical)).isDirectory()) throw new Error('not a directory')
      await access(canonical, constants.R_OK | constants.X_OK)
      return canonical
    } catch { throw new BatonStartError('invalid-cwd', '执行目录不存在或不可访问，请先修正环境配置。') }
  }

  function requireConnection() {
    if (!connection) throw new BatonStartError('unconfigured', 'Baton 尚未配置 serverUrl')
    if (!connection.authenticated) throw new BatonStartError('connection-closed', '接力服务暂未连接，请连接后重试。')
    return connection
  }

  function requireRecipient(task) {
    if (task.to.userId !== identity.userId) throw new BatonStartError('forbidden', '只有收件人可以处理这条任务。')
  }

  function isActiveTask(task) {
    return ((task.to.userId === identity.userId ? task.toVisibility : task.fromVisibility) ?? 'active') === 'active'
  }

  async function sendTask(input) {
    const client = requireConnection()
    const payload = Object.fromEntries(SEND_FIELDS.map(field => [field, input[field]]))
    payload.room = normalizeCode(payload.room)
    if (!UUID.test(payload.to) || !/^[A-Za-z0-9_-]{1,64}$/.test(payload.env ?? '') || typeof payload.title !== 'string' || Array.from(payload.title).length < 1 || Array.from(payload.title).length > 120 || typeof payload.brief !== 'string' || !payload.brief || Buffer.byteLength(payload.brief) > 8192) {
      throw new BatonStartError('invalid_request', '请检查收件人、环境、标题及任务说明。')
    }
    if (input.taskId !== undefined && !UUID.test(input.taskId)) throw new BatonStartError('invalid_request', '任务标识无效。')
    let request
    const preparation = preparingSend.then(async () => {
      const original = input.taskId ? state.data.sends[input.taskId] : Object.values(state.data.sends).find(item => item.status === 'unconfirmed' && item.expiresAt > Date.now() && !snapshot.tasks.some(task => task.taskId === item.taskId && task.from.userId === identity.userId) && SEND_FIELDS.every(field => item[field] === payload[field]))
      if (original && !SEND_FIELDS.every(field => original[field] === payload[field])) throw new BatonStartError('conflict', '请先确认原投递结果，再创建新的任务。')
      if (original && original.expiresAt <= Date.now()) throw new BatonStartError('not_found', '这次投递已过期，请新建任务。')
      request = original ?? { ...payload, taskId: input.taskId ?? randomUUID(), createdAt: Date.now(), expiresAt: Date.now() + RETENTION_MS, status: 'unconfirmed' }
      await state.update(data => ({ ...data, sends: { ...data.sends, [request.taskId]: request } }))
    })
    preparingSend = preparation.catch(() => {})
    await preparation
    let result
    try {
      result = await client.taskSend(Object.fromEntries(['taskId', ...SEND_FIELDS].map(field => [field, request[field]])))
    } catch (error) {
      error.taskId = request.taskId
      // A later rejection cannot disprove an earlier commit whose response was lost.
      throw error
    }
    try {
      await state.update(data => ({ ...data, sends: { ...data.sends, [request.taskId]: { ...request, status: 'saved' } } }))
    } catch {
      const error = new BatonStartError('internal', '任务已送出，但本地确认保存失败。重试会使用同一个任务标识。')
      error.taskId = request.taskId
      throw error
    }
    return result
  }

  function localRecords() {
    const records = { ...state.data.tasks }
    for (const [id, record] of Object.entries(records)) {
      if ([PHASE.creating, PHASE.submitting].includes(record.phase) && !starter.isActive(id)) records[id] = { ...record, phase: PHASE.needsReview, error: '本地记录保存失败，请先核对会话和消息。' }
    }
    for (const task of snapshot.tasks) {
      if (task.to.userId === identity.userId && task.status === 'accepted' && !records[task.taskId]) {
        records[task.taskId] = { taskId: task.taskId, phase: PHASE.needsReview, error: '本机没有这次启动的记录，请先在 DSH 中核对后自行处理。' }
      }
    }
    return records
  }

  function panelSnapshot() {
    return {
      ok: true, userId: identity.userId, displayName: cfg.displayName, connection: status,
      rooms: snapshot.rooms, tasks: snapshot.tasks, local: localRecords(),
      outbox: Object.values(state.data.sends).filter(item => item.status === 'unconfirmed' && item.expiresAt > Date.now() && !snapshot.tasks.some(task => task.taskId === item.taskId)),
      environments,
      dispatch: dispatchStatus,
    }
  }

  async function connect() {
    if (!cfg.serverUrl || connection) return
    const { secret } = await readSecret({ envName: cfg.secretEnv, filePath: cfg.secretFile })
    if (disposed) return
    validateServerUrl(cfg.serverUrl)
    connection = new BatonConnection({
      serverUrl: cfg.serverUrl,
      secret,
      userId: identity.userId,
      displayName: cfg.displayName,
      environments: advertisedEnvironments(environments),
      onSnapshot: (next) => {
        snapshot = next
        const active = new Set(next.tasks.map(task => task.taskId))
        for (const id of details.keys()) if (!active.has(id)) details.delete(id)
        const confirmed = new Set(next.tasks.filter(task => task.from.userId === identity.userId).map(task => task.taskId))
        if (Object.values(state.data.sends).some(item => item.status === 'unconfirmed' && confirmed.has(item.taskId))) {
          preparingSend = preparingSend.then(() => state.update(data => ({
            ...data,
            sends: Object.fromEntries(Object.entries(data.sends).map(([id, item]) => [id, confirmed.has(id) ? { ...item, status: 'saved' } : item])),
          }))).catch(() => {}) // The snapshot still prevents reuse if the checkpoint fails.
        }
        return preparingSend
      },
      onStatus: (next) => { status = next; if (next.state === 'online') dispatchWorker?.tick() },
    })
    if (cfg.dispatchEnabled) {
      try {
        const configuration = await loadProjects(cfg.projectsFile ?? join(base, 'projects.json'))
        releaseDispatchLock = await acquireDispatchLock(base)
        const store = new JobStore(join(base, 'jobs.json'))
        await store.load()
        if (disposed) { await releaseDispatchLock(); releaseDispatchLock = undefined; return }
        dispatchWorker = new DispatchWorker({
          connection, store, configuration, adapter: createDshAdapter(ctx),
          onSettled: releaseIdleAgentPreview,
          onError: () => { dispatchStatus = { enabled: true, state: 'attention' } },
        })
        dispatchStatus = { enabled: true, state: 'ready' }
        dispatchWorker.start()
      } catch {
        dispatchStatus = { enabled: true, state: 'configuration_error' }
        await releaseDispatchLock?.()
        releaseDispatchLock = undefined
      }
    }
    if (disposed) return
    connection.start()
  }

  ctx.effect(() => {
    const previewTimer = setInterval(() => {
      const current = previews.snapshot()
      releaseIdleAgentPreview(dispatchWorker?.store.data.jobs[current.jobId])
    }, 2000)
    previewTimer.unref?.()
    connect().catch((error) => { status = { state: 'fatal', detail: error.message } })
    return () => {
      disposed = true
      clearInterval(previewTimer)
      dispatchWorker?.stop()
      connection?.stop()
      Promise.allSettled([dispatchWorker?.drain(), previews.dispose()]).then(() => releaseDispatchLock?.()).catch(() => {})
    }
  }, 'baton: connection')

  function toolError(error) {
    return JSON.stringify({ ok: false, code: error.code ?? 'internal', ...(error.taskId ? { taskId: error.taskId } : {}), error: '接力操作未完成，请在面板检查连接或投递状态；重试请复用 taskId。' })
  }

  const previewMessages = {
    preview_unconfigured: '项目尚未配置本机预览，请在自动接单配置中设置固定地址和启动命令。',
    preview_readonly: '该任务保留的仓库为只读，不能启动会写入文件的预览服务；新配置不会改变旧任务的写入权限。',
    preview_job_unavailable: '任务工作区尚未就绪或记录不可用，请先检查该任务。',
    preview_session_busy: '任务仍在执行、排队或等待批准，请先等待任务停止再验收。',
    preview_session_unknown: '无法确认任务会话已停止，请在 DSH 检查后重试。',
    preview_busy: '已有本机预览正在使用固定端口，请明确确认切换。',
    preview_agent_busy: 'Agent 正在使用固定端口验证，请等待它释放预览。',
    preview_changed: '预览任务已变化，请刷新后重新选择。',
    preview_port_busy: '固定端口被其他程序占用，请先手动停止该服务；插件不会结束外部进程。',
    preview_start_failed: '预览启动失败，请检查 worktree 中的依赖、环境配置及启动命令。',
    preview_timeout: '预览在限定时间内未就绪，请检查端口、启动命令和本机认证配置。',
    preview_process_exited: '预览服务已退出，请检查本机运行环境后重新启动。',
    preview_unavailable: '预览管理器已停止，请重载插件后重试。',
    preview_stop_failed: '预览进程未能停止，请在本机检查后再切换。',
    dispatch_unavailable: '自动任务执行器尚未就绪。',
    result_forbidden: '当前会话无权操作此任务或任务轮次已变化。',
  }
  function previewError(error) {
    const code = Object.hasOwn(previewMessages, error?.code) ? error.code : 'preview_job_unavailable'
    return { ok: false, code, error: previewMessages[code] }
  }
  async function localJob(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw Object.assign(new Error(), { code: 'preview_job_unavailable' })
    const records = dispatchWorker?.store.data ?? await readPrivateJson(join(base, 'jobs.json')).catch(() => undefined)
    const job = records?.jobs?.[id]
    if (!job?.manifest || job.id !== id || job.dismissed || job.status === 'cancelled') throw Object.assign(new Error(), { code: 'preview_job_unavailable' })
    return job
  }
  function toolJob(args, execution) {
    if (!dispatchWorker || dispatchWorker.stopped) throw Object.assign(new Error(), { code: 'dispatch_unavailable' })
    const job = dispatchWorker.store.data.jobs[args?.jobId]
    const sessionId = execution?.agent?.session?.id
    if (typeof sessionId !== 'string' || !job || job.sessionId !== sessionId || job.round !== args.round || !job.prompt?.token || job.prompt.token !== args.token || job.status !== 'running') throw Object.assign(new Error(), { code: 'result_forbidden' })
    return { job, sessionId }
  }
  async function previewProject(job) {
    const configuration = dispatchWorker?.configuration ?? await loadProjects(cfg.projectsFile ?? join(base, 'projects.json'))
    const project = configuration.projects.find(project => project.key === job.project)
    if (!project?.preview) throw Object.assign(new Error(), { code: 'preview_unconfigured' })
    return project
  }

  ctx.effect(() => ctx.tools.register({
    name: 'baton_job_result',
    description: 'Persist the outcome of the current Baton dispatched job. Requires its job ID, round and private result token from the task prompt. Only the matching DSH session may report. Delivery waits for the session to finish; never report success without validation.',
    parameters: { type: 'object', properties: {
      jobId: { type: 'string' }, round: { type: 'integer' }, token: { type: 'string' },
      status: { type: 'string', enum: ['delivered', 'awaiting_input', 'failed'] }, summary: { type: 'string' },
      sources: { type: 'array', items: { type: 'object', properties: { url: { type: 'string' }, status: { type: 'string', enum: ['read', 'unavailable'] }, reason: { type: 'string' } }, required: ['url', 'status'] } },
    }, required: ['jobId', 'round', 'token', 'status', 'summary', 'sources'] },
    output: { schema: { type: 'string' }, render: (_args, value) => text(value) },
    async execute(args, execution) {
      try {
        const { sessionId } = toolJob(args, execution)
        await dispatchWorker.submitResult(args, { sessionId })
        return JSON.stringify({ ok: true, recorded: true, message: '结果已保存在本机，会话结束后上报；这不表示飞书已送达。' })
      } catch (error) { return JSON.stringify(previewError(error)) }
    },
  }), 'baton: dispatch result tool')

  ctx.effect(() => ctx.tools.register({
    name: 'baton_job_preview',
    description: 'Acquire or release the exclusive configured fixed-port localhost preview for the current Baton job. Use start before running browser validation; do not start configured port services through shell tools. Stop after validation. A busy preview must not be evicted; report blocked validation instead.',
    parameters: { type: 'object', properties: { jobId: { type: 'string' }, round: { type: 'integer' }, token: { type: 'string' }, action: { type: 'string', enum: ['start', 'stop'] } }, required: ['jobId', 'round', 'token', 'action'] },
    output: { schema: { type: 'string' }, render: (_args, value) => text(value) },
    async execute(args, execution) {
      try {
        const { job } = toolJob(args, execution)
        if (args.action === 'start') return JSON.stringify({ ok: true, preview: await previews.start({ job, project: await previewProject(job), mode: 'agent' }) })
        if (args.action !== 'stop' || previews.snapshot().mode !== 'agent') throw Object.assign(new Error(), { code: 'preview_changed' })
        return JSON.stringify({ ok: true, preview: await previews.stop(job.id, job.round, 'agent') })
      } catch (error) { return JSON.stringify(previewError(error)) }
    },
  }), 'baton: dispatch preview tool')

  ctx.effect(() => ctx.tools.register({
    name: 'team_rooms',
    description: 'List Baton rooms this install belongs to. Returns room codes, owner ids, member ids, and online flags; names stay in the panel.',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'string' }, render: (_args, value) => text(value) },
    async execute() {
      try {
        await requireConnection()
        const rooms = snapshot.rooms.map((room) => ({
          code: room.code,
          ownerId: room.ownerId,
          members: room.members.map((member) => ({ userId: member.userId, online: Boolean(member.online) })),
        }))
        return JSON.stringify({ ok: true, rooms }, null, 2)
      } catch (error) {
        return toolError(error)
      }
    },
  }), 'baton: rooms tool')

  ctx.effect(() => ctx.tools.register({
    name: 'team_task_send',
    description: 'Send one Baton task to one member of a room. Use a userId from team_rooms; the panel selects people by name. Returns only taskId and status.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'For retrying an uncertain send, reuse the taskId returned with the error; omit for a new task.' },
        room: { type: 'string', description: 'Room code.' },
        to: { type: 'string', description: 'Recipient userId.' },
        env: { type: 'string', description: 'Environment key as configured by the recipient.' },
        title: { type: 'string', description: 'Short task title, at most 120 characters.' },
        brief: { type: 'string', description: 'Task brief, at most 8 KiB UTF-8.' },
      },
      required: ['room', 'to', 'env', 'title', 'brief'],
    },
    output: { schema: { type: 'string' }, render: (_args, value) => text(value) },
    async execute(args) {
      try {
        const result = await sendTask(args)
        return JSON.stringify({ ok: true, taskId: result.task.taskId, status: result.task.status }, null, 2)
      } catch (error) {
        return toolError(error)
      }
    },
  }), 'baton: send tool')

  ctx.effect(() => ctx.tools.register({
    name: 'team_tasks',
    description: 'List Baton tasks related to this install with ids and status only. Remote titles, briefs, display names, and room names never enter the current agent context.',
    parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'string' }, render: (_args, value) => text(value) },
    async execute() {
      try {
        await requireConnection()
        const tasks = snapshot.tasks.filter(isActiveTask).map((task) => ({
          taskId: task.taskId,
          status: task.status,
          fromUserId: task.from.userId,
          direction: task.to.userId === identity.userId ? 'incoming' : 'outgoing',
        }))
        return JSON.stringify({ ok: true, tasks }, null, 2)
      } catch (error) {
        return toolError(error)
      }
    },
  }), 'baton: tasks tool')

  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/baton',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const body = await request.json()
        const action = body?.action
        if (action === 'snapshot') return json(panelSnapshot())
        if (action === 'dispatch.jobs') {
          try {
            const jobs = await readLocalJobs(join(base, 'jobs.json'))
            return json({ ok: true, jobs, dispatch: dispatchStatus, preview: previews.snapshot(), maxConcurrentJobs: dispatchWorker?.configuration.maxConcurrentJobs ?? 1, paused: false })
          } catch { return json({ ok: false, error: '自动任务记录无法读取，请检查本机 jobs.json 的格式与权限。' }, 400) }
        }
        if (action === 'dispatch.preview.status') return json({ ok: true, preview: previews.snapshot() })
        if (['dispatch.workspace', 'dispatch.workspace.open', 'dispatch.preview.start', 'dispatch.preview.stop'].includes(action)) {
          try {
            if (action === 'dispatch.preview.stop') {
              const current = previews.snapshot()
              if (typeof body.jobId !== 'string' || body.jobId !== current.jobId) throw Object.assign(new Error(), { code: 'preview_changed' })
              if (current.mode === 'agent') throw Object.assign(new Error(), { code: 'preview_agent_busy' })
              return json({ ok: true, preview: await previews.stop(body.jobId, current.round, 'human') })
            }
            const job = await localJob(body.jobId)
            await verifyWorkspace(job.manifest)
            if (action === 'dispatch.workspace') return json({ ok: true, path: job.manifest.root, repositories: job.manifest.repositories.map(({ key, path }) => ({ key, path })) })
            if (action === 'dispatch.workspace.open') {
              const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open'
              await runCommand(command, [job.manifest.root], { timeoutMs: 5000 })
              return json({ ok: true, opened: true })
            }
            if (['claimed', 'running'].includes(job.status) || ['preparing', 'creating', 'prompt_intent'].includes(job.phase)) throw Object.assign(new Error(), { code: 'preview_session_busy' })
            if (job.sessionId) {
              let session
              try { session = await ctx.sessionController.state({ sessionId: job.sessionId }, new AbortController().signal) } catch { throw Object.assign(new Error(), { code: 'preview_session_unknown' }) }
              if (session.running !== false || session.queue?.length || session.pendingInput?.length) throw Object.assign(new Error(), { code: 'preview_session_busy' })
            }
            return json({ ok: true, preview: await previews.start({ job, project: await previewProject(job), replaceJobId: body.replaceJobId }) })
          } catch (error) { return json(previewError(error), 409) }
        }
        if (action === 'dispatch.dismiss') {
          if (!dispatchWorker) return json({ ok: false, code: 'dispatch_unavailable', error: '请先启用自动接单并重载插件，连接服务端后再结束任务。' }, 503)
          try { return json({ ok: true, ...await dispatchWorker.dismiss(body.jobId, body.confirmed) }) } catch (error) {
            const messages = {
              confirmation_required: '请先确认该任务的 Agent 执行与待批准操作均已停止。',
              dispatch_busy: '插件正在处理任务状态，请稍后再试。',
              dispatch_offline: '结束任务需要连接服务端，请连接后重试。',
              invalid_job: '当前任务状态已变化，请刷新列表后检查。',
              session_busy: '会话仍在运行、排队或等待批准，请先在 DSH 中停止该任务。',
              session_unavailable: '无法确认会话已停止，任务记录保留，请检查 DSH 会话后重试。',
            }
            const code = Object.hasOwn(messages, error?.code) ? error.code : 'cancel_unconfirmed'
            return json({ ok: false, code, error: messages[code] ?? '结束结果尚未确认，任务记录保留。请检查连接与服务端版本，稍后重试确认。' }, 409)
          }
        }
        if (action === 'projects.list') {
          try { return json({ ok: true, ...await projectSettings.list() }) } catch { return json({ ok: false, error: '项目配置无法读取，请检查本机私有配置文件格式与权限。' }, 400) }
        }
        if (action === 'projects.inspect') {
          try { return json({ ok: true, ...await projectSettings.inspect(body.path) }) } catch (error) { return json({ ok: false, error: error.message }, 400) }
        }
        if (action === 'projects.save') {
          try { return json({ ok: true, ...await projectSettings.save(body) }) } catch (error) { return json({ ok: false, error: error.message }, 400) }
        }
        if (action === 'projects.disable') {
          try { return json({ ok: true, ...await projectSettings.disable() }) } catch { return json({ ok: false, error: '无法保存关闭设置，请检查本机 settings.json 的格式与权限。' }, 400) }
        }
        if (action === 'session') {
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
          if (!sessionId) return json({ ok: false, error: 'sessionId is required' }, 400)
          let stored
          try {
            const persistence = ctx.get('sessionPersistence')
            stored = persistence ? await persistence.stat(sessionId) : undefined
          } catch { return json({ ok: false, error: '暂时无法确认会话状态，请稍后重试。' }, 502) }
          let exists = Boolean(stored)
          if (exists) {
            try {
              const list = await ctx.sessionController.list({}, new AbortController().signal)
              exists = list.items.some(item => item.sessionId === sessionId)
            } catch {}
          }
          return json({ ok: true, exists })
        }
        if (action === 'counts') {
          const records = localRecords()
          const mine = snapshot.tasks.filter(task => task.to.userId === identity.userId && isActiveTask(task))
          const attention = mine.filter(task => task.status === 'pending' || (task.status === 'accepted' && ['unsubmitted', 'needs-review'].includes(records[task.taskId]?.phase ?? 'needs-review'))).length
          return json({ ok: true, attention, pending: mine.filter(task => task.status === 'pending').length })
        }
        if (action === 'environments.list') {
          return json({ ok: true, environments })
        }
        if (action === 'environments.save') {
          const saving = savingEnvironments.then(async () => {
            try {
              const next = normalizeEnvironments(body.environments)
              const canonical = []
              for (const entry of next) canonical.push({ ...entry, cwd: await canonicalDirectory(entry.cwd) })
              await saveEnvironments(base, canonical)
              environments = canonical
            } catch (error) {
              return json({ ok: false, error: error.message }, 400)
            }
            try {
              const result = await connection?.setEnvironments(advertisedEnvironments(environments))
              return json({ ok: true, environments, published: result?.published === true })
            } catch (error) {
              return json({ ok: false, code: 'environment-publish-failed', saved: true, environments, error: `环境已保存到本机，但同步失败：${error.message}` }, 502)
            }
          })
          savingEnvironments = saving.catch(() => {})
          return saving
        }
        const client = requireConnection()
        if (['archive', 'restore', 'delete'].includes(action)) {
          if (action === 'delete' && body.confirmed !== true) throw new BatonStartError('invalid_request', '请确认永久删除这条任务；已有 DSH 会话会保留。')
          if (!UUID.test(body.taskId)) throw new BatonStartError('invalid_request', '任务标识无效。')
          const result = await ({ archive: () => client.taskArchive(body.taskId), restore: () => client.taskRestore(body.taskId), delete: () => client.taskDelete(body.taskId) })[action]()
          await client.sync()
          return json({ ok: true, ...result })
        }
        if (action === 'create') return json({ ok: true, ...(await client.roomCreate(body.name)) })
        if (action === 'join') return json({ ok: true, ...(await client.roomJoin(normalizeCode(body.code))) })
        if (action === 'leave') return json({ ok: true, ...(await client.roomLeave(normalizeCode(body.code))) })
        if (action === 'disband') return json({ ok: true, ...(await client.roomDisband(normalizeCode(body.code))) })
        if (action === 'send') {
          const result = await sendTask(body)
          return json({ ok: true, task: result.task })
        }
        if (action === 'retry-send') {
          const saved = state.data.sends[body.taskId]
          if (!saved) throw new BatonStartError('not_found', '没有找到这次投递记录。')
          return json({ ok: true, ...(await sendTask(saved)) })
        }
        if (action === 'detail') {
          const task = snapshot.tasks.find(item => item.taskId === body.taskId)
          let result = task && details.has(body.taskId) && task.expiresAt > Date.now() ? { task, brief: details.get(body.taskId) } : await client.taskGet(body.taskId)
          details.set(body.taskId, result.brief)
          let record = localRecords()[body.taskId]
          let cwd = null
          let cwdError = null
          if (result.task.to.userId === identity.userId) {
            try { cwd = await canonicalDirectory(record?.cwd && result.task.status === 'accepted' ? record.cwd : environmentCwd(result.task.env)) } catch (error) {
              cwdError = error.message
              if (result.task.status === 'accepted' && record?.phase === PHASE.unsubmitted) {
                await state.update(data => {
                  const current = data.tasks[body.taskId]
                  // A slow detail request must never overwrite an active start.
                  if (current?.phase !== PHASE.unsubmitted || starter.isActive(body.taskId)) return data
                  return { ...data, tasks: { ...data.tasks, [body.taskId]: { ...current, phase: PHASE.needsReview, error: '原执行目录无法确认，请先在 DSH 核对并自行处理。' } } }
                })
                record = localRecords()[body.taskId]
              }
            }
          }
          return json({ ok: true, task: result.task, brief: result.brief, executionBrief: result.task.to.userId === identity.userId ? record?.executionBrief ?? result.brief : result.brief, local: record, cwd, cwdError })
        }
        if (action === 'decline') {
          const result = await client.taskRespond(body.taskId, 'declined')
          return json({ ok: true, task: result.task })
        }
        if (action === 'accept') {
          const result = await client.taskGet(body.taskId)
          const task = result.task
          requireRecipient(task)
          if (task.status === 'declined') throw new BatonStartError('conflict', '这条任务已经拒绝。')
          if (task.status === 'accepted' && !state.get(task.taskId)) throw new BatonStartError('needs-review', '任务已接受但缺少本地记录，请先核对。')
          const executionBrief = body.brief === undefined ? result.brief : body.brief
          if (typeof executionBrief !== 'string' || !executionBrief.trim() || Buffer.byteLength(executionBrief, 'utf8') > 8192) {
            throw new BatonStartError('invalid_request', '启动任务说明不能为空，且不能超过 8192 UTF-8 字节。')
          }
          const cwd = await canonicalDirectory(environmentCwd(task.env))
          if (body.cwd !== cwd) throw new BatonStartError('cwd-changed', '执行目录已变化，请重新查看并确认目录后再接受。')
          const record = await starter.start({
            taskId: task.taskId,
            room: task.room,
            title: task.title,
            brief: executionBrief,
            cwd,
            respond: () => client.taskRespond(task.taskId, 'accepted'),
          })
          return json({ ok: true, record, sessionId: record.sessionId })
        }
        if (action === 'resume') {
          const record = state.get(body.taskId)
          if (!record) return json({ ok: false, error: 'no local record' }, 404)
          const result = await client.taskGet(record.taskId)
          requireRecipient(result.task)
          if (result.task.status !== 'accepted') throw new BatonStartError('conflict', '任务尚未被接受。')
          const resumed = await starter.resume({
            taskId: record.taskId,
            brief: result.brief,
            verify: async existing => {
              let actual
              try { actual = await canonicalDirectory(existing.cwd) } catch (error) {
                if (error.code !== 'invalid-cwd') throw error
              }
              if (!actual || actual !== existing.cwd) {
                await state.put({ ...existing, phase: PHASE.needsReview, error: '原执行目录无法确认，请先在 DSH 核对并自行处理。' })
                throw new BatonStartError('needs-review', '原执行目录无法确认，请先在 DSH 核对并自行处理。')
              }
              if (body.cwd !== actual) throw new BatonStartError('cwd-changed', '请先查看并确认已有会话的执行目录。')
            },
          })
          return json({ ok: true, record: resumed })
        }
        if (action === 'handled') {
          if (body.confirmed !== true) throw new BatonStartError('invalid_request', '请确认已经核对并自行处理这条任务。')
          const result = await client.taskGet(body.taskId)
          requireRecipient(result.task)
          if (result.task.status !== 'accepted') throw new BatonStartError('conflict', '任务尚未被接受。')
          if (!state.get(body.taskId)) await state.put({ taskId: body.taskId, phase: PHASE.needsReview })
          return json({ ok: true, record: await starter.markHandled(body.taskId) })
        }
        return json({ ok: false, error: 'unknown action' }, 400)
      } catch (error) {
        const code = error.code ?? 'internal'
        const statusCode = ['connection-closed', 'unconfigured'].includes(code) ? 503
          : ['cwd-changed', 'brief-changed', 'conflict', 'needs-review', 'start-in-progress', 'already-submitted', 'not-resumable', 'not-reviewable'].includes(code) ? 409
            : code === 'not_found' ? 404 : code === 'forbidden' ? 403 : ['invalid_request', 'invalid-cwd'].includes(code) ? 400 : 500
        return json({ ok: false, code, error: error.message, ...(error.taskId ? { taskId: error.taskId } : {}) }, statusCode)
      }
    },
  }), 'baton: panel route')
}
