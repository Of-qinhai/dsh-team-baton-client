import { spawn } from 'node:child_process'
import { createConnection, createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { validatePreview } from './projects.js'
import { verifyWorkspace } from './workspaces.js'

const failure = code => Object.assign(new Error('本机预览操作未完成，请检查预览配置与端口。'), { code })

async function available(port) {
  for (const host of ['127.0.0.1', '::1']) {
    await new Promise((resolve, reject) => {
      const server = createServer()
      server.once('error', error => {
        if (host === '::1' && ['EAFNOSUPPORT', 'EADDRNOTAVAIL'].includes(error.code)) resolve()
        else reject(failure('preview_port_busy'))
      })
      server.listen({ host, port, exclusive: true }, () => server.close(resolve))
    })
  }
}

async function listening(port) {
  return Promise.any(['127.0.0.1', '::1'].map(host => new Promise((resolve, reject) => {
    const socket = createConnection({ host, port })
    socket.setTimeout(300)
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', reject)
    socket.once('timeout', () => { socket.destroy(); reject(new Error('not ready')) })
  }))).catch(() => false)
}

export class PreviewManager {
  constructor({ verify = verifyWorkspace, timeoutMs = 20_000 } = {}) {
    this.verify = verify
    this.timeoutMs = timeoutMs
    this.queue = Promise.resolve()
    this.current = { state: 'idle' }
    this.children = []
    this.disposed = false
    this.checking = false
    this.lease = undefined
  }

  snapshot() { return { ...this.current } }

  async releaseWhenIdle(record, readState) {
    const preview = this.snapshot()
    const lease = this.lease
    if (this.checking || preview.mode !== 'agent' || preview.jobId !== record?.id || record.round < preview.round || (preview.round === record.round && record.status === 'running') || !lease?.sessionId) return
    this.checking = true
    try {
      const session = await readState({ sessionId: lease.sessionId }, AbortSignal.timeout(2000))
      if (session.running === false && !session.queue?.length && !session.pendingInput?.length) await this.stop(lease.jobId, lease.round, 'agent')
    } catch {} finally { this.checking = false }
  }

  serialize(operation) {
    const pending = this.queue.then(operation)
    this.queue = pending.catch(() => {})
    return pending
  }

  start({ job, project, replaceJobId, mode = 'human' }) {
    return this.serialize(async () => {
      if (this.disposed) throw failure('preview_unavailable')
      if (!job?.manifest || !project?.preview) throw failure('preview_unconfigured')
      const preview = validatePreview(project.preview, new Set(project.repositories.map(repository => repository.key)))
      await this.verify(job.manifest)
      if (preview.services.some(service => job.manifest.repositories.find(repository => repository.key === service.repository)?.writable !== true)) throw failure('preview_readonly')
      if (this.current.jobId === job.id && this.current.round === job.round && this.current.state === 'ready') {
        if (this.current.mode !== mode) throw failure(this.current.mode === 'agent' ? 'preview_agent_busy' : 'preview_busy')
        return this.snapshot()
      }
      if (this.children.length) {
        if (this.current.mode === 'agent') throw failure('preview_agent_busy')
        if (!replaceJobId) throw failure('preview_busy')
        if (replaceJobId !== this.current.jobId) throw failure('preview_changed')
      } else if (replaceJobId && this.current.jobId !== replaceJobId) throw failure('preview_changed')
      await this.stopOwned()
      this.current = { state: 'starting', jobId: job.id, round: job.round, mode }
      this.lease = { jobId: job.id, round: job.round, sessionId: job.sessionId }
      try {
        for (const service of preview.services) await available(service.port)
        for (const service of preview.services) {
          const repository = job.manifest.repositories.find(entry => entry.key === service.repository)
          if (!repository) throw failure('preview_unconfigured')
          const child = spawn(service.command[0], service.command.slice(1), { cwd: repository.path, shell: false, detached: process.platform !== 'win32', stdio: 'ignore' })
          const managed = { child, exited: false }
          this.children.push(managed)
          const ended = () => {
            managed.exited = true
            if (this.children.includes(managed) && this.current.state === 'ready') {
              this.current = { ...this.current, state: 'failed', code: 'preview_process_exited' }
              this.serialize(async () => { if (this.children.includes(managed)) await this.stopOwned() })
            }
          }
          child.once('error', ended)
          child.once('exit', ended)
        }
        const deadline = Date.now() + this.timeoutMs
        while (Date.now() < deadline) {
          if (this.disposed || this.children.some(managed => managed.exited)) throw failure('preview_start_failed')
          const portsReady = (await Promise.all(preview.services.map(service => listening(service.port)))).every(Boolean)
          if (portsReady) {
            try {
              const response = await fetch(preview.url, { redirect: 'manual', signal: AbortSignal.timeout(1000) })
              await response.body?.cancel()
              if (response.status < 500 && !this.children.some(managed => managed.exited)) {
                this.current = { ...this.current, state: 'ready', url: preview.url }
                return this.snapshot()
              }
            } catch {}
          }
          await delay(100)
        }
        throw failure('preview_timeout')
      } catch (error) {
        await this.stopOwned()
        const code = ['preview_port_busy', 'preview_timeout', 'preview_unconfigured'].includes(error.code) ? error.code : 'preview_start_failed'
        this.current = { ...this.current, state: 'failed', code }
        throw failure(code)
      }
    })
  }

  stop(expectedJobId, expectedRound, expectedMode) {
    return this.serialize(async () => {
      if ((expectedJobId && expectedJobId !== this.current.jobId) || (expectedRound !== undefined && expectedRound !== this.current.round) || (expectedMode && expectedMode !== this.current.mode)) throw failure('preview_changed')
      await this.stopOwned()
      this.current = { state: 'idle' }
      this.lease = undefined
      return this.snapshot()
    })
  }

  async stopOwned() {
    const children = this.children.splice(0)
    const signal = (managed, name) => {
      if (!managed.child.pid) return
      try {
        if (process.platform === 'win32') managed.child.kill(name)
        else process.kill(-managed.child.pid, name)
      } catch (error) { if (error.code !== 'ESRCH') throw failure('preview_stop_failed') }
    }
    for (const managed of children) signal(managed, 'SIGTERM')
    if (children.length) {
      const deadline = Date.now() + 1200
      while (Date.now() < deadline && children.some(managed => !managed.exited)) await delay(50)
      for (const managed of children) signal(managed, 'SIGKILL')
      await delay(50)
    }
  }

  async dispose() { this.disposed = true; await this.stop() }
}
