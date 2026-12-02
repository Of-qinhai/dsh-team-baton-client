import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { acquireDispatchLock, DispatchWorker, JobStore, createDshAdapter, readLocalJobs } from '../jobs.js'

const job = () => ({ id: 'job-1', project: 'example', text: 'Synthetic task', workItemUrl: 'https://project.feishu.cn/sample/story/detail/123', round: 1 })
const manifest = { root: '/private/managed/job-1', repositories: [{ key: 'app', path: '/private/managed/job-1/app', source: '/private/source', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', sha: 'a'.repeat(40), branch: 'baton/job-1/app', writable: true }] }
const settle = async worker => { await worker.tick(); await worker.drain() }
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
  await f.worker.drain()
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
  await settle(f.worker)
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  assert.equal(f.calls.requests.some(call => call.data.status === 'delivered'), false)
})

test('explicit report delivers bounded sanitized text and followup reuses session and baselines once', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  f.finish('delivered', 'Changed /private/managed/job-1/app; session-private ' + 'x'.repeat(9000))
  await settle(f.worker)
  const delivery = f.calls.requests.find(call => call.data.status === 'delivered')
  assert.ok(Buffer.byteLength(delivery.data.text) <= 4096)
  assert.equal(delivery.data.text.includes('/private'), false)
  assert.equal(delivery.data.text.includes('session-private'), false)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Revise it' }])
  await Promise.all([f.worker.tick(), f.worker.tick()])
  await f.worker.drain()
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.calls.prompts[1].sessionId, 'session-private')
  assert.equal(f.calls.creates.length, 1)
  assert.equal(f.store.data.jobs['job-1'].manifest.repositories[0].sha, manifest.repositories[0].sha)
  assert.equal(f.calls.requests.filter(call => call.type === 'job.inputAck').length, 1)
  assert.equal(f.store.data.jobs['job-1'].round, 2)
})

test('unknown prompt acceptance and restart block retries and never acknowledge input', async t => {
  const f = await fixture(t, { promptFailure: true })
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 1)
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  const worker = new DispatchWorker({ ...f.settings, store: restarted })
  await settle(worker)
  assert.equal(f.calls.prompts.length, 1)
  assert.equal(f.calls.requests.some(call => call.type === 'job.inputAck'), false)
})

test('an interrupted session creation retains uncertainty and never creates or prompts twice', async t => {
  const f = await fixture(t)
  f.settings.adapter.create = async () => { f.calls.creates.push(manifest.root); throw Error('rename interrupted after creation') }
  await settle(f.worker)
  await settle(f.worker)
  const record = (await readLocalJobs(f.store.path))[0]
  assert.equal(record.status, 'needs_review')
  assert.equal(record.failure.stage, 'create_session')
  assert.equal(record.sessionId, undefined)
  assert.equal(f.calls.creates.length, 1)
  assert.equal(f.calls.prompts.length, 0)
})

test('restart while executing requires review without rerunning prompt', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  assert.equal(restarted.data.jobs['job-1'].status, 'needs_review')
  await settle(new DispatchWorker({ ...f.settings, store: restarted }))
  assert.equal(f.calls.prompts.length, 1)
})

test('restart immediately after durable claim requires review without executing the task', async t => {
  const f = await fixture(t)
  await f.store.put({ ...job(), status: 'claimed', phase: 'claimed' })
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  assert.equal(restarted.data.jobs['job-1'].status, 'needs_review')
  const connection = { authenticated: true, async request(type) { return type === 'job.claim' ? { job: null } : {} } }
  await settle(new DispatchWorker({ ...f.settings, connection, store: restarted }))
  assert.equal(restarted.data.jobs['job-1'].status, 'needs_review')
  assert.deepEqual(f.calls.creates, [])
  assert.deepEqual(f.calls.prompts, [])
})

test('lost input acknowledgement retries acknowledgement without duplicating followup', async t => {
  const f = await fixture(t, { ackFailure: true })
  await settle(f.worker)
  f.finish('awaiting_input', 'Need acceptance criteria')
  await settle(f.worker)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Criteria supplied' }])
  await settle(f.worker)
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.calls.requests.filter(call => call.type === 'job.inputAck').length, 2)
})

test('missing materials return awaiting input without creating a session', async t => {
  const f = await fixture(t)
  const worker = new DispatchWorker({ ...f.settings, materials: async () => { throw Object.assign(Error('auth unavailable'), { code: 'materials-unavailable' }) } })
  await settle(worker)
  assert.equal(f.calls.prompts.length, 0)
  assert.equal(f.store.data.jobs['job-1'].status, 'awaiting_input')
})

test('local job list is read only and exposes only bounded execution metadata', async t => {
  const f = await fixture(t)
  assert.deepEqual(await readLocalJobs(f.store.path), [])
  await settle(f.worker)
  const before = await readFile(f.store.path, 'utf8')
  const listed = await readLocalJobs(f.store.path)
  assert.equal(listed[0].id, 'job-1')
  assert.equal(listed[0].status, 'running')
  assert.equal(listed[0].sessionId, 'session-private')
  for (const field of ['text', 'materials', 'manifest', 'prompt', 'pendingUpdate', 'workItemUrl', 'worker']) assert.equal(Object.hasOwn(listed[0], field), false)
  assert.equal(JSON.stringify(listed).includes('/private'), false)
  assert.equal(JSON.stringify(listed).includes(f.store.data.jobs['job-1'].prompt.token), false)
  assert.equal(await readFile(f.store.path, 'utf8'), before)
  const legacy = { ...job(), phase: 'needs_review', status: 'needs_review' }
  await f.store.put(legacy)
  assert.equal((await readLocalJobs(f.store.path))[0].failure, undefined)
})

test('bounded local history retains an old paused job and filters unknown diagnostic text', async t => {
  const f = await fixture(t)
  const jobs = Object.fromEntries(Array.from({ length: 102 }, (_, index) => {
    const record = { ...job(), id: `job-${index}`, status: index === 0 ? 'needs_review' : 'delivered', phase: 'delivered',
      failure: { stage: 'fetch', repositoryKey: '/private-error', code: 'token=private-error', message: 'private-error' } }
    return [record.id, record]
  }))
  await writeFile(f.store.path, JSON.stringify({ version: 1, jobs }), { mode: 0o600 })
  const result = await readLocalJobs(f.store.path)
  assert.equal(result.length, 100)
  assert.equal(result[0].id, 'job-0')
  assert.equal(result[1].id, 'job-101')
  assert.equal(result[0].failure.code, 'operation_failed')
  assert.equal(JSON.stringify(result).includes('private-error'), false)
})

