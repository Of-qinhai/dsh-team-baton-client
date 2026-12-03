import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { build } from 'esbuild'

const execute = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const removed = /(?:^|\/)(?:jobs|projects|workspaces|previews|project-settings)(?:\.js|\b)|DISPATCH\.md|projects-setup/

test('public package exposes only the manual relay entry points and setup command', async () => {
  assert.deepEqual(Object.keys(metadata.exports).sort(), ['.', './client', './icon', './locale/*.json'])
  assert.deepEqual(metadata.bin, { 'baton-setup': './setup.mjs' })
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'))
  assert.deepEqual(lock.packages[''].bin, { 'baton-setup': 'setup.mjs' })
  for (const entry of metadata.files) assert.doesNotMatch(entry, removed)
  for (const [name, command] of Object.entries(metadata.scripts)) {
    assert.doesNotMatch(name, /dispatch|projects|preview-ui|^local:/)
    assert.doesNotMatch(command, /\.\.\//)
    const match = command.match(/^node (dev\/\S+)/)
    if (match) assert.equal((await stat(join(root, match[1]))).isFile(), true)
  }
})

test('host bundle depends only on the room connection and manual session state', async () => {
  const result = await build({ absWorkingDir: root, entryPoints: ['index.js'], bundle: true, platform: 'node', format: 'esm', write: false, metafile: true })
  assert.deepEqual(Object.keys(result.metafile.inputs).sort(), ['connection.js', 'index.js', 'session.js'])
})

test('actual npm tarball excludes dispatch and local patches and resolves every published entry', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'baton-package-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const { stdout } = await execute('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', directory], { cwd: root, env: { ...process.env, NPM_CONFIG_CACHE: join(directory, 'cache') } })
  const output = JSON.parse(stdout)
  const packed = Array.isArray(output) ? output[0] : output[metadata.name]
  const paths = new Set(packed.files.map(entry => entry.path))
  for (const path of paths) assert.doesNotMatch(path, removed)
  for (const entry of metadata.files) {
    if (entry.includes('*')) {
      for (const language of ['en', 'zh']) assert.equal(paths.has(entry.replace('*', language)), true, entry)
    } else assert.equal(paths.has(entry), true, entry)
  }
  assert.equal(paths.has('cordis.patch.yml'), false)
  assert.equal(paths.has('cordis.patch.local.yml'), false)
  assert.equal(metadata.dsh.bundle.patch, './cordis.patch.example.yml')
  assert.equal(paths.has(metadata.dsh.bundle.patch.slice(2)), true)
  for (const target of [...Object.values(metadata.exports), ...Object.values(metadata.bin)]) {
    if (target.includes('*')) {
      for (const language of ['en', 'zh']) assert.equal(paths.has(target.slice(2).replace('*', language)), true, target)
    } else assert.equal(paths.has(target.slice(2)), true, target)
  }
  const archive = join(directory, packed.filename)
  const patch = (await execute('tar', ['-xOf', archive, 'package/' + metadata.dsh.bundle.patch.slice(2)])).stdout
  assert.match(patch, /serverUrl: ''/)
  assert.doesNotMatch(patch, /\/Users\/|dispatchEnabled|projectsFile|wss:\/\//)
  for (const document of ['README.md', 'README.zh-CN.md']) {
    const content = await readFile(join(root, document), 'utf8')
    assert.doesNotMatch(content, /DISPATCH\.md|baton-projects-setup/)
    assert.match(content, /接单台/)
    for (const match of content.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (!/^https?:/.test(match[1])) assert.equal(paths.has(match[1]), true, `${document}: ${match[1]}`)
    }
  }
})
