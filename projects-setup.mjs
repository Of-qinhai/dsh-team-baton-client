#!/usr/bin/env node
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { readPrivateJson, saveProjects, validateProjects, writePrivateJson } from './projects.js'

try {
  const [source, ...extra] = process.argv.slice(2)
  if (!source || !isAbsolute(source) || extra.length) throw new Error('Usage: baton-projects-setup /absolute/path/to/projects-draft.json')
  const configuration = validateProjects(JSON.parse(await readFile(source, 'utf8')))
  const base = process.env.BATON_HOME ?? join(homedir(), '.dsh', 'baton')
  if (!isAbsolute(base)) throw new Error('BATON_HOME must be absolute')
  const settingsPath = join(base, 'settings.json')
  let settings = {}
  try { settings = await readPrivateJson(settingsPath) } catch (error) { if (error.code !== 'ENOENT') throw error }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('invalid existing settings')
  const projectsFile = join(base, 'projects.json')
  await saveProjects(projectsFile, configuration)
  await writePrivateJson(settingsPath, { ...settings, dispatchEnabled: true, projectsFile })
  console.log('Saved private projects.json and enabled local dispatch. Restart or reload the Baton plugin. No Git worktrees or business queries were executed.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