test('preparation failures retain safe stage and code without blocking future claims', async t => {
  const f = await fixture(t)
  const worker = new DispatchWorker({ ...f.settings, prepare: async ({ onProgress }) => {
    await onProgress({ stage: 'fetch', repositoryKey: 'app' })
    throw Object.assign(Error('/private/source https://token@example.test token=private-error'), { code: 'command_timeout' })
  } })
  await settle(worker)
  await settle(worker)
  const saved = f.store.data.jobs['job-1']
  assert.equal(saved.status, 'needs_review')
  assert.deepEqual(saved.failure, { stage: 'fetch', repositoryKey: 'app', code: 'command_timeout' })
  assert.deepEqual(f.calls.creates, [])
  assert.deepEqual(f.calls.prompts, [])
  assert.ok(f.calls.requests.filter(call => call.type === 'job.claim').length >= 2)
  const outward = f.calls.requests.find(call => call.type === 'job.update').data.text
  assert.match(outward, /拉取远端.*超时/)
  assert.equal(outward.includes('private'), false)
  assert.equal(JSON.stringify(saved).includes('private-error'), false)
  const listed = (await readLocalJobs(f.store.path))[0]
  assert.match(listed.failure.message, /超时/)
})

test('reviewing a new round cannot inherit a previous materials failure', async t => {
  const f = await fixture(t)
  const previousFailure = { stage: 'read_materials', code: 'materials_unavailable' }
  await f.store.put({ ...job(), status: 'awaiting_input', phase: 'awaiting_input', failure: previousFailure, progress: { stage: 'read_materials' } })
  const original = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => type === 'job.claim' ? { job: { ...job(), round: 2 } } : original(type, data)
  await settle(f.worker)
  const saved = f.store.data.jobs['job-1']
  assert.equal(saved.round, 2)
  assert.equal(saved.status, 'needs_review')
  assert.equal(saved.failure.stage, 'validate_claim')
  assert.equal(saved.failure.code, 'state_mismatch')
  assert.equal(f.calls.requests.find(call => call.type === 'job.update').data.text.includes('资料无法读取'), false)
  assert.deepEqual(f.calls.creates, [])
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
  await adapter.wait({ sessionId: 'session', cursor: 10, maxMessages: 200 })
  assert.deepEqual(calls.find(call => call[0] === 'create')[1], { workspaceId: 'workspace' })
  assert.equal(calls.find(call => call[0] === 'prompt')[1].requestId, 'stable')
  assert.equal(calls.find(call => call[0] === 'prompt')[1].mode, 'queue')
  assert.deepEqual(calls.find(call => call[0] === 'wait')[1], { sessionId: 'session', afterSeq: 10, timeoutMs: 1000, maxMessages: 50 })
  assert.deepEqual(calls.filter(call => call[0] === 'wait')[1][1], { sessionId: 'session', afterSeq: 10, timeoutMs: 1000, maxMessages: 200 })
})

test('top-level recovery without a matching live checkpoint requires review', async t => {
  const f = await fixture(t)
  const requests = []
  const connection = { authenticated: true, async request(type, data) { requests.push({ type, data }); return type === 'job.claim' ? { job: job(), recovery: true } : {} } }
  await settle(new DispatchWorker({ ...f.settings, connection }))
  assert.equal(f.calls.prompts.length, 0)
  assert.equal(requests.find(call => call.type === 'job.update').data.status, 'needs_review')
})

test('known awaiting-input recovery is left waiting and never re-prompts', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  f.finish('awaiting_input', 'Need decision')
  await settle(f.worker)
  const connection = { authenticated: true, async request(type) { assert.equal(type, 'job.claim'); return { job: job(), recovery: true } } }
  await settle(new DispatchWorker({ ...f.settings, connection }))
  assert.equal(f.calls.prompts.length, 1)
})

test('a final report observed before agent idle is retained across output cursor advancement', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  let running = true
  f.settings.adapter.wait = async () => {
    const response = { reason: running ? 'timeout' : 'idle', state: { cursor: running ? 11 : 12, running, pendingInput: [] }, output: { records: running ? [{ type: 'event', event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: `BATON_RESULT ${JSON.stringify({ token: record.prompt.token, round: 1, status: 'delivered', summary: 'Validated', sources: [] })}` }] } } } }] : [] } }
    running = false
    return response
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].cursor, 11)
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
})

test('missing linked sources cannot be reported as delivered', async t => {
  const f = await fixture(t)
  const worker = new DispatchWorker({ ...f.settings, materials: async () => ({ text: 'Linked PRD', linkedSources: ['https://docs.example.test/missing'], linkedTools: ['docs_reader'] }) })
  await settle(worker)
  f.finish('delivered', 'Claimed success without reading PRD')
  await settle(worker)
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
  await settle(f.worker)
  f.finish()
  await settle(f.worker)
  await settle(f.worker)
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
    if (type === 'job.list') {
      assert.equal(data.jobId, 'job-1')
      return { jobs: [{ ...job(), round: 2, status: 'queued' }] }
    }
    return request(type, data)
  }
  await settle(f.worker)
  f.finish()
  await settle(f.worker)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Followup after uncertain receipt' }])
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.store.data.jobs['job-1'].round, 2)
  assert.equal(f.calls.creates.length, 1)
})

for (const lostClaim of [false, true]) {
  test(`keyed reconciliation resumes an old continuation beyond twenty terminal histories (lost claim: ${lostClaim})`, async t => {
    const f = await fixture(t)
    const request = f.settings.connection.request.bind(f.settings.connection)
    const history = Array.from({ length: 31 }, (_, index) => ({ ...job(), id: `newer-${index}`, status: 'delivered', phase: 'delivered' }))
    const lookups = []
    let continuing = false
    let deliveryLost = false
    let lookupLost = false
    let claimLost = false
    f.settings.connection.request = async (type, data) => {
      if (type === 'job.update' && data.round === 1 && data.status === 'delivered') {
        if (!deliveryLost) { deliveryLost = true; throw Object.assign(Error('delivery acknowledgement lost'), { code: 'timeout' }) }
        throw Object.assign(Error('continuation is already active'), { code: 'stale_round' })
      }
      if (type === 'job.list') {
        lookups.push(structuredClone(data))
        if (lostClaim && !lookupLost) { lookupLost = true; throw Object.assign(Error('lookup unavailable'), { code: 'timeout' }) }
        return { jobs: data.jobId === 'job-1' ? [{ ...job(), round: 2, status: claimLost ? 'claimed' : 'queued' }] : history.slice(0, 20) }
      }
      if (type === 'job.claim' && continuing) {
        if (lostClaim && !claimLost) { claimLost = true; throw Object.assign(Error('claim accepted but acknowledgement lost'), { code: 'timeout' }) }
        return { job: { ...job(), round: 2 }, recovery: claimLost }
      }
      return request(type, data)
    }
    await settle(f.worker)
    f.finish()
    await settle(f.worker)
    assert.ok(f.store.data.jobs['job-1'].pendingUpdate)
    await writeFile(f.store.path, JSON.stringify({ version: 1, jobs: { ...f.store.data.jobs, ...Object.fromEntries(history.map(record => [record.id, record])) } }), { mode: 0o600 })
    await f.store.load()
    f.setInputs([{ id: 'input-2', round: 2, text: 'Continue the older job' }])
    continuing = true
    if (lostClaim) {
      await settle(f.worker)
      assert.equal(claimLost, true)
      assert.equal(f.store.data.jobs['job-1'].round, 1)
      assert.equal(f.calls.prompts.length, 1)
    }
    await settle(f.worker)
    assert.ok(lookups.length)
    assert.ok(lookups.every(data => data.jobId === 'job-1' && data.workerToken === f.settings.configuration.workerToken))
    assert.equal(f.store.data.jobs['job-1'].round, 2)
    assert.equal(f.store.data.jobs['job-1'].status, 'running')
    assert.equal(f.store.data.jobs['job-1'].pendingUpdate, undefined)
    assert.equal(f.store.data.jobs['job-1'].reconciledRound, undefined)
    assert.equal(f.calls.prompts.length, 2)
    assert.equal(f.calls.creates.length, 1)
    assert.equal(f.calls.prompts[0].sessionId, f.calls.prompts[1].sessionId)
    assert.equal(f.calls.requests.filter(call => call.type === 'job.inputAck').length, 1)
    f.worker.stop()
    const restarted = new JobStore(f.store.path)
    await restarted.load()
    await settle(new DispatchWorker({ ...f.settings, store: restarted }))
    assert.equal(restarted.data.jobs['job-1'].status, 'needs_review')
    assert.equal(f.calls.prompts.length, 2)
  })
}

