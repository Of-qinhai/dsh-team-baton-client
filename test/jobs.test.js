import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { acquireDispatchLock, DispatchWorker, JobStore, createDshAdapter } from '../jobs.js'

const job = () => ({ id: 'job-1', project: 'example', text: 'Synthetic task', workItemUrl: 'https://project.feishu.cn/sample/story/detail/123', round: 1 })
const manifest = { root: '/private/managed/job-1', repositories: [{ key: 'app', path: '/private/managed/job-1/app', source: '/private/source', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', sha: 'a'.repeat(40), branch: 'baton/job-1/app', writable: true }] }
async function fixture(t, options = {}) {
  const base = await mkdtemp(join(tmpdir(), 'baton-jobs-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const store = new JobStore(join(base, 'jobs.json'))
  await store.load()
  const calls = { requests: [], prompts: [], creates: [], waits: [] }
  let claimed = false
  let inputs = []
  let output = ''
  let cursor = 10
  const connection = { authenticated: true, async request(type, data) {
    calls.requests.push({ type, data: structuredClone(data) })
    if (type === 'job.claim') {
      if (inputs.length) return { job: { ...job(), round: inputs[0].round }, recovery: false }
      const next = claimed ? null : job()
      claimed = true
      return { job: next, recovery: false }
    }
    if (type === 'job.inputs') return { inputs }
    if (type === 'job.inputAck' && options.ackFailure) throw Error('lost ack')
    if (type === 'job.inputAck') inputs = []
    return { ok: true }
  } }
  const adapter = {
    async create(root) { calls.creates.push(root); return { sessionId: 'session-private' } },
    async state() { return { running: false, cursor, pendingInput: [] } },
    async prompt(args) {
      const disk = JSON.parse(await readFile(store.path))
      assert.equal(disk.jobs['job-1'].phase, 'prompt_intent')
      assert.equal(disk.jobs['job-1'].prompt.requestId, args.requestId)
      calls.prompts.push(args)
      if (options.promptFailure) throw Error('unknown acceptance')
      return { accepted: true }
    },
    async wait(args) { calls.waits.push(args); return { reason: 'idle', state: { running: false, cursor: ++cursor, pendingInput: [] }, output: { records: [{ type: 'event', event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: output }] } } } }] } } },
  }
  const settings = { store, connection, adapter, configuration: { workerToken: 'x'.repeat(40), workspaceRoot: '/private/managed', projects: [{ key: 'example', repositories: [], materials: { linkedTools: [] } }] },
    prepare: async () => structuredClone(manifest), verify: async () => {}, materials: async () => ({ text: 'Read details', linkedSources: [], linkedTools: [] }) }
  const worker = new DispatchWorker(settings)
  return { store, worker, calls, settings, setInputs(value) { inputs = value }, finish(status = 'delivered', text = 'Implemented; tests passed') {
    const record = store.data.jobs['job-1']
    output = `BATON_RESULT ${JSON.stringify({ token: record.prompt.token, round: record.round, status, summary: text, sources: [] })}`
  } }
}

test('claim prepares manifest before first running update and prompts exactly once', async t => {
  const f = await fixture(t)
  await Promise.all([f.worker.tick(), f.worker.tick()])
  assert.equal(f.calls.prompts.length, 1)
  assert.deepEqual(f.calls.creates, [manifest.root])
  const running = f.calls.requests.find(call => call.type === 'job.update')
  assert.equal(running.data.status, 'running')
  assert.ok(running.data.manifest)
  assert.equal(JSON.stringify(running).includes('/private'), false)
  assert.equal(JSON.stringify(running).includes('session-private'), false)
  assert.equal((await stat(f.store.path)).mode & 0o777, 0o600)
  assert.match(f.calls.prompts[0].text, /workflow guardrails/)
  assert.match(f.calls.prompts[0].text, /BATON_RESULT/)
})

test('idle without explicit report needs review and never implies success', async t => {
  const f = await fixture(t)
  await f.worker.tick()
  await f.worker.tick()
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  assert.equal(f.calls.requests.some(call => call.data.status === 'delivered'), false)
})

test('explicit report delivers bounded sanitized text and followup reuses session and baselines once', async t => {
  const f = await fixture(t)
  await f.worker.tick()
  f.finish('delivered', 'Changed /private/managed/job-1/app; session-private ' + 'x'.repeat(9000))
  await f.worker.tick()
  const delivery = f.calls.requests.find(call => call.data.status === 'delivered')
  assert.ok(Buffer.byteLength(delivery.data.text) <= 4096)
  assert.equal(delivery.data.text.includes('/private'), false)
  assert.equal(delivery.data.text.includes('session-private'), false)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Revise it' }])
  await Promise.all([f.worker.tick(), f.worker.tick()])
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.calls.prompts[1].sessionId, 'session-private')
  assert.equal(f.calls.creates.length, 1)
  assert.equal(f.store.data.jobs['job-1'].manifest.repositories[0].sha, manifest.repositories[0].sha)
  assert.equal(f.calls.requests.filter(call => call.type === 'job.inputAck').length, 1)
  assert.equal(f.store.data.jobs['job-1'].round, 2)
})

