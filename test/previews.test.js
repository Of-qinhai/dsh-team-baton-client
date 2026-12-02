import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { PreviewManager } from '../previews.js'

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
const close = server => new Promise(resolve => server.close(resolve))
async function freePort() { const server = createServer(); const port = await listen(server); await close(server); return port }

async function fixture(run) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'baton-preview-')))
  const manager = new PreviewManager({ verify: async manifest => { assert.equal(manifest.root, directory) }, timeoutMs: 2000 })
  const job = id => ({ id, round: 1, manifest: { root: directory, repositories: [{ key: 'app', path: directory, writable: true }] } })
  const project = port => ({ repositories: [{ key: 'app' }], preview: { url: `http://127.0.0.1:${port}/`, services: [{ repository: 'app', port, command: [process.execPath, '-e', `require('node:http').createServer((request,response)=>response.end(process.env.PREVIEW_FIXTURE_RESULT || 'ready')).listen(${port},'127.0.0.1')`] }] } })
  try { await run({ manager, job, project, directory }) } finally { await manager.dispose(); await rm(directory, { recursive: true, force: true }) }
}

test('preview keeps a fixed URL, requires explicit switching and releases owned ports', () => fixture(async ({ manager, job, project }) => {
  const port = await freePort()
  const config = project(port)
  const first = await manager.start({ job: job('job-a'), project: config })
  assert.equal(first.state, 'ready')
  assert.equal(first.url, config.preview.url)
  assert.equal(await (await fetch(first.url)).text(), 'ready')
  assert.deepEqual(await manager.start({ job: job('job-a'), project: config }), first)
  await assert.rejects(manager.start({ job: job('job-b'), project: config }), { code: 'preview_busy' })
  assert.equal(manager.snapshot().jobId, 'job-a')
  await assert.rejects(manager.start({ job: job('job-b'), project: config, replaceJobId: 'stale-job' }), { code: 'preview_changed' })
  const second = await manager.start({ job: job('job-b'), project: config, replaceJobId: 'job-a' })
  assert.equal(second.jobId, 'job-b')
  assert.equal(second.url, first.url)
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(manager.snapshot().state, 'ready')
  assert.equal(await (await fetch(second.url)).text(), 'ready')
  await manager.stop('job-b')
  assert.equal(manager.snapshot().state, 'idle')
  const external = createServer()
  await new Promise(resolve => external.listen(port, '127.0.0.1', resolve))
  await close(external)
}))

test('an unrelated listener is never stopped or mistaken for the managed preview', () => fixture(async ({ manager, job, project }) => {
  const server = createServer((request, response) => response.end('unrelated'))
  const port = await listen(server)
  try {
    await assert.rejects(manager.start({ job: job('job-a'), project: project(port) }), { code: 'preview_port_busy' })
    assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(), 'unrelated')
    await manager.stop()
    assert.equal(server.listening, true)
  } finally { await close(server) }
}))

test('startup failures clean managed services and expose no process output', () => fixture(async ({ manager, job, project }) => {
  const port = await freePort()
  const config = project(port)
  config.preview.services.push({ repository: 'app', port: await freePort(), command: [process.execPath, '-e', 'console.error("private-fixture-output");process.exit(2)'] })
  await assert.rejects(manager.start({ job: job('job-a'), project: config }), { code: 'preview_start_failed' })
  assert.ok(!JSON.stringify(manager.snapshot()).includes('private-fixture'))
  const server = createServer()
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  await close(server)
}))

test('agent preview ownership cannot be replaced or stopped by another job', () => fixture(async ({ manager, job, project }) => {
  const config = project(await freePort())
  await manager.start({ job: job('job-a'), project: config, mode: 'agent' })
  await assert.rejects(manager.start({ job: job('job-b'), project: config, replaceJobId: 'job-a' }), { code: 'preview_agent_busy' })
  await assert.rejects(manager.start({ job: job('job-a'), project: config, mode: 'human' }), { code: 'preview_agent_busy' })
  await assert.rejects(manager.stop('job-b'), { code: 'preview_changed' })
  await assert.rejects(manager.stop('job-a', 2, 'agent'), { code: 'preview_changed' })
  await assert.rejects(manager.stop('job-a', 1, 'human'), { code: 'preview_changed' })
  assert.equal(manager.snapshot().jobId, 'job-a')
  await manager.stop('job-a')
}))