test('a terminal checkpoint without reconciled continuation evidence cannot authorize recovery execution', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  f.finish()
  await settle(f.worker)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Unconfirmed recovered round' }])
  const previous = structuredClone(f.store.data.jobs['job-1'])
  const updates = []
  const request = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.claim') return data.knownJobs.includes('job-1') ? { job: null } : { job: { ...job(), round: 2 }, recovery: true }
    if (type === 'job.update') {
      updates.push(structuredClone(data))
      if (data.round !== 2) throw Object.assign(Error('wrong server round'), { code: 'stale_round' })
    }
    return request(type, data)
  }
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 1)
  const record = f.store.data.jobs['job-1']
  assert.equal(record.status, 'needs_review')
  assert.equal(record.round, 2)
  assert.equal(record.pendingUpdate, undefined)
  assert.deepEqual(record.manifest, previous.manifest)
  assert.equal(record.sessionId, previous.sessionId)
  for (const field of ['prompt', 'report', 'reconciledRound', 'input', 'ackPending', 'cancelIntent']) assert.equal(record[field], undefined)
  assert.deepEqual(record.failure, { stage: 'validate_claim', code: 'state_mismatch' })
  assert.equal(updates.length, 1)
  assert.equal(updates[0].round, 2)
  assert.equal(updates[0].status, 'needs_review')
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 1)
  assert.equal(record.pendingUpdate, undefined)
})

for (const [name, mismatch, legacy] of [
  ['configured project', { project: 'other', round: 2 }, false],
  ['unconfigured project', { project: 'unknown-config', round: 2 }, false],
  ['work item URL', { workItemUrl: 'https://project.feishu.cn/another/story/detail/456', round: 2 }, false],
  ['legacy same-round URL', { workItemUrl: 'https://project.feishu.cn/another/story/detail/456', round: 1 }, true],
]) {
  test(`recovered ${name} mismatch clears old results and reports review at the server round`, async t => {
    const f = await fixture(t)
    await settle(f.worker)
    f.finish()
    await settle(f.worker)
    f.settings.configuration.projects.push({ ...f.settings.configuration.projects[0], key: 'other' })
    const previous = structuredClone(f.store.data.jobs['job-1'])
    await f.store.put({ ...previous, reconciledRound: 2, ...(legacy ? { prompt: undefined } : {}) })
    const current = { ...job(), ...mismatch }
    const updates = []
    let recovered = false
    f.settings.connection.request = async (type, data) => {
      if (type === 'job.claim') {
        if (recovered) return { job: null }
        recovered = true
        return { job: current, recovery: true }
      }
      assert.equal(type, 'job.update')
      updates.push(structuredClone(data))
      if (data.round !== current.round) throw Object.assign(Error('wrong server round'), { code: 'stale_round' })
      return { ok: true }
    }
    await settle(f.worker)
    const record = f.store.data.jobs['job-1']
    assert.equal(record.status, 'needs_review')
    assert.equal(record.round, current.round)
    assert.equal(record.pendingUpdate, undefined)
    assert.equal(record.project, previous.project)
    assert.equal(record.workItemUrl, previous.workItemUrl)
    assert.deepEqual(record.manifest, previous.manifest)
    assert.equal(record.sessionId, previous.sessionId)
    assert.equal(record.report, undefined)
    assert.equal(record.prompt, undefined)
    assert.equal(record.reconciledRound, undefined)
    assert.deepEqual(record.failure, { stage: 'validate_claim', code: 'state_mismatch' })
    assert.equal((await readLocalJobs(f.store.path))[0].summary, undefined)
    assert.equal(updates.length, 1)
    assert.equal(updates[0].round, current.round)
    assert.equal(updates[0].status, 'needs_review')
    assert.equal(f.calls.prompts.length, 1)
  })
}

test('reconciled continuation evidence survives restart and is consumed before prompt submission', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const request = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' && data.status === 'delivered') throw Object.assign(Error('terminal acknowledgement lost'), { code: 'timeout' })
    return request(type, data)
  }
  f.finish()
  await settle(f.worker)
  const pending = f.store.data.jobs['job-1']
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' && data.status === 'delivered') throw Object.assign(Error('next round claimed'), { code: 'stale_round' })
    if (type === 'job.list') {
      assert.equal(data.jobId, 'job-1')
      return { jobs: [{ ...job(), round: 2, status: 'claimed' }] }
    }
    if (type === 'job.claim') return { job: { ...job(), round: 2 }, recovery: true }
    return request(type, data)
  }
  await f.worker.flush(pending)
  assert.equal(JSON.parse(await readFile(f.store.path)).jobs['job-1'].reconciledRound, 2)
  f.worker.stop()
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  f.setInputs([{ id: 'input-2', round: 2, text: 'Resume the confirmed unsubmitted continuation' }])
  const prompt = f.settings.adapter.prompt
  f.settings.adapter.prompt = async args => {
    const durable = JSON.parse(await readFile(f.store.path)).jobs['job-1']
    assert.equal(durable.round, 2)
    assert.equal(durable.reconciledRound, undefined)
    assert.equal(durable.phase, 'prompt_intent')
    return prompt(args)
  }
  await settle(new DispatchWorker({ ...f.settings, store: restarted }))
  assert.equal(restarted.data.jobs['job-1'].status, 'running')
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.calls.creates.length, 1)
})

