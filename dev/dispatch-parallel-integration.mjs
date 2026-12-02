import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { BatonConnection } from '../connection.js'
import { DispatchWorker, JobStore } from '../jobs.js'

const directory = await realpath(await mkdtemp(join(tmpdir(), 'baton-parallel-flow-')))
const reserve = createServer()
reserve.listen(0, '127.0.0.1')
await once(reserve, 'listening')
const port = reserve.address().port
await new Promise(resolve => reserve.close(resolve))
const workerId = randomUUID()
const shared = randomBytes(32).toString('hex')
const workerToken = randomBytes(32).toString('hex')
const bridgeToken = randomBytes(32).toString('hex')
const source = join(directory, 'source')
await mkdir(source)
const git = (...args) => execFileSync('git', args, { cwd: source, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
git('init', '-b', 'main')
git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--allow-empty', '-m', 'fixture')
git('remote', 'add', 'origin', source)
git('update-ref', 'refs/remotes/origin/main', 'HEAD')
await writeFile(join(directory, 'dispatch.json'), JSON.stringify({ workerTokens: { [workerId]: workerToken }, projects: [{ key: 'demo', urlPrefixes: ['https://project.feishu.cn/demo/'], chatIds: ['fixture-chat'], senderIds: ['fixture-user'], workerIds: [workerId] }] }), { mode: 0o600 })
const binary = process.env.BATON_SERVER_BIN ?? fileURLToPath(new URL('../../baton-server/target/debug/baton-server', import.meta.url))
const server = spawn(binary, [], { env: { ...process.env, BATON_SECRET: shared, BATON_BRIDGE_TOKEN: bridgeToken, BATON_DISPATCH_CONFIG: join(directory, 'dispatch.json'), BATON_DB: join(directory, 'baton.db'), BATON_BIND: '127.0.0.1:' + port, TRUSTED_PROXY_CIDRS: '' }, stdio: 'ignore' })
const exited = once(server, 'exit')
const base = 'http://127.0.0.1:' + port
const connection = new BatonConnection({ serverUrl: 'ws://127.0.0.1:' + port + '/ws', secret: shared, userId: workerId, displayName: 'Synthetic concurrency check' })
let worker
async function until(check) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) return
    if (server.exitCode !== null) throw Error('isolated server stopped')
    await delay(25)
  }
  throw Error('isolated verification timed out')
}
async function bridge(action, data) {
  const response = await fetch(base + '/api/dispatch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + bridgeToken }, body: JSON.stringify({ action, data }) })
  assert.equal(response.status, 200)
  return response.json()
}
try {
  await until(async () => { try { return (await fetch(base + '/healthz')).ok } catch { return false } })
  connection.start()
  await until(() => connection.authenticated)
  const intake = suffix => ({ requestId: 'intake-' + suffix, source: { chatId: 'fixture-chat', messageId: 'message-' + suffix, senderId: 'fixture-user' }, text: 'Synthetic work item', workItemUrl: 'https://project.feishu.cn/demo/issue/detail/' + suffix })
  const admitted = await Promise.all(['101', '102', '103'].map(suffix => bridge('submit', intake(suffix))))
  const store = new JobStore(join(directory, 'jobs.json'))
  await store.load()
  const sessions = new Map()
  let prompts = 0
  const adapter = {
    async create() { const sessionId = 'session-' + randomUUID(); sessions.set(sessionId, { cursor: 1, running: false }); return { sessionId } },
    async exists(id) { return sessions.has(id) },
    async state({ sessionId }) { return { ...sessions.get(sessionId), queue: [], pendingInput: [] } },
    async prompt({ sessionId }) { prompts++; sessions.get(sessionId).running = true; return { accepted: true } },
    async wait({ sessionId }) { const state = sessions.get(sessionId); return { reason: state.running ? 'timeout' : 'idle', state: { ...state, queue: [], pendingInput: [] }, output: { records: [], truncated: false } } },
  }
  worker = new DispatchWorker({ connection, store, adapter, configuration: { version: 1, workerToken, maxConcurrentJobs: 2, workspaceRoot: join(directory, 'managed'), projects: [{ key: 'demo', repositories: [{ key: 'app', path: source, remote: 'origin', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', writable: true }], materials: { reader: 'meegle', linkedTools: [] } }] }, materials: async () => ({ text: 'Synthetic materials', linkedSources: [], linkedTools: [] }) })
  await worker.tick()
  await worker.drain()
  assert.equal(prompts, 2)
  const first = store.data.jobs[admitted[0].job.id]
  const second = store.data.jobs[admitted[1].job.id]
  assert.notEqual(first.sessionId, second.sessionId)
  assert.notEqual(first.manifest.root, second.manifest.root)
  const report = async (record, status, summary) => {
    await worker.submitResult({ jobId: record.id, round: record.round, token: record.prompt.token, status, summary, sources: [] }, { sessionId: record.sessionId })
    sessions.get(record.sessionId).running = false
  }
  await report(first, 'awaiting_input', 'Need acceptance details')
  await worker.tick()
  await worker.drain()
  assert.equal(prompts, 3, 'third independent job uses the released slot')
  assert.equal(store.data.jobs[second.id].status, 'running')
  const extra = await connection.request('job.claim', { projects: ['demo'], maxConcurrentJobs: 2, knownJobs: Object.keys(store.data.jobs), workerToken })
  assert.equal(extra.job, null)
  const third = store.data.jobs[admitted[2].job.id]
  await report(third, 'delivered', 'Third task validated')
  await worker.tick()
  const followup = await bridge('input', { requestId: 'followup', jobId: first.id, source: { chatId: 'fixture-chat', messageId: 'followup-message', senderId: 'fixture-user' }, text: 'Acceptance details supplied' })
  assert.equal(followup.job.round, 2)
  await worker.tick()
  await worker.drain()
  assert.equal(prompts, 4)
  const resumed = store.data.jobs[first.id]
  assert.equal(resumed.round, 2)
  assert.equal(resumed.sessionId, first.sessionId)
  assert.deepEqual(resumed.manifest, first.manifest)
  await report(resumed, 'delivered', 'Resumed task validated')
  await worker.tick()
  const status = await bridge('status', { jobId: first.id, source: { chatId: 'fixture-chat', messageId: 'query-message', senderId: 'fixture-user' } })
  assert.equal(status.job.status, 'delivered')
  assert.equal(status.job.text, 'Resumed task validated')
  const events = (await bridge('notifications', { limit: 20 })).events
  const result = events.find(event => event.jobId === first.id && event.round === 2 && event.kind === 'delivered')
  assert.ok(result)
  assert.equal((await bridge('notificationClaim', { eventId: result.id })).claimed, true)
  await bridge('ack', { eventId: result.id, messageId: 'synthetic-notification' })
  assert.ok(!(await bridge('notifications', { limit: 20 })).events.some(event => event.id === result.id))
  assert.equal(git('status', '--porcelain'), '')
  console.log(JSON.stringify({ realRustWebSocketAndWorktrees: true, concurrentSessions: 2, queuedThirdClaimed: true, roundTwoResumedSameSessionAndBaseline: true, statusReadOnly: true, resultEventAcknowledged: true, prompts, modelCalls: 0, realFeishuMessages: 0 }))
} finally {
  worker?.stop()
  await worker?.drain()
  connection.stop()
  server.kill('SIGTERM')
  await exited
  await rm(directory, { recursive: true, force: true })
}
