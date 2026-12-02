import { randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { runCommand, validateRef, writePrivateJson } from './projects.js'

const KEY = /^[A-Za-z0-9_-]{1,80}$/
const inside = (parent, child) => { const path = relative(parent, child); return path !== '' && path !== '..' && !path.startsWith('../') && !isAbsolute(path) }
const gitEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))), GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes', GCM_INTERACTIVE: 'never' })
const git = (cwd, ...args) => runCommand('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'protocol.ext.allow=never', '-c', 'submodule.recurse=false', ...args], { cwd, env: gitEnv() })
const repositoryOperations = new Map()

async function mutateRepository(key, operation) {
  const pending = (repositoryOperations.get(key) ?? Promise.resolve()).catch(() => {}).then(operation)
  repositoryOperations.set(key, pending)
  try { return await pending } finally { if (repositoryOperations.get(key) === pending) repositoryOperations.delete(key) }
}

export function publicManifest(manifest) {
  return { repositories: manifest.repositories.map(({ key, baseRef, targetRef, sha, branch, writable }) => ({ key, baseRef, targetRef, sha, branch, writable })) }
}

export async function inspectRepository(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096) throw new Error('请选择 Git 仓库的绝对目录。')
  try {
    const source = await realpath(path)
    if (!(await lstat(source)).isDirectory() || await realpath(await git(source, 'rev-parse', '--show-toplevel')) !== source) throw new Error('not a Git root')
    const remotes = (await git(source, 'remote')).split('\n').filter(value => KEY.test(value))
    const refs = (await git(source, 'for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags')).split('\n').filter(value => value && !value.endsWith('/HEAD'))
    return { path: source, remotes, refs }
  } catch {
    throw new Error('无法读取仓库，请选择已存在的 Git 仓库根目录。')
  }
}

export async function prepareWorkspace({ workspaceRoot, project, jobId, onProgress = async () => {} }) {
  await onProgress({ stage: 'validate_repository' })
  if (!KEY.test(jobId ?? '')) throw new Error('invalid job identifier')
  if (!isAbsolute(workspaceRoot ?? '') || !project.repositories?.length) throw new Error('invalid workspace configuration')
  const validated = []
  const keys = new Set()
  for (const repo of project.repositories) {
    await onProgress({ stage: 'validate_repository', repositoryKey: repo.key })
    if (!KEY.test(repo.key ?? '') || keys.has(repo.key) || !KEY.test(repo.remote ?? '') || !isAbsolute(repo.path ?? '') || typeof repo.writable !== 'boolean') throw new Error('invalid repository configuration')
    keys.add(repo.key)
    validateRef(repo.baseRef)
    validateRef(repo.targetRef)
    const source = await realpath(repo.path)
    if (!(await lstat(source)).isDirectory() || await realpath(await git(source, 'rev-parse', '--show-toplevel')) !== source) throw new Error('configured repository must be its Git root')
    await git(source, 'check-ref-format', repo.baseRef)
    await git(source, 'check-ref-format', repo.targetRef)
    const remotes = (await git(source, 'remote')).split('\n')
    if (!remotes.includes(repo.remote)) throw new Error('configured remote is unavailable')
    const common = await git(source, 'rev-parse', '--git-common-dir')
    validated.push({ ...repo, source, mutationKey: await realpath(resolve(source, common)) })
  }
  await onProgress({ stage: 'create_root' })
  await mkdir(workspaceRoot, { recursive: true, mode: 0o700 })
  if ((await lstat(workspaceRoot)).isSymbolicLink()) throw new Error('managed workspace root cannot be a symlink')
  const managed = await realpath(workspaceRoot)
  if (validated.some(repo => managed === repo.source || inside(repo.source, managed))) throw new Error('managed root must be outside source repositories')
  const root = join(managed, jobId)
  try { await mkdir(root, { mode: 0o700 }) } catch (error) {
    if (error.code === 'EEXIST') throw new Error('existing task root requires review; no worktrees were reused')
    throw error
  }
  const manifest = { root, repositories: [] }
  await writePrivateJson(join(root, 'manifest.json'), { phase: 'preparing', ...manifest })
  for (const repo of validated) {
    await mutateRepository(repo.mutationKey, async () => {
      await onProgress({ stage: 'fetch', repositoryKey: repo.key })
      await git(repo.source, 'fetch', '--no-tags', '--no-recurse-submodules', '--', repo.remote)
      await onProgress({ stage: 'resolve_baseline', repositoryKey: repo.key })
      const sha = await git(repo.source, 'rev-parse', '--verify', '--end-of-options', `${repo.baseRef}^{commit}`)
      if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new Error('invalid baseline commit')
      const branch = `baton/${jobId}/${repo.key}-${randomUUID().slice(0, 8)}`
      const path = join(root, repo.key)
      const entry = { key: repo.key, source: repo.source, path, remote: repo.remote, baseRef: repo.baseRef, targetRef: repo.targetRef, sha, branch, writable: repo.writable }
      manifest.repositories.push(entry)
      await writePrivateJson(join(root, 'manifest.json'), { phase: 'preparing', ...manifest })
      await onProgress({ stage: 'create_worktree', repositoryKey: repo.key })
      await git(repo.source, 'worktree', 'add', '-b', branch, path, sha)
    })
  }
  await onProgress({ stage: 'verify_workspace' })
  await verifyWorkspace(manifest)
  await writePrivateJson(join(root, 'manifest.json'), { phase: 'ready', ...manifest })
  return manifest
}

export async function verifyWorkspace(manifest) {
  if (!isAbsolute(manifest?.root ?? '') || await realpath(manifest.root) !== manifest.root || !manifest.repositories?.length) throw new Error('invalid worktree manifest')
  for (const repo of manifest.repositories) {
    if (!inside(manifest.root, repo.path) || await realpath(repo.path) !== repo.path) throw new Error('worktree path has changed')
    if (await realpath(await git(repo.path, 'rev-parse', '--show-toplevel')) !== repo.path) throw new Error('worktree root has changed')
    const common = await git(repo.path, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    const sourceCommon = await git(repo.source, 'rev-parse', '--path-format=absolute', '--git-common-dir')
    if (await realpath(common) !== await realpath(sourceCommon) || await git(repo.path, 'branch', '--show-current') !== repo.branch) throw new Error('worktree repository or branch has changed')
    await git(repo.path, 'merge-base', '--is-ancestor', repo.sha, 'HEAD')
  }
  return manifest
}