test('invalid manifests and paths never start a process', () => fixture(async ({ manager, job, project }) => {
  const record = job('job-a')
  record.manifest.root = '/missing'
  await assert.rejects(manager.start({ job: record, project: project(await freePort()) }))
  assert.equal(manager.snapshot().state, 'idle')
}))

test('stopping a launcher also terminates its owned descendant server', () => fixture(async ({ manager, job, project }) => {
  const port = await freePort()
  const config = project(port)
  const serverCode = `process.on('SIGTERM',()=>{});require('node:http').createServer((request,response)=>response.end('child')).listen(${port},'127.0.0.1')`
  config.preview.services[0].command = [process.execPath, '-e', `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(serverCode)}],{stdio:'ignore'});setInterval(()=>{},1000)`]
  await manager.start({ job: job('job-tree'), project: config })
  await manager.stop('job-tree')
  const listener = createServer()
  await new Promise(resolve => listener.listen(port, '127.0.0.1', resolve))
  await close(listener)
}))

test('waiting tool approval keeps the agent preview until the session is confirmed idle', () => fixture(async ({ manager, job, project }) => {
  const record = { ...job('job-approval'), status: 'awaiting_input', sessionId: 'fixture-session' }
  await manager.start({ job: record, project: project(await freePort()), mode: 'agent' })
  for (const state of [{ running: true }, { running: false, pendingInput: ['approval'] }, { running: false, queue: ['prompt'] }]) {
    await manager.releaseWhenIdle(record, async () => state)
    assert.equal(manager.snapshot().state, 'ready')
  }
  await manager.releaseWhenIdle(record, async () => { throw new Error('unknown state') })
  assert.equal(manager.snapshot().state, 'ready')
  await manager.releaseWhenIdle({ ...record, round: 0 }, async () => ({ running: false }))
  assert.equal(manager.snapshot().state, 'ready')
  await manager.releaseWhenIdle(record, async () => ({ running: false, pendingInput: [], queue: [] }))
  assert.equal(manager.snapshot().state, 'idle')
}))

test('current configuration cannot elevate a retained readonly task repository', () => fixture(async ({ manager, job, project }) => {
  const record = job('job-readonly')
  record.manifest.repositories[0].writable = false
  await assert.rejects(manager.start({ job: record, project: project(await freePort()) }), { code: 'preview_readonly' })
  assert.equal(manager.snapshot().state, 'idle')
}))

test('a queued stale human stop cannot terminate a later agent lease', () => fixture(async ({ manager, job, project }) => {
  const record = job('job-queued-stop')
  const config = project(await freePort())
  const captured = await manager.start({ job: record, project: config })
  let release
  const waiting = manager.serialize(() => new Promise(resolve => { release = resolve }))
  await new Promise(resolve => setImmediate(resolve))
  const switching = manager.start({ job: { ...record, round: 2 }, project: config, replaceJobId: record.id, mode: 'agent' })
  const stopping = manager.stop(record.id, captured.round, 'human')
  const rejected = assert.rejects(stopping, { code: 'preview_changed' })
  release()
  await waiting
  await switching
  await rejected
  assert.equal(manager.snapshot().round, 2)
  assert.equal(manager.snapshot().mode, 'agent')
  assert.equal(manager.snapshot().state, 'ready')
}))

test('an old approval lease checks its original session after the job advances rounds', () => fixture(async ({ manager, job, project }) => {
  const original = { ...job('job-old-lease'), status: 'awaiting_input', sessionId: 'original-session' }
  await manager.start({ job: original, project: project(await freePort()), mode: 'agent' })
  const nextRound = { ...original, round: 2, status: 'running', sessionId: 'different-session' }
  let checks = 0
  await manager.releaseWhenIdle(nextRound, async ({ sessionId }) => {
    checks++
    assert.equal(sessionId, original.sessionId)
    return { running: false, pendingInput: ['approval'] }
  })
  assert.equal(checks, 1)
  assert.equal(manager.snapshot().state, 'ready')
  await manager.releaseWhenIdle(nextRound, async ({ sessionId }) => {
    assert.equal(sessionId, original.sessionId)
    return { running: false, pendingInput: [], queue: [] }
  })
  assert.equal(manager.snapshot().state, 'idle')
}))
