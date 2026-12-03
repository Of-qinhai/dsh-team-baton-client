import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

async function setup(base, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL('../setup.mjs', import.meta.url))], { env: { ...process.env, BATON_HOME: base, BATON_SECRET_FILE: join(base, 'secret') }, stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    child.on('error', reject)
    child.on('close', code => resolve({ code, output }))
    child.stdin.end(input)
  })
}

test('manual setup preserves existing settings and credentials including legacy dispatch fields', async t => {
  const base = await mkdtemp(join(tmpdir(), 'baton-setup-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const original = { displayName: 'Old name', serverUrl: 'wss://example.test/ws', arbitrary: 'preserve', dispatchEnabled: true, projectsFile: join(base, 'projects.json') }
  const secret = 's'.repeat(32) + '\n'
  await writeFile(join(base, 'settings.json'), JSON.stringify(original), { mode: 0o600 })
  await writeFile(join(base, 'secret'), secret, { mode: 0o600 })
  const result = await setup(base, 'New name\n\n\n')
  assert.equal(result.code, 0, result.output)
  assert.deepEqual(JSON.parse(await readFile(join(base, 'settings.json'), 'utf8')), { ...original, displayName: 'New name' })
  assert.equal(await readFile(join(base, 'secret'), 'utf8'), secret)
  for (const name of ['settings.json', 'secret']) assert.equal((await stat(join(base, name))).mode & 0o777, 0o600)
  assert.equal((await stat(base)).mode & 0o777, 0o700)
})

test('manual setup creates private configuration without echoing the supplied secret', async t => {
  const base = await mkdtemp(join(tmpdir(), 'baton-setup-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const secret = 'synthetic-setup-secret-'.padEnd(40, 'x')
  const result = await setup(base, `Test\nws://127.0.0.1:8080/ws\n${secret}\n`)
  assert.equal(result.code, 0, result.output)
  assert.equal(result.output.includes(secret), false)
  assert.deepEqual(JSON.parse(await readFile(join(base, 'settings.json'), 'utf8')), { displayName: 'Test', serverUrl: 'ws://127.0.0.1:8080/ws' })
  assert.equal(await readFile(join(base, 'secret'), 'utf8'), secret + '\n')
  for (const name of ['settings.json', 'secret']) assert.equal((await stat(join(base, name))).mode & 0o777, 0o600)
})

test('manual setup rejects invalid input without changing existing files', async t => {
  const base = await mkdtemp(join(tmpdir(), 'baton-setup-test-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const settings = JSON.stringify({ displayName: 'Keep', serverUrl: 'wss://example.test/ws' })
  const secret = 's'.repeat(32) + '\n'
  await writeFile(join(base, 'settings.json'), settings, { mode: 0o600 })
  await writeFile(join(base, 'secret'), secret, { mode: 0o600 })
  for (const input of ['\n\n\n', 'Test\nws://example.test:8080/ws\n\n', 'Test\n\nshort\n']) {
    assert.equal((await setup(base, input)).code, 1)
    assert.equal(await readFile(join(base, 'settings.json'), 'utf8'), settings)
    assert.equal(await readFile(join(base, 'secret'), 'utf8'), secret)
  }
})