test('stale reconciliation refuses mismatched identity, round, source or executing status', async t => {
  const f = await fixture(t)
  const record = { ...job(), status: 'delivered', phase: 'delivered', pendingUpdate: { jobId: 'job-1', round: 1, eventId: 'delivery-event', status: 'delivered', text: 'Validated' } }
  await f.store.put(record)
  const current = { ...job(), round: 2, status: 'claimed' }
  for (const mismatch of [{ id: 'another-job' }, { round: 1 }, { round: 3 }, { project: 'another-project' }, { workItemUrl: 'https://project.feishu.cn/another/story/detail/456' }, { status: 'running' }]) {
    f.settings.connection.request = async type => {
      if (type === 'job.update') throw Object.assign(Error('stale'), { code: 'stale_round' })
      assert.equal(type, 'job.list')
      return { jobs: [{ ...current, ...mismatch }] }
    }
    await assert.rejects(f.worker.flush(record), error => error.code === 'stale_round')
    assert.deepEqual(f.store.data.jobs['job-1'].pendingUpdate, record.pendingUpdate)
    assert.equal(f.store.data.jobs['job-1'].reconciledRound, undefined)
  }
  assert.deepEqual(f.calls.prompts, [])
})

test('all dispatch calls carry the independent token without persisting or prompting it', async t => {
  const f = await fixture(t)
  const token = f.settings.configuration.workerToken
  await settle(f.worker)
  f.finish('delivered', `Validated. ${token}`)
  await settle(f.worker)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Followup' }])
  await settle(f.worker)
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

async function reviewFixture(t) {
  const f = await fixture(t)
  await f.store.put({ ...job(), status: 'needs_review', phase: 'needs_review', sessionId: 'session-private', manifest })
  const request = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.claim') { await request(type, data); return { job: null } }
    if (type !== 'job.cancel') return request(type, data)
    f.calls.requests.push({ type, data: structuredClone(data) })
    const disk = JSON.parse(await readFile(f.store.path))
    assert.equal(disk.jobs['job-1'].cancelIntent.eventId, data.eventId)
    return { job: { ...job(), status: 'cancelled' } }
  }
  return f
}

test('confirmed removal releases server ownership before hiding the record and retains all local work', async t => {
  const f = await reviewFixture(t)
  await assert.rejects(f.worker.dismiss('job-1', false), error => error.code === 'confirmation_required')
  assert.equal(f.calls.requests.length, 0)
  await f.worker.dismiss('job-1', true)
  const saved = f.store.data.jobs['job-1']
  assert.equal(saved.status, 'cancelled')
  assert.equal(saved.dismissed, true)
  assert.deepEqual(saved.manifest, manifest)
  assert.equal(saved.sessionId, 'session-private')
  assert.deepEqual(await readLocalJobs(f.store.path), [])
  const sent = f.calls.requests[0]
  assert.equal(sent.type, 'job.cancel')
  assert.equal(sent.data.workerToken, 'x'.repeat(40))
  assert.equal(JSON.stringify({ ...sent.data, workerToken: undefined }).includes('/private'), false)
  assert.deepEqual(f.calls.creates, [])
  assert.deepEqual(f.calls.prompts, [])
  await settle(f.worker)
  assert.equal(f.calls.requests.some(call => call.type === 'job.claim'), true)
})

test('lost cancellation response remains visible and retries the same intent after restart without execution', async t => {
  const f = await reviewFixture(t)
  const request = f.settings.connection.request.bind(f.settings.connection)
  let fail = true
  f.settings.connection.request = async (type, data) => {
    const result = await request(type, data)
    if (type === 'job.cancel' && fail) { fail = false; throw Error('lost cancellation acknowledgement') }
    return result
  }
  await assert.rejects(f.worker.dismiss('job-1', true))
  assert.equal((await readLocalJobs(f.store.path))[0].removalPending, true)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  const older = { ...job(), id: 'job-older', status: 'needs_review', phase: 'needs_review' }
  await writeFile(f.store.path, JSON.stringify({ version: 1, jobs: { [older.id]: older, ...f.store.data.jobs } }), { mode: 0o600 })
  const restarted = new JobStore(f.store.path)
  await restarted.load()
  const worker = new DispatchWorker({ ...f.settings, store: restarted })
  await settle(worker)
  const cancellations = f.calls.requests.filter(call => call.type === 'job.cancel')
  assert.equal(cancellations.length, 2)
  assert.deepEqual(cancellations[0].data, cancellations[1].data)
  assert.equal(restarted.data.jobs['job-1'].status, 'cancelled')
  assert.equal(restarted.data.jobs['job-older'].status, 'needs_review')
  assert.deepEqual(f.calls.creates, [])
  assert.deepEqual(f.calls.prompts, [])
})

test('removal refuses active, queued, waiting-approval or unreadable sessions and concurrent worker work', async t => {
  const f = await reviewFixture(t)
  for (const state of [{ running: true }, { queue: [{}] }, { pendingInput: [{}] }]) {
    f.settings.adapter.state = async () => state
    await assert.rejects(f.worker.dismiss('job-1', true), error => error.code === 'session_busy')
    await f.worker.busy
  }
  f.settings.adapter.state = async () => { throw Error('/private backend error') }
  await assert.rejects(f.worker.dismiss('job-1', true), error => error.code === 'session_unavailable' && !error.message.includes('/private'))
  await f.worker.busy
  f.worker.busy = Promise.resolve()
  await assert.rejects(f.worker.dismiss('job-1', true), error => error.code === 'dispatch_busy')
  assert.equal(f.calls.requests.length, 0)
  assert.equal(f.store.data.jobs['job-1'].cancelIntent, undefined)
})

test('a deleted recorded session or confirmed missing session id does not permanently block removal', async t => {
  const f = await reviewFixture(t)
  f.settings.adapter.exists = async () => false
  f.settings.adapter.state = async () => { throw Error('must not query deleted session') }
  await f.worker.dismiss('job-1', true)
  assert.equal(f.store.data.jobs['job-1'].status, 'cancelled')
  await f.worker.busy
  await f.store.put({ ...job(), status: 'needs_review', phase: 'needs_review' })
  await f.worker.dismiss('job-1', true)
  assert.equal(f.store.data.jobs['job-1'].status, 'cancelled')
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
  await settle(worker)
  assert.equal(rejected, 1)
  assert.deepEqual(f.calls.creates, [])
  assert.deepEqual(f.calls.prompts, [])
  assert.deepEqual(f.store.data.jobs, {})
})

async function parallelFixture(t, maxConcurrentJobs = 2) {
  const f = await fixture(t)
  f.settings.configuration.maxConcurrentJobs = maxConcurrentJobs
  const queued = [1, 2, 3, 4, 5].map(index => ({ ...job(), id: `job-${index}` }))
  const states = new Map()
  const request = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => {
    if (type !== 'job.claim') return request(type, data)
    f.calls.requests.push({ type, data: structuredClone(data) })
    return { job: queued.shift() ?? null }
  }
  f.settings.adapter.create = async (_root, title) => {
    const id = title.match(/\[Baton (.*?)\]/)[1]
    const sessionId = `session-${id}`
    f.calls.creates.push(sessionId)
    states.set(sessionId, { running: false, cursor: 10, pendingInput: [], queue: [] })
    return { sessionId }
  }
  f.settings.adapter.state = async ({ sessionId }) => states.get(sessionId)
  f.settings.adapter.prompt = async args => {
    f.calls.prompts.push(args)
    states.get(args.sessionId).running = true
    return { accepted: true }
  }
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    const state = states.get(args.sessionId)
    return { reason: state.running ? 'timeout' : 'idle', state: { ...state, cursor: ++state.cursor }, output: { records: [] } }
  }
  return { ...f, worker: new DispatchWorker(f.settings), states, queued }
}