test('unknown prompt acceptance and restart block retries and never acknowledge input', async t => {
  const f = await fixture(t, { promptFailure: true })
  await f.worker.tick()
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  await f.worker.tick()
  assert.equal(f.calls.prompts.length, 1)
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  const worker = new DispatchWorker({ ...f.settings, store: restarted })
  await worker.tick()
  assert.equal(f.calls.prompts.length, 1)
  assert.equal(f.calls.requests.some(call => call.type === 'job.inputAck'), false)
})

test('restart while executing requires review without rerunning prompt', async t => {
  const f = await fixture(t)
  await f.worker.tick()
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  assert.equal(restarted.data.jobs['job-1'].status, 'needs_review')
  await new DispatchWorker({ ...f.settings, store: restarted }).tick()
  assert.equal(f.calls.prompts.length, 1)
})

test('lost input acknowledgement retries acknowledgement without duplicating followup', async t => {
  const f = await fixture(t, { ackFailure: true })
  await f.worker.tick()
  f.finish('awaiting_input', 'Need acceptance criteria')
  await f.worker.tick()
  f.setInputs([{ id: 'input-2', round: 2, text: 'Criteria supplied' }])
  await f.worker.tick()
  await f.worker.tick()
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.calls.requests.filter(call => call.type === 'job.inputAck').length, 2)
})

test('missing materials return awaiting input without creating a session', async t => {
  const f = await fixture(t)
  const worker = new DispatchWorker({ ...f.settings, materials: async () => { throw Object.assign(Error('auth unavailable'), { code: 'materials-unavailable' }) } })
  await worker.tick()
  assert.equal(f.calls.prompts.length, 0)
  assert.equal(f.store.data.jobs['job-1'].status, 'awaiting_input')
})

test('DSH adapter uses actual state/prompt/wait shapes and mandatory signals', async () => {
  const calls = []
  const workspace = { id: 'workspace', sessionIds: [], async attachSession(id) { calls.push(['attach', id]) } }
  const controller = Object.fromEntries(['create', 'rename', 'state', 'prompt', 'wait'].map(name => [name, async (args, signal) => {
    calls.push([name, args, signal])
    if (name === 'create') return { sessionId: 'session' }
    if (['state', 'prompt', 'wait'].includes(name)) assert.ok(signal instanceof AbortSignal)
    if (name === 'prompt') return { accepted: true }
  }]))
  const adapter = createDshAdapter({ workspaceRegistry: { async create(path) { assert.equal(path, manifest.root); return workspace } }, sessionController: controller })
  await adapter.create(manifest.root, 'Task')
  await adapter.state({ sessionId: 'session' })
  await adapter.prompt({ sessionId: 'session', requestId: 'stable', text: 'text' })
  await adapter.wait({ sessionId: 'session', cursor: 10 })
  assert.deepEqual(calls.find(call => call[0] === 'create')[1], { workspaceId: 'workspace' })
  assert.equal(calls.find(call => call[0] === 'prompt')[1].requestId, 'stable')
  assert.equal(calls.find(call => call[0] === 'prompt')[1].mode, 'queue')
  assert.deepEqual(calls.find(call => call[0] === 'wait')[1], { sessionId: 'session', afterSeq: 10, timeoutMs: 1000, maxMessages: 50 })
})

test('top-level recovery without a matching live checkpoint requires review', async t => {
  const f = await fixture(t)
  const requests = []
  const connection = { authenticated: true, async request(type, data) { requests.push({ type, data }); return type === 'job.claim' ? { job: job(), recovery: true } : {} } }
  await new DispatchWorker({ ...f.settings, connection }).tick()
  assert.equal(f.calls.prompts.length, 0)
  assert.equal(requests.find(call => call.type === 'job.update').data.status, 'needs_review')
})

test('known awaiting-input recovery is left waiting and never re-prompts', async t => {
  const f = await fixture(t)
  await f.worker.tick()
  f.finish('awaiting_input', 'Need decision')
  await f.worker.tick()
  const connection = { authenticated: true, async request(type) { assert.equal(type, 'job.claim'); return { job: job(), recovery: true } } }
  await new DispatchWorker({ ...f.settings, connection }).tick()
  assert.equal(f.calls.prompts.length, 1)
})

test('a final report observed before agent idle is retained across output cursor advancement', async t => {
  const f = await fixture(t)
  await f.worker.tick()
  const record = f.store.data.jobs['job-1']
  let running = true
  f.settings.adapter.wait = async () => {
    const response = { reason: running ? 'timeout' : 'idle', state: { cursor: running ? 11 : 12, running, pendingInput: [] }, output: { records: running ? [{ type: 'event', event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: `BATON_RESULT ${JSON.stringify({ token: record.prompt.token, round: 1, status: 'delivered', summary: 'Validated', sources: [] })}` }] } } } }] : [] } }
    running = false
    return response
  }
  await f.worker.tick()
  assert.equal(f.store.data.jobs['job-1'].cursor, 11)
  await f.worker.tick()
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
})

