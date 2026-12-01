import assert from 'node:assert/strict'
import { mkdtemp, chmod, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { loadProjects, readMaterials, runCommand, saveProjects } from '../projects.js'

test('local command failures have safe distinct codes without stderr or command arguments', async () => {
  for (const [command, args, options, code] of [
    [process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeoutMs: 30 }, 'command_timeout'],
    [process.execPath, ['-e', 'process.stderr.write("token=private-command"); process.exit(2)'], {}, 'command_failed'],
    [process.execPath, ['-e', 'process.stdout.write("a".repeat(100))'], { maxBytes: 10 }, 'command_output_limit'],
    ['/nonexistent/baton-command', [], {}, 'command_unavailable'],
  ]) {
    await assert.rejects(runCommand(command, args, options), error => error.code === code && !error.message.includes('private-command'))
  }
})

export const configuration = root => ({ version: 1, workerToken: 'x'.repeat(40), workspaceRoot: join(root, 'workspaces'), projects: [{
  key: 'example', repositories: [{ key: 'app', path: root, remote: 'origin', baseRef: 'refs/remotes/origin/main', targetRef: 'refs/heads/main', writable: true }],
  materials: { reader: 'meegle', profile: 'test', linkedTools: ['docs_reader'] },
}] })

test('project setup writes private configuration and refuses invalid or exposed settings', async t => {
  const root = await mkdtemp(join(tmpdir(), 'baton-projects-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'projects.json')
  await saveProjects(path, configuration(root))
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.equal((await loadProjects(path)).projects[0].key, 'example')
  await chmod(path, 0o644)
  await assert.rejects(loadProjects(path), /0600/)
  const invalid = configuration(root)
  invalid.projects[0].repositories[0].baseRef = '--upload-pack=evil'
  await assert.rejects(saveProjects(path, invalid), /ref/)
  assert.equal(JSON.parse(await readFile(path)).projects[0].repositories[0].baseRef, 'refs/remotes/origin/main')
  invalid.projects[0].repositories[0].baseRef = 'refs/heads/main'
  invalid.projects.push(invalid.projects[0])
  await assert.rejects(saveProjects(path, invalid), /duplicate/)
  const numeric = configuration(root)
  numeric.projects[0].key = 123
  await assert.rejects(saveProjects(path, numeric), /key/)
})

test('private project configuration rejects missing, short or non-string dispatch tokens', async t => {
  const root = await mkdtemp(join(tmpdir(), 'baton-project-token-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'projects.json')
  for (const workerToken of [undefined, null, false, 123, '', 'x'.repeat(31)]) {
    const draft = { ...configuration(root), workerToken }
    await assert.rejects(saveProjects(path, draft), /workerToken/)
    await writeFile(path, JSON.stringify(draft), { mode: 0o600 })
    await assert.rejects(loadProjects(path), /workerToken/)
  }
})

const url = 'https://project.feishu.cn/sample/story/detail/123'
function cliFixture(overrides = {}) {
  const calls = []
  return { calls, run: async (command, args) => {
    assert.equal(command, 'meegle')
    calls.push(args)
    assert.deepEqual(args.slice(0, 2), ['--profile', 'test'])
    if (args.includes('decode')) return { url_kind: 'workitem_detail', host: 'project.feishu.cn', simple_name: 'sample', work_item_id: '123', ...overrides.decode }
    if (args.includes('status')) return { authenticated: true, host: 'project.feishu.cn', ...overrides.auth }
    if (args.includes('search')) return { projects: [{ project_key: 'authoritative', simple_name: 'sample' }], ...overrides.search }
    if (args.includes('get')) return { work_item_id: '123', name: 'Synthetic task', description: 'Read https://docs.example.test/prd', ...overrides.item }
    throw Error('unexpected business command')
  } }
}

test('materials use CLI decode, matching auth host, unique project resolution and workitem get', async () => {
  const cli = cliFixture()
  const materials = await readMaterials({ workItemUrl: url, project: configuration('/tmp/example').projects[0], run: cli.run })
  assert.equal(cli.calls.length, 4)
  assert.deepEqual(cli.calls.map(args => args.slice(2, 4).join(' ')), ['url decode', 'auth status', 'project search', 'workitem get'])
  assert.ok(cli.calls[3].includes('authoritative'))
  assert.match(materials.text, /Synthetic task/)
  assert.deepEqual(materials.linkedSources, ['https://docs.example.test/prd'])
  assert.deepEqual(materials.linkedTools, ['docs_reader'])
  assert.match(materials.text, /unread/)
})

test('unavailable authentication, ambiguous projects, unsupported URLs fail closed before reading items', async () => {
  for (const overrides of [{ auth: { authenticated: false } }, { auth: { host: 'meegle.com' } }, { search: { projects: [{ project_key: 'one' }, { project_key: 'two' }] } }, { decode: { url_kind: 'view_story' } }]) {
    const cli = cliFixture(overrides)
    await assert.rejects(readMaterials({ workItemUrl: url, project: configuration('/tmp/example').projects[0], run: cli.run }), error => error.code === 'materials-unavailable')
    assert.equal(cli.calls.some(args => args.includes('get')), false)
  }
  await assert.rejects(readMaterials({ workItemUrl: 'https://user:secret@project.feishu.cn/x', project: configuration('/tmp/example').projects[0], run: async () => assert.fail() }))
})

test('materials collect paginated custom fields without truncating required linked sources', async () => {
  const cli = cliFixture()
  let pages = 0
  const run = async (command, args) => {
    if (!args.includes('get')) return cli.run(command, args)
    const params = JSON.parse(args[args.indexOf('--params') + 1])
    assert.equal(typeof params.page_size, 'number')
    assert.ok(args.includes('["_all"]'))
    pages++
    if (pages === 1) return { work_item_id: '123', next_page_token: 'custom', description: 'https://docs.example.test/one' }
    assert.equal(params.page_token, 'custom')
    return { work_item_id: '123', next_page_token: '', custom: 'https://design.example.test/two' }
  }
  const materials = await readMaterials({ workItemUrl: url, project: configuration('/tmp/example').projects[0], run })
  assert.equal(pages, 2)
  assert.deepEqual(materials.linkedSources, ['https://docs.example.test/one', 'https://design.example.test/two'])
})