const resultArgs = (record, overrides = {}) => ({ jobId: record.id, round: record.round, token: record.prompt.token, status: 'delivered', summary: 'Validated changes', sources: [], ...overrides })
const assistant = text => ({ type: 'event', event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } } })

test('parallel dispatch fills capacity and observes every session with synchronized ticks', async t => {
  const f = await parallelFixture(t)
  const first = f.worker.tick()
  assert.equal(first, f.worker.tick())
  await first
  await f.worker.drain()
  assert.deepEqual(f.calls.prompts.map(value => value.sessionId), ['session-job-1', 'session-job-2'])
  const claims = f.calls.requests.filter(value => value.type === 'job.claim')
  assert.deepEqual(claims.map(value => value.data.knownJobs), [[], ['job-1']])
  assert.ok(claims.every(value => value.data.maxConcurrentJobs === 2 && value.data.projects[0] === 'example'))
  await settle(f.worker)
  assert.deepEqual(f.calls.waits.map(value => value.sessionId).sort(), ['session-job-1', 'session-job-2'])
  assert.equal(f.calls.prompts.length, 2)
  f.states.get('session-job-1').running = false
  await f.worker.submitResult(resultArgs(f.store.data.jobs['job-1']), { sessionId: 'session-job-1' })
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
  assert.equal(f.store.data.jobs['job-2'].status, 'running')
  assert.equal(f.store.data.jobs['job-3'].status, 'running')
  assert.deepEqual(f.calls.requests.filter(value => value.type === 'job.claim').at(-1).data.knownJobs, ['job-2'])
})

test('default capacity is one and invalid capacities are rejected', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  assert.equal(f.calls.requests[0].data.maxConcurrentJobs, 1)
  assert.deepEqual(f.calls.requests[0].data.knownJobs, [])
  for (const maxConcurrentJobs of [0, 5, 1.5, '2', null]) {
    assert.throws(() => new DispatchWorker({ ...f.settings, configuration: { ...f.settings.configuration, maxConcurrentJobs } }), /maxConcurrentJobs/)
  }
})

test('claim omits terminal history beyond the server bound but includes active and pending records', async t => {
  const f = await fixture(t)
  const records = Array.from({ length: 240 }, (_, index) => {
    const status = ['delivered', 'failed', 'cancelled'][index % 3]
    return { ...job(), id: `history-${index}`, status, phase: status }
  })
  records.push(
    { ...job(), id: 'claimed-job', status: 'claimed', phase: 'claimed' },
    { ...job(), id: 'running-job', status: 'running', phase: 'running' },
    { ...job(), id: 'awaiting-job', status: 'awaiting_input', phase: 'awaiting_input' },
    { ...job(), id: 'review-job', status: 'needs_review', phase: 'needs_review' },
    { ...job(), id: 'pending-result', status: 'delivered', phase: 'delivered', pendingUpdate: { jobId: 'pending-result', round: 1, eventId: 'pending-event', status: 'delivered', text: 'Validated' } },
    { ...job(), id: 'pending-cancel', status: 'failed', phase: 'failed', cancelIntent: { eventId: 'cancel-event' } },
  )
  await writeFile(f.store.path, JSON.stringify({ version: 1, jobs: Object.fromEntries(records.map(record => [record.id, record])) }), { mode: 0o600 })
  await f.store.load()
  const request = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' || type === 'job.cancel') throw Error('pending server acknowledgement')
    return request(type, data)
  }
  await settle(f.worker)
  const claim = f.calls.requests.find(value => value.type === 'job.claim')
  assert.deepEqual(claim.data.knownJobs.sort(), ['awaiting-job', 'claimed-job', 'pending-cancel', 'pending-result', 'review-job', 'running-job'])
  assert.equal(f.calls.prompts.length, 0)
  assert.equal(Object.keys(f.store.data.jobs).length, 247)
})

test('knownJobs caps pending terminal history at two hundred with active records first and no duplicates', async t => {
  const f = await fixture(t)
  const records = Array.from({ length: 240 }, (_, index) => ({ ...job(), id: `pending-${index}`, status: 'delivered', phase: 'delivered',
    ...(index % 2 ? { cancelIntent: { eventId: `cancel-${index}` } } : { pendingUpdate: { jobId: `pending-${index}`, round: 1, eventId: `delivery-${index}`, status: 'delivered', text: 'Validated' } }),
  }))
  records.push(
    { ...job(), id: 'active-waiting', status: 'awaiting_input', phase: 'awaiting_input', pendingUpdate: { jobId: 'active-waiting', round: 1, eventId: 'waiting-event', status: 'awaiting_input', text: 'Need decision' } },
    { ...job(), id: 'active-review', status: 'needs_review', phase: 'needs_review' },
  )
  await writeFile(f.store.path, JSON.stringify({ version: 1, jobs: Object.fromEntries(records.map(record => [record.id, record])) }), { mode: 0o600 })
  await f.store.load()
  const claims = []
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.claim') { claims.push(structuredClone(data)); return { job: null } }
    throw Error('delivery still pending')
  }
  await settle(f.worker)
  assert.equal(claims.length, 1)
  assert.equal(claims[0].knownJobs.length, 200)
  assert.deepEqual(claims[0].knownJobs.slice(0, 2), ['active-waiting', 'active-review'])
  assert.equal(new Set(claims[0].knownJobs).size, 200)
  assert.ok(claims[0].knownJobs.includes('pending-0'))
  assert.ok(!claims[0].knownJobs.includes('pending-239'))
  assert.equal(Object.keys(f.store.data.jobs).length, 242)
})

