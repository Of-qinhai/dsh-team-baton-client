import { lstat, realpath, rm, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { loadProjects, readPrivateJson, saveProjects, validatePreview, validateProjects, validateWorkerToken, writePrivateJson } from './projects.js'
import { inspectRepository } from './workspaces.js'

function publicConfiguration(configuration) {
  return {
    version: 1,
    workspaceRoot: configuration.workspaceRoot,
    maxConcurrentJobs: configuration.maxConcurrentJobs ?? 1,
    projects: configuration.projects.map(project => ({
      key: project.key,
      repositories: project.repositories.map(({ key, path, remote, baseRef, targetRef, writable }) => ({ key, path, remote, baseRef, targetRef, writable })),
      materials: { reader: 'meegle', ...(project.materials.profile ? { profile: project.materials.profile } : {}), linkedTools: project.materials.linkedTools },
      ...(project.preview ? { preview: validatePreview(project.preview, new Set(project.repositories.map(repository => repository.key))) } : {}),
    })),
  }
}

async function managedDirectory(path) {
  if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096) throw new Error('请填写任务工作区的绝对目录。')
  let current = resolve(path)
  const suffix = []
  while (true) {
    try {
      const canonical = await realpath(current)
      if (!(await stat(canonical)).isDirectory()) throw new Error('任务工作区必须是目录。')
      if (!suffix.length && (await lstat(current)).isSymbolicLink()) throw new Error('任务工作区根目录不能是符号链接。')
      return join(canonical, ...suffix.reverse())
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      suffix.push(basename(current))
      current = dirname(current)
    }
  }
}

export function createProjectSettings({ base, projectsFile = join(base, 'projects.json'), userId, enabled = false }) {
  let saving = Promise.resolve()
  let reloadRequired = false
  const optional = async (path, read = readPrivateJson) => {
    try { return await read(path) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  const resolveWorkerToken = async configuration => {
    if (configuration) return validateWorkerToken(configuration.workerToken)
    const registration = await optional(join(base, 'dispatch-registration.json'))
    if (!registration || registration.workerId !== userId) throw new Error('设备执行凭据尚未注册，请先由管理员注册当前安装。')
    return validateWorkerToken(registration.workerToken)
  }
  return {
    async list() {
      await saving
      const configuration = await optional(projectsFile, loadProjects)
      const settings = await optional(join(base, 'settings.json')) ?? {}
      let credentialReady = false
      try { await resolveWorkerToken(configuration); credentialReady = true } catch {}
      return {
        configuration: configuration ? publicConfiguration(configuration) : { version: 1, workspaceRoot: join(base, 'workspaces'), maxConcurrentJobs: 1, projects: [] },
        enabled: settings.dispatchEnabled ?? enabled,
        credentialReady,
        reloadRequired,
      }
    },
    inspect: inspectRepository,
    disable() {
      const operation = saving.then(async () => {
        const path = join(base, 'settings.json')
        const settings = await optional(path) ?? {}
        await writePrivateJson(path, { ...settings, dispatchEnabled: false })
        reloadRequired = true
        return { enabled: false, disabledOnly: true, reloadRequired }
      })
      saving = operation.catch(() => {})
      return operation
    },
    save(body) {
      const operation = saving.then(async () => {
        if (typeof body.enabled !== 'boolean') throw new Error('请选择是否在插件重载后启用自动接单。')
        if (!body.configuration || Object.hasOwn(body.configuration, 'workerToken')) throw new Error('设备凭据只能由本机私有配置提供。')
        const previous = await optional(projectsFile, loadProjects)
        const workerToken = await resolveWorkerToken(previous)
        let configuration
        try {
          configuration = publicConfiguration(validateProjects({ ...body.configuration, workerToken }))
        } catch {
          throw new Error('请检查并发数（1–4）、项目、仓库、分支、材料及预览配置。预览需使用允许写入的任务仓库、命令参数数组及包含预览地址的固定端口。')
        }
        configuration.workspaceRoot = await managedDirectory(configuration.workspaceRoot)
        for (const project of configuration.projects) {
          for (const repository of project.repositories) {
            const inspected = await inspectRepository(repository.path)
            repository.path = inspected.path
            const difference = relative(repository.path, configuration.workspaceRoot)
            if (difference === '' || (difference !== '..' && !difference.startsWith('../') && !isAbsolute(difference))) throw new Error('任务工作区必须位于所有原仓库之外。')
            if (!inspected.remotes.includes(repository.remote)) throw new Error('所选仓库远端不存在，请重新读取分支。')
            if (!inspected.refs.includes(repository.baseRef)) throw new Error('基准分支不存在，请先在仓库更新远端引用，再重新读取分支。')
            if (!repository.targetRef.startsWith('refs/heads/')) throw new Error('交付目标必须是 refs/heads/ 下的分支。')
          }
        }
        const settingsPath = join(base, 'settings.json')
        const settings = await optional(settingsPath) ?? {}
        await saveProjects(projectsFile, { ...configuration, workerToken })
        try {
          await writePrivateJson(settingsPath, { ...settings, dispatchEnabled: body.enabled, projectsFile })
        } catch (error) {
          if (previous) await saveProjects(projectsFile, previous)
          else await rm(projectsFile)
          throw error
        }
        reloadRequired = true
        return { configuration, enabled: body.enabled, credentialReady: true, reloadRequired }
      })
      saving = operation.catch(() => {})
      return operation
    },
  }
}
