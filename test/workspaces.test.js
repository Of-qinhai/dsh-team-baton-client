import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { prepareWorkspace, verifyWorkspace, publicManifest } from '../workspaces.js'

const execute = promisify(execFile)
async function git(cwd, ...args) { return (await execute('git', args, { cwd })).stdout.trim() }
async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'baton-git-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const repo = join(root, 'source')
  await mkdir(repo)
  await git(repo, 'init', '-b', 'main')
  await git(repo, 'config', 'user.email', 'fixture@example.test')
  await git(repo, 'config', 'user.name', 'Fixture')
  await writeFile(join(repo, 'tracked'), 'baseline')
  await git(repo, 'add', 'tracked')
  await git(repo, 'commit', '-m', 'fixture')
  await git(repo, 'clone', '--bare', repo, join(root, 'remote.git'))
  await git(repo, 'remote', 'add', 'origin', join(root, 'remote.git'))
  await writeFile(join(repo, 'tracked'), 'dirty user work')
  await writeFile(join(repo, 'untracked'), 'keep me')
  const project = { key: 'example', repositories: ['app', 'reference'].map(key => ({ key, path: repo, remote: 'origin', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', writable: key === 'app' })) }
  return { root, repo, project, workspaceRoot: join(root, 'managed') }
}

test('multi-repo worktrees use fetched immutable baselines and preserve dirty main checkout', async t => {
  const setup = await fixture(t)
  const before = await git(setup.repo, 'status', '--porcelain')
  const manifest = await prepareWorkspace({ ...setup, jobId: 'job-1' })
  assert.equal(manifest.repositories.length, 2)
  for (const entry of manifest.repositories) {
    assert.equal(await readFile(join(entry.path, 'tracked'), 'utf8'), 'baseline')
    assert.equal(await git(entry.path, 'rev-parse', 'HEAD'), entry.sha)
    assert.equal(await git(entry.path, 'branch', '--show-current'), entry.branch)
    assert.equal(entry.path.startsWith(`${manifest.root}/`), true)
  }
  assert.equal(await git(setup.repo, 'status', '--porcelain'), before)
  assert.equal(await git(setup.repo, 'branch', '--show-current'), 'main')
  await verifyWorkspace(manifest)
  const outward = JSON.stringify(publicManifest(manifest))
  assert.equal(outward.includes(setup.root), false)
  assert.equal(outward.includes('sessionId'), false)
  assert.match(outward, /refs\/remotes\/origin\/main/)
  await assert.rejects(prepareWorkspace({ ...setup, jobId: 'job-1' }), /existing|review/i)
})

test('invalid repository root, refs and traversal job IDs fail without mutating checkout', async t => {
  const setup = await fixture(t)
  await assert.rejects(prepareWorkspace({ ...setup, jobId: '../escape' }), /job/)
  await mkdir(join(setup.repo, 'nested'))
  for (const patch of [{ path: join(setup.repo, 'nested') }, { baseRef: 'HEAD~1' }, { baseRef: 'refs/heads/missing' }, { remote: '--upload-pack=evil' }]) {
    const project = { ...setup.project, repositories: [{ ...setup.project.repositories[0], ...patch }] }
    await assert.rejects(prepareWorkspace({ ...setup, project, jobId: `job-${Math.random().toString(36).slice(2)}` }))
  }
  assert.equal(await readFile(join(setup.repo, 'tracked'), 'utf8'), 'dirty user work')
})

test('followup verification rejects replaced or switched worktrees', async t => {
  const setup = await fixture(t)
  const manifest = await prepareWorkspace({ ...setup, jobId: 'job-2' })
  await git(manifest.repositories[0].path, 'switch', '--detach')
  await assert.rejects(verifyWorkspace(manifest), /worktree|branch/i)
})

test('workspace preparation reports the operation before a failing baseline lookup', async t => {
  const setup = await fixture(t)
  const progress = []
  const project = { ...setup.project, repositories: [{ ...setup.project.repositories[0], baseRef: 'refs/heads/missing' }] }
  await assert.rejects(prepareWorkspace({ ...setup, project, jobId: 'job-stages', onProgress: async value => { progress.push(value) } }))
  assert.deepEqual(progress.at(-1), { stage: 'resolve_baseline', repositoryKey: 'app' })
  assert.ok(progress.some(value => value.stage === 'fetch'))
})

test('concurrent jobs serialize shared Git mutations and retain independent worktrees', async t => {
  const setup = await fixture(t)
  setup.project.repositories = setup.project.repositories.slice(0, 1)
  let active = 0
  let maximum = 0
  const onProgress = async ({ stage }) => {
    if (stage === 'fetch') { active++; maximum = Math.max(maximum, active); await delay(30) }
    if (stage === 'create_worktree') active--
  }
  const manifests = await Promise.all(['job-concurrent-a', 'job-concurrent-b'].map(jobId => prepareWorkspace({ ...setup, jobId, onProgress })))
  assert.equal(maximum, 1)
  assert.equal(active, 0)
  assert.notEqual(manifests[0].repositories[0].path, manifests[1].repositories[0].path)
  assert.notEqual(manifests[0].repositories[0].branch, manifests[1].repositories[0].branch)
  assert.equal(await readFile(join(setup.repo, 'tracked'), 'utf8'), 'dirty user work')
})