test('review sessions reserve capacity while active or unavailable and release it only when idle', async t => {
  const f = await parallelFixture(t, 1)
  const reviewed = { ...job(), id: 'reviewed', status: 'needs_review', phase: 'needs_review', sessionId: 'session-reviewed' }
  await f.store.put(reviewed)
  const state = f.settings.adapter.state
  for (const value of [{ running: true }, { running: false, queue: [{}] }, { running: false, pendingInput: [{}] }, undefined]) {
    f.settings.adapter.state = async () => value
    await settle(f.worker)
    assert.equal(f.calls.prompts.length, 0)
  }
  f.settings.adapter.state = async () => { throw Error('session unavailable') }
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 0)
  f.settings.adapter.state = async args => args.sessionId === reviewed.sessionId ? { running: false, queue: [], pendingInput: [] } : state(args)
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 1)
  assert.ok(f.calls.requests.find(value => value.type === 'job.claim').data.knownJobs.includes('reviewed'))
})

test('a failed observation and failed status retry cannot starve another session or spare capacity', async t => {
  const f = await parallelFixture(t, 3)
  await settle(f.worker)
  const wait = f.settings.adapter.wait
  f.settings.adapter.wait = async args => {
    if (args.sessionId === 'session-job-1') throw Error('unavailable')
    return wait(args)
  }
  const request = f.settings.connection.request
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' && data.jobId === 'job-1') throw Error('offline update')
    return request(type, data)
  }
  f.states.get('session-job-3').running = false
  await f.worker.submitResult(resultArgs(f.store.data.jobs['job-3']), { sessionId: 'session-job-3' })
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-3'].status, 'delivered')
  assert.equal(f.store.data.jobs['job-4'].status, 'running')
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  assert.ok(f.store.data.jobs['job-1'].pendingUpdate)
  await settle(f.worker)
  assert.ok(f.calls.waits.filter(value => value.sessionId === 'session-job-2').length >= 2)
})

test('unknown recovery is reviewed without executing and does not starve unrelated queued work', async t => {
  const f = await parallelFixture(t)
  const request = f.settings.connection.request
  let recovery = true
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.claim' && recovery) {
      recovery = false
      return { job: { ...job(), id: 'unknown' }, recovery: true }
    }
    return request(type, data)
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs.unknown.status, 'needs_review')
  assert.equal(f.calls.prompts.length, 2)
  assert.ok(f.calls.prompts.every(value => !value.text.includes('job unknown,')))
})

test('tool report validates identity and schema before persisting and waits for observed idle', async t => {
  const f = await parallelFixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  assert.match(f.calls.prompts[0].text, /baton_job_result/)
  for (const [args, sessionId] of [
    [resultArgs(record), 'session-job-2'],
    [resultArgs(record), undefined],
    [resultArgs(record, { jobId: 'missing' }), record.sessionId],
    [resultArgs(record, { token: 'wrong' }), record.sessionId],
    [resultArgs(record, { round: 2 }), record.sessionId],
    [resultArgs(record, { status: 'running' }), record.sessionId],
    [resultArgs(record, { summary: ' ' }), record.sessionId],
    [resultArgs(record, { sources: null }), record.sessionId],
    [resultArgs(record, { sources: [null] }), record.sessionId],
    [resultArgs(record, { sources: [{ url: 'https://example.test', status: 'unknown' }] }), record.sessionId],
    [resultArgs(record, { sources: [{ url: 3, status: 'read' }] }), record.sessionId],
  ]) {
    await assert.rejects(f.worker.submitResult(args, { sessionId }))
    assert.equal(f.store.data.jobs[record.id].report, undefined)
  }
  const response = await f.worker.submitResult(resultArgs(record, { summary: `Validated ${record.prompt.token} ${record.sessionId} /private/managed` }), { sessionId: record.sessionId })
  assert.equal(response.accepted, true)
  assert.equal(JSON.stringify(response).includes(record.prompt.token), false)
  assert.equal(JSON.stringify(response).includes(record.text), false)
  const disk = JSON.parse(await readFile(f.store.path))
  assert.equal(disk.jobs[record.id].report.status, 'delivered')
  assert.equal(disk.jobs[record.id].report.summary.includes('/private'), false)
  await settle(f.worker)
  assert.equal(f.store.data.jobs[record.id].status, 'running')
  f.states.get(record.sessionId).running = false
  await settle(f.worker)
  assert.equal(f.store.data.jobs[record.id].status, 'delivered')
  await assert.rejects(f.worker.submitResult(resultArgs(record), { sessionId: record.sessionId }))
})

test('tool reports apply the same linked-source checks as text reports', async t => {
  const f = await parallelFixture(t, 1)
  f.worker.materials = async () => ({ text: 'PRD', linkedSources: ['https://docs.example.test/required'], linkedTools: [] })
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  await f.worker.submitResult(resultArgs(record), { sessionId: record.sessionId })
  assert.equal(f.store.data.jobs[record.id].report.status, 'awaiting_input')
  f.states.get(record.sessionId).running = false
  await settle(f.worker)
  assert.equal(f.store.data.jobs[record.id].status, 'awaiting_input')
})

test('tool report survives concurrent prompt acceptance and observation checkpoint writes', async t => {
  const f = await parallelFixture(t, 1)
  const prompt = f.settings.adapter.prompt
  f.settings.adapter.prompt = async args => {
    await f.worker.submitResult(resultArgs(f.store.data.jobs['job-1']), { sessionId: args.sessionId })
    return prompt(args)
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].report.status, 'delivered')
  f.settings.adapter.wait = async args => {
    await f.worker.submitResult(resultArgs(f.store.data.jobs['job-1']), { sessionId: args.sessionId })
    return { reason: 'idle', state: { running: false, cursor: 11 }, output: { records: [assistant('Final explanation')] } }
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
})

test('parser scans newest-first messages and preserves a valid report across later chatter', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  const envelope = `BATON_RESULT ${JSON.stringify(resultArgs(record))}`
  const pages = [
    { reason: 'timeout', state: { running: true, cursor: 30 }, output: { truncated: false, records: [{ ...assistant('BATON_RESULT invalid'), seq: 30 }, { ...assistant(envelope), seq: 11 }] } },
    { reason: 'idle', state: { running: false, cursor: 32 }, output: { truncated: false, records: [{ ...assistant('Additional explanation'), seq: 32 }, { ...assistant('BATON_RESULT invalid'), seq: 31 }] } },
  ]
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    return pages.shift()
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].cursor, 30)
  assert.equal(f.store.data.jobs['job-1'].status, 'running')
  await settle(f.worker)
  assert.equal(f.calls.waits.at(-1).cursor, 30)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
})

test('truncated newest-first output rereads the same cursor with bounded increasing limits', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  const history = Array.from({ length: 190 }, (_, index) => ({ ...assistant(index === 125 ? `BATON_RESULT ${JSON.stringify(resultArgs(record))}` : 'Later explanation'), seq: 200 - index }))
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    const maxMessages = args.maxMessages ?? 50
    return { reason: 'idle', state: { running: false, cursor: 200 }, output: { truncated: maxMessages < history.length, records: history.slice(0, maxMessages) } }
  }
  await settle(f.worker)
  assert.deepEqual(f.calls.waits.map(args => args.cursor), [10, 10, 10])
  assert.deepEqual(f.calls.waits.map(args => args.maxMessages), [50, 100, 200])
  assert.equal(f.store.data.jobs['job-1'].cursor, 200)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
})

