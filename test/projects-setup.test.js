import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

const execute = promisify(execFile)
test('one-time project setup validates supplied values, opts in and preserves existing settings', async t => {
  const base = await mkdtemp(join(tmpdir(), 'baton-project-setup-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const configuration = { version: 1, workerToken: 'x'.repeat(40), workspaceRoot: join(base, 'managed'), projects: [{ key: 'synthetic', repositories: [{ key: 'app', path: base, remote: 'origin', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', writable: true }], materials: { reader: 'meegle', linkedTools: [] } }] }
  const draft = join(base, 'draft.json')
  await writeFile(draft, JSON.stringify(configuration))
  await writeFile(join(base, 'settings.json'), JSON.stringify({ displayName: 'Keep', serverUrl: 'wss://example.test/ws', arbitrary: 'preserve' }), { mode: 0o600 })
  await execute(process.execPath, [new URL('../projects-setup.mjs', import.meta.url).pathname, draft], { env: { ...process.env, BATON_HOME: base } })
  assert.deepEqual(JSON.parse(await readFile(join(base, 'projects.json'))), configuration)
  const settings = JSON.parse(await readFile(join(base, 'settings.json')))
  assert.equal(settings.dispatchEnabled, true)
  assert.equal(settings.arbitrary, 'preserve')
  assert.equal(settings.displayName, 'Keep')
  assert.equal(settings.workerToken, undefined)
  await writeFile(join(base, 'secret'), 's'.repeat(32), { mode: 0o600 })
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [new URL('../setup.mjs', import.meta.url).pathname], { env: { ...process.env, BATON_HOME: base, BATON_SECRET_FILE: join(base, 'secret') }, stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(Error(`setup exited ${code}`)))
    child.stdin.end('Keep\nwss://example.test/ws\n\n')
  })
  assert.equal(JSON.parse(await readFile(join(base, 'settings.json'))).dispatchEnabled, true)
  for (const name of ['projects.json', 'settings.json']) assert.equal((await stat(join(base, name))).mode & 0o777, 0o600)
  configuration.projects[0].repositories[0].baseRef = 'HEAD~1'
  await writeFile(draft, JSON.stringify(configuration))
  await assert.rejects(execute(process.execPath, [new URL('../projects-setup.mjs', import.meta.url).pathname, draft], { env: { ...process.env, BATON_HOME: base } }))
  assert.equal(JSON.parse(await readFile(join(base, 'projects.json'))).projects[0].repositories[0].baseRef, 'refs/remotes/origin/main')
})
