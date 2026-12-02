import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import { createDshAdapter, DispatchWorker, JobStore } from '../jobs.js'
import { readMaterials } from '../projects.js'

const execute = promisify(execFile)
test('synthetic dispatch uses real Git worktrees and host adapter through same-session followup', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baton-dispatch-flow-')))
  t.after(() => rm(base, { recursive: true, force: true }))
  const source = join(base, 'source')
  await mkdir(source)
  const git = async (...args) => (await execute('git', args, { cwd: source })).stdout.trim()
  await git('init', '-b', 'main')
  await git('config', 'user.email', 'fixture@example.test')
  await git('config', 'user.name', 'Fixture')
  await writeFile(join(source, 'fixture'), 'baseline')
  await git('add', 'fixture')
  await git('commit', '-m', 'synthetic baseline')
  await git('clone', '--bare', source, join(base, 'remote.git'))
  await git('remote', 'add', 'origin', join(base, 'remote.git'))
  await writeFile(join(source, 'fixture'), 'dirty original')
  const job = { id: 'synthetic-job', project: 'example', text: 'Implement synthetic task', workItemUrl: 'https://project.feishu.cn/sample/story/detail/123', round: 1 }
  const configuration = { workerToken: 'x'.repeat(40), workspaceRoot: join(base, 'managed'), projects: [{ key: 'example', repositories: [{ key: 'app', path: source, remote: 'origin', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', writable: true }], materials: { reader: 'meegle', linkedTools: [] } }] }
  const calls = { updates: [], prompts: [], creates: 0, acks: 0 }
  let status = 'queued'
  let input
  let report
  let cursor = 1
  const store = new JobStore(join(base, 'jobs.json'))
  await store.load()
  const connection = { authenticated: true, async request(type, data) {
    assert.equal(data.workerToken, configuration.workerToken)
    if (type === 'job.claim') {
      if (status !== 'queued') return { job: null }
      status = 'claimed'
      return { job: { ...job }, recovery: false }
    }
    if (type === 'job.update') {
      calls.updates.push(data)
      assert.equal(data.round, job.round)
      status = data.status
    }
    if (type === 'job.inputs') return { inputs: input ? [input] : [] }
    if (type === 'job.inputAck') { calls.acks++; input = undefined }
    return { ok: true }
  } }
  const ctx = {
    workspaceRegistry: { async create(root) {
      assert.equal(root, join(configuration.workspaceRoot, job.id))
      assert.equal(await readFile(join(root, 'app', 'fixture'), 'utf8'), 'baseline')
      return { id: 'workspace', sessionIds: [], async attachSession() {} }
    } },
    sessionController: {
      async create(args) { assert.deepEqual(args, { workspaceId: 'workspace' }); calls.creates++; return { sessionId: 'synthetic-session' } },
      async rename() {},
      async state(_args, signal) { assert.ok(signal instanceof AbortSignal); return { cursor, running: false, pendingInput: [], queue: [] } },
      async prompt(args, signal) {
        assert.ok(signal instanceof AbortSignal)
        calls.prompts.push(args)
        const record = store.data.jobs[job.id]
        assert.equal(record.phase, 'prompt_intent')
        report = `BATON_RESULT ${JSON.stringify({ token: record.prompt.token, round: record.round, status: 'delivered', summary: 'Synthetic change validated', sources: [] })}`
        return { accepted: true }
      },
      async wait(args, signal) {
        assert.ok(signal instanceof AbortSignal)
        assert.equal(args.afterSeq, cursor)
        return { reason: 'idle', state: { running: false, cursor: ++cursor, pendingInput: [], queue: [] }, output: { records: [{ type: 'event', event: { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: report }] } } } }] } }
      },
    },
  }
  const cli = async (_command, args) => {
    if (args.includes('decode')) return { url_kind: 'workitem_detail', host: 'project.feishu.cn', simple_name: 'sample', work_item_id: '123' }
    if (args.includes('status')) return { authenticated: true, host: 'project.feishu.cn' }
    if (args.includes('search')) return { projects: [{ project_key: 'resolved-project', simple_name: 'sample' }] }
    if (args.includes('get')) return { work_item_id: '123', description: 'Synthetic materials' }
    assert.fail('unexpected material command')
  }
  const worker = new DispatchWorker({ connection, configuration, store, adapter: createDshAdapter(ctx), materials: args => readMaterials({ ...args, run: cli }) })
  await worker.tick()
  await worker.drain()
  await worker.tick()
  await worker.drain()
  assert.equal(status, 'delivered')
  const pinned = JSON.stringify(calls.updates[0].manifest)
  assert.equal(pinned.includes(base), false)
  job.round = 2
  input = { id: 'input-2', round: 2, text: 'Synthetic followup' }
  status = 'queued'
  await Promise.all([worker.tick(), worker.tick()])
  await worker.drain()
  await worker.tick()
  await worker.drain()
  assert.equal(status, 'delivered')
  assert.equal(calls.creates, 1)
  assert.equal(calls.prompts.length, 2)
  assert.equal(calls.prompts[0].sessionId, calls.prompts[1].sessionId)
  assert.equal(calls.acks, 1)
  assert.equal(JSON.stringify(calls.updates.find(update => update.round === 2).manifest), pinned)
  assert.equal(await readFile(join(source, 'fixture'), 'utf8'), 'dirty original')
  assert.equal(await git('branch', '--show-current'), 'main')
})