test('an observed valid report settles at idle even when older history is truncated', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    return { reason: 'idle', state: { running: false, cursor: 500 }, output: { truncated: true, records: [{ ...assistant(`BATON_RESULT ${JSON.stringify(resultArgs(record))}`), seq: 500 }, { ...assistant('Older explanation'), seq: 451 }] } }
  }
  await settle(f.worker)
  assert.equal(f.calls.waits.length, 1)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
  assert.equal(f.store.data.jobs['job-1'].cursor, 500)
})

test('a durable tool report survives truncated output without expanding the history window', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  await f.worker.submitResult(resultArgs(record), { sessionId: record.sessionId })
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    return { reason: 'idle', state: { running: false, cursor: 500 }, output: { truncated: true, records: [{ ...assistant('Final explanation'), seq: 500 }] } }
  }
  await settle(f.worker)
  assert.equal(f.calls.waits.length, 1)
  assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
})

test('truncated history beyond the observation bound explicitly requires review without replay', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    return { reason: 'idle', state: { running: false, cursor: 1000 }, output: { truncated: true, records: Array.from({ length: args.maxMessages ?? 50 }, (_, index) => ({ ...assistant('No authenticated report'), seq: 1000 - index })) } }
  }
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  assert.equal(record.status, 'needs_review')
  assert.equal(record.cursor, 10)
  assert.deepEqual(f.calls.waits.map(args => args.maxMessages), [50, 100, 200, 400])
  assert.match(f.calls.requests.find(value => value.data.status === 'needs_review').data.text, /历史.*截断.*结果.*未确认/)
  assert.match((await readLocalJobs(f.store.path))[0].warning, /历史.*截断/)
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 1)
  assert.equal(f.calls.requests.some(value => value.data.status === 'delivered'), false)
})

test('stop during a truncated history reread prevents another wait and result update', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  f.settings.adapter.wait = async args => {
    f.calls.waits.push(args)
    if (f.calls.waits.length === 2) f.worker.stop()
    return { reason: 'idle', state: { running: false, cursor: 1000 }, output: { truncated: true, records: [] } }
  }
  await settle(f.worker)
  assert.equal(f.calls.waits.length, 2)
  assert.equal(f.store.data.jobs['job-1'].cursor, 10)
  assert.equal(f.store.data.jobs['job-1'].status, 'running')
})

test('text reports cannot authenticate against an absent current prompt token', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  await f.store.put({ ...record, prompt: undefined })
  const { token, ...unsigned } = resultArgs(record)
  f.settings.adapter.wait = async () => ({ reason: 'idle', state: { running: false, cursor: 11 }, output: { records: [assistant(`BATON_RESULT ${JSON.stringify(unsigned)}`)] } })
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  assert.equal(f.calls.requests.some(value => value.data.status === 'delivered'), false)
})

test('missing-report review notice clearly distinguishes stopped execution from unconfirmed result', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  await settle(f.worker)
  const notice = f.calls.requests.find(value => value.data.status === 'needs_review').data.text
  assert.match(notice, /执行已停止/)
  assert.match(notice, /结果.*未确认/)
  const listed = (await readLocalJobs(f.store.path))[0]
  assert.match(listed.warning, /执行已停止.*结果.*未确认/)
  assert.equal(listed.reportPending, false)
})

test('local result projection sanitizes summary and exposes pending delivery without private data', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  await f.store.put({ ...record, report: { status: 'delivered', summary: `Done ${record.prompt.token} /private/secret session-private token=secret-value` }, pendingUpdate: { text: 'private raw update' } })
  const listed = (await readLocalJobs(f.store.path))[0]
  assert.equal(listed.reportPending, true)
  assert.match(listed.summary, /^Done/)
  assert.equal(JSON.stringify(listed).includes(record.prompt.token), false)
  assert.equal(listed.summary.includes('/private'), false)
  assert.equal(listed.summary.includes('session-private'), false)
  assert.equal(listed.summary.includes('secret-value'), false)
})

test('local projection reports workspace readiness without exposing workspace paths', async t => {
  const f = await fixture(t)
  await f.store.put({ ...job(), status: 'needs_review', phase: 'needs_review' })
  assert.equal((await readLocalJobs(f.store.path))[0].workspaceReady, false)
  await f.store.put({ ...job(), status: 'needs_review', phase: 'needs_review', manifest: { root: '/private/managed', repositories: [] } })
  assert.equal((await readLocalJobs(f.store.path))[0].workspaceReady, false)
  await f.store.put({ ...job(), status: 'needs_review', phase: 'needs_review', manifest })
  const listed = (await readLocalJobs(f.store.path))[0]
  assert.equal(listed.workspaceReady, true)
  assert.equal(JSON.stringify(listed).includes('/private'), false)
})

test('stop during a claim prevents checkpointing, prompting and any additional claims', async t => {
  const f = await parallelFixture(t)
  const request = f.settings.connection.request
  f.settings.connection.request = async (type, data) => {
    const response = await request(type, data)
    if (type === 'job.claim') f.worker.stop()
    return response
  }
  await settle(f.worker)
  await settle(f.worker)
  assert.deepEqual(f.calls.prompts, [])
  assert.deepEqual(f.store.data.jobs, {})
  assert.equal(f.calls.requests.filter(value => value.type === 'job.claim').length, 1)
  await assert.rejects(f.worker.submitResult({}, { sessionId: 'session' }))
})

test('prompt requires session-bound preview leasing and finite busy handling', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const text = f.calls.prompts[0].text
  assert.match(text, /MUST use baton_job_preview/)
  assert.match(text, /Do not directly bind configured ports/)
  assert.match(text, /busy.*awaiting_input/)
  assert.match(text, /stop.*after validation/)
  assert.ok(text.includes(`"jobId":"job-1","round":1,"token":"${f.store.data.jobs['job-1'].prompt.token}"`))
})

test('settlement callback releases local resources even when server delivery is pending', async t => {
  const f = await fixture(t)
  const settled = []
  const worker = new DispatchWorker({ ...f.settings, onSettled: async record => {
    assert.equal(f.store.data.jobs[record.id].status, record.status)
    settled.push({ id: record.id, status: record.status, sessionId: record.sessionId })
  } })
  const request = f.settings.connection.request.bind(f.settings.connection)
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' && data.status === 'delivered') throw Error('delivery pending')
    return request(type, data)
  }
  await settle(worker)
  assert.deepEqual(settled, [])
  f.finish()
  await settle(worker)
  assert.deepEqual(settled, [{ id: 'job-1', status: 'delivered', sessionId: 'session-private' }])
  assert.ok(f.store.data.jobs['job-1'].pendingUpdate)
})