test('missing linked sources cannot be reported as delivered', async t => {
  const f = await fixture(t)
  const worker = new DispatchWorker({ ...f.settings, materials: async () => ({ text: 'Linked PRD', linkedSources: ['https://docs.example.test/missing'], linkedTools: ['docs_reader'] }) })
  await worker.tick()
  f.finish('delivered', 'Claimed success without reading PRD')
  await worker.tick()
  assert.equal(f.store.data.jobs['job-1'].status, 'awaiting_input')
  assert.match(f.calls.requests.find(call => call.data.status === 'awaiting_input').data.text, /https:\/\/docs.example.test\/missing/)
})

test('lost update response resends the same event without executing twice', async t => {
  const f = await fixture(t)
  const original = f.settings.connection.request.bind(f.settings.connection)
  const events = []
  let fail = true
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' && data.status === 'delivered') {
      events.push(structuredClone(data))
      if (fail) { fail = false; throw Error('lost update response') }
    }
    return original(type, data)
  }
  await f.worker.tick()
  f.finish()
  await f.worker.tick()
  await f.worker.tick()
  assert.equal(f.calls.prompts.length, 1)
  assert.equal(events.length, 2)
  assert.deepEqual(events[0], events[1])
})

test('per-device lock refuses concurrent workers and can be released', async t => {
  const base = await mkdtemp(join(tmpdir(), 'baton-lock-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const release = await acquireDispatchLock(base)
  await assert.rejects(acquireDispatchLock(base), /active/)
  await release()
  await (await acquireDispatchLock(base))()
})

test('a lost delivery response followed by a new server round reconciles stale update without replay', async t => {
  const f = await fixture(t)
  const request = f.settings.connection.request.bind(f.settings.connection)
  let lost = false
  f.settings.connection.request = async (type, data) => {
    assert.equal(data.workerToken, 'x'.repeat(40))
    if (type === 'job.update' && data.status === 'delivered') {
      if (!lost) { lost = true; throw Object.assign(Error('lost response'), { code: 'timeout' }) }
      throw Object.assign(Error('new round already queued'), { code: 'stale_round' })
    }
    if (type === 'job.list') return { jobs: [{ ...job(), round: 2, status: 'queued' }] }
    return request(type, data)
  }
  await f.worker.tick()
  f.finish()
  await f.worker.tick()
  f.setInputs([{ id: 'input-2', round: 2, text: 'Followup after uncertain receipt' }])
  await f.worker.tick()
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.store.data.jobs['job-1'].round, 2)
  assert.equal(f.calls.creates.length, 1)
})

test('all dispatch calls carry the independent token without persisting or prompting it', async t => {
  const f = await fixture(t)
  const token = f.settings.configuration.workerToken
  await f.worker.tick()
  f.finish('delivered', `Validated. ${token}`)
  await f.worker.tick()
  f.setInputs([{ id: 'input-2', round: 2, text: 'Followup' }])
  await f.worker.tick()
  assert.deepEqual(new Set(f.calls.requests.map(call => call.type)), new Set(['job.claim', 'job.update', 'job.inputs', 'job.inputAck']))
  for (const call of f.calls.requests) {
    assert.equal(call.data.workerToken, token)
    if (call.type === 'job.update') assert.equal(call.data.text.includes(token), false)
  }
  assert.equal(JSON.stringify(f.calls.prompts).includes(token), false)
  assert.equal((await readFile(f.store.path, 'utf8')).includes(token), false)
  assert.equal(JSON.stringify(f.store.data).includes(token), false)
})

test('worker rejects missing or invalid dispatch token even when constructed directly', async t => {
  const f = await fixture(t)
  for (const workerToken of [undefined, null, 123, 'x'.repeat(31)]) {
    assert.throws(() => new DispatchWorker({ ...f.settings, configuration: { ...f.settings.configuration, workerToken } }), /workerToken/)
  }
  assert.deepEqual(f.calls.requests, [])
})

test('server rejection of an incorrect dispatch token cannot create or prompt a session', async t => {
  const f = await fixture(t)
  let rejected = 0
  const worker = new DispatchWorker({ ...f.settings, connection: { authenticated: true, async request(type, data) {
    assert.equal(type, 'job.claim')
    assert.equal(data.workerToken, 'x'.repeat(40))
    rejected++
    throw Object.assign(Error('invalid dispatch credential'), { code: 'forbidden' })
  } } })
  await worker.tick()
  assert.equal(rejected, 1)
  assert.deepEqual(f.calls.creates, [])
  assert.deepEqual(f.calls.prompts, [])
  assert.deepEqual(f.store.data.jobs, {})
})