test('settlement callback failures do not prevent persistence or server reporting', async t => {
  const f = await fixture(t)
  const worker = new DispatchWorker({ ...f.settings, onSettled: async () => { throw Error('preview cleanup unavailable') } })
  await settle(worker)
  await settle(worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  assert.ok(f.calls.requests.find(value => value.data.status === 'needs_review'))
})

test('a followup interrupted before submission cannot reuse the preceding round result', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  f.finish()
  await settle(f.worker)
  f.setInputs([{ id: 'input-2', round: 2, text: 'Second round' }])
  const request = f.settings.connection.request.bind(f.settings.connection)
  let lost = true
  f.settings.connection.request = async (type, data) => {
    if (type === 'job.update' && data.status === 'running' && data.round === 2 && lost) {
      lost = false
      throw Error('response lost before prompt submission')
    }
    return request(type, data)
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].report, undefined)
  assert.equal(f.store.data.jobs['job-1'].prompt, undefined)
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  assert.equal(f.calls.prompts.length, 1)
  assert.equal(f.calls.requests.some(value => value.data.round === 2 && value.data.status === 'delivered'), false)
})

test('unknown pre-prompt session state requires review rather than submitting', async t => {
  const f = await fixture(t)
  f.settings.adapter.state = async () => ({ cursor: 10, queue: [], pendingInput: [] })
  await settle(f.worker)
  assert.deepEqual(f.calls.prompts, [])
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
})

test('result receipt rejects failed durable writes and supports a later safe retry', async t => {
  const f = await fixture(t)
  await settle(f.worker)
  const record = f.store.data.jobs['job-1']
  const path = f.store.path
  f.store.path = join(path, 'invalid-child')
  await assert.rejects(f.worker.submitResult(resultArgs(record), { sessionId: record.sessionId }))
  assert.equal(f.store.data.jobs['job-1'].report, undefined)
  assert.equal(JSON.parse(await readFile(path)).jobs['job-1'].report, undefined)
  f.store.path = path
  await f.worker.submitResult(resultArgs(record), { sessionId: record.sessionId })
  assert.equal(JSON.parse(await readFile(path)).jobs['job-1'].report.status, 'delivered')
})

test('parallel observers start independently and dismissal stays busy until the whole tick completes', async t => {
  const f = await parallelFixture(t)
  await settle(f.worker)
  let release
  const blocked = new Promise(resolve => { release = resolve })
  const started = []
  f.settings.adapter.wait = async args => {
    started.push(args.sessionId)
    if (args.sessionId === 'session-job-1') await blocked
    return { reason: 'timeout', state: { running: true, cursor: 11 }, output: { records: [] } }
  }
  const tick = f.worker.tick()
  while (started.length < 2) await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(started.sort(), ['session-job-1', 'session-job-2'])
  await assert.rejects(f.worker.dismiss('job-1', true), error => error.code === 'dispatch_busy')
  f.worker.stop()
  release()
  await tick
  assert.equal(f.calls.prompts.length, 2)
  assert.equal(f.store.data.jobs['job-1'].cursor, 10)
})

test('all four configured slots can run and a preparation failure does not consume a slot', async t => {
  const f = await parallelFixture(t, 4)
  const prepare = f.worker.prepare
  f.worker.prepare = async args => {
    if (args.jobId === 'job-1') throw Error('cannot prepare')
    return prepare(args)
  }
  await settle(f.worker)
  assert.equal(f.store.data.jobs['job-1'].status, 'needs_review')
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 4)
  const observations = f.calls.waits.length
  await settle(f.worker)
  assert.equal(f.calls.prompts.length, 4)
  assert.equal(f.calls.waits.length - observations, 4)
})

test('a delayed second preparation does not delay reporting the first result or duplicate preparation', async t => {
  const f = await parallelFixture(t)
  let release
  let entered
  let prompted
  const blocked = new Promise(resolve => { release = resolve })
  const preparing = new Promise(resolve => { entered = resolve })
  const firstPrompt = new Promise(resolve => { prompted = resolve })
  const preparations = []
  const prepare = f.worker.prepare
  f.worker.prepare = async args => {
    const durable = JSON.parse(await readFile(f.store.path)).jobs[args.jobId]
    assert.equal(durable.status, 'claimed')
    preparations.push(args.jobId)
    if (args.jobId === 'job-2') { entered(); await blocked }
    return prepare(args)
  }
  const prompt = f.settings.adapter.prompt
  f.settings.adapter.prompt = async args => {
    const result = await prompt(args)
    if (args.sessionId === 'session-job-1') prompted()
    return result
  }
  const tick = f.worker.tick()
  try {
    await Promise.all([preparing, firstPrompt])
    const finished = await Promise.race([tick.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 100))])
    assert.equal(finished, true, 'tick must not await a blocked preparation')
    await f.worker.inFlight.get('job-1')
    const first = f.store.data.jobs['job-1']
    f.states.get(first.sessionId).running = false
    await f.worker.submitResult(resultArgs(first), { sessionId: first.sessionId })
    await f.worker.tick()
    assert.equal(f.store.data.jobs['job-1'].status, 'delivered')
    assert.equal(f.store.data.jobs['job-2'].phase, 'preparing')
    await f.worker.tick()
    assert.equal(preparations.filter(id => id === 'job-2').length, 1)
    assert.equal(f.calls.waits.some(value => value.sessionId === 'session-job-2'), false)
    assert.equal(await f.worker.reservedCount(), 2)
  } finally {
    release()
    await tick
    await f.worker.drain?.()
  }
})

test('preparation reserves capacity and stop plus drain waits without late session creation', async t => {
  const f = await parallelFixture(t, 1)
  let release
  let entered
  const blocked = new Promise(resolve => { release = resolve })
  const preparing = new Promise(resolve => { entered = resolve })
  const prepare = f.worker.prepare
  f.worker.prepare = async args => { entered(); await blocked; return prepare(args) }
  const tick = f.worker.tick()
  try {
    await preparing
    assert.equal(typeof f.worker.drain, 'function')
    await tick
    await f.worker.tick()
    assert.equal(f.calls.requests.filter(value => value.type === 'job.claim').length, 1)
    assert.deepEqual(f.calls.waits, [])
    await assert.rejects(f.worker.dismiss('job-1', true), error => error.code === 'dispatch_busy')
    f.worker.stop()
    let drained = false
    const draining = f.worker.drain().then(() => { drained = true })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(drained, false)
    release()
    await draining
    assert.equal(f.worker.busy, undefined)
    assert.deepEqual(f.calls.creates, [])
    assert.deepEqual(f.calls.prompts, [])
    assert.equal(f.calls.requests.some(value => value.type === 'job.update'), false)
    const restarted = new JobStore(f.store.path)
    await restarted.load()
    assert.equal(restarted.data.jobs['job-1'].status, 'needs_review')
  } finally {
    f.worker.stop()
    release()
    await tick
    await f.worker.drain?.()
  }
})
