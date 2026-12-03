# Baton DSH 插件

[English](README.md) | 中文

Baton 的 DSH 侧：接收队友的任务、人工确认后在你配置的目录里启动会话。
中继服务端在独立仓库：[dsh-team-baton](https://github.com/Of-qinhai/dsh-team-baton)。

公开源码默认不连接任何服务器。你需要自己部署服务端，或向团队管理员获取服务地址和共享密钥。

Baton 只负责房间、人工接力和本机执行环境。自动派单、项目配置、任务工作区与任务预览由独立的**接单台插件**负责。

## 要求

- DSH Desktop。已在 Electron 44 / Node 24 验证；其他版本可能改变
  `sessionController` / `workspaceRegistry` / `uiWorkspace` 的接口。
- 一个运行中的 `baton-server`，或团队的服务地址和密钥。
- Node 22+ 仅用于开发测试和预览；安装版复用 DSH 的 React，不需要构建。

## 安装

插件包直接加载**安全的占位** `cordis.patch.example.yml`（`serverUrl` 为空），所以可以先安装、
再通过 DSH profile 配置。本机 `cordis.patch.yml` 和 `cordis.patch.local.yml` 不进入 npm 包。

### 1. 放团队密钥

```sh
mkdir -p ~/.config/baton
printf '%s\n' '<团队密钥>' > ~/.config/baton/secret
chmod 700 ~/.config/baton
chmod 600 ~/.config/baton/secret
```

`secretFile` 默认读这个路径；环境变量 `BATON_SECRET` 非空时优先。

### 2. 安装插件

在插件管理器的 Git 仓库输入框粘贴仓库地址（就是截图里显示「Git 仓库」的弹窗），
或 clone 后安装本地目录：

```sh
git clone https://github.com/Of-qinhai/dsh-team-baton-client.git
# 然后在 DSH 里：
plugin_manager install_bundle target=/绝对路径/dsh-team-baton-client
```

安装需要批准。

### 3. 在 profile patch 里配置

打开 profile 的 `cordis.patch.yml`：

- macOS/Linux：`~/.dsh/profiles/<profile>/cordis.patch.yml`
- Windows：`%USERPROFILE%\.dsh\profiles\<profile>\cordis.patch.yml`

加一条**完整覆盖行**（同 id 会替换整个 config，所以 `serverUrl` 必须一起写）：

```yaml
- id: baton
  name: '@ohmynpm/dsh-baton'
  config:
    serverUrl: wss://baton.example.com/ws
    # secretFile: /绝对路径/secret   # 默认 ~/.config/baton/secret
    displayName: 你的名字
    environments:
      - { key: frontend, label: 前端, cwd: /绝对路径/前端 }
      - { key: backend,  label: 后端, cwd: /绝对路径/后端 }
```

不要修改 `node_modules` 下的那份 patch，它会在重装时被替换。

### 4. 重启并刷新

重启 DSH，再刷新页面。侧边栏入口在「自动化任务」下面。

非 localhost 的 `serverUrl` 必须用 `wss://`；`secretFile` 必须是绝对路径且权限 0600。
永远不要提交服务地址、密钥或本机路径。

## 交互式配置

安装后（未安装也可以，`npx` 会拉取公开包）运行：

```sh
npx --package @ohmynpm/dsh-baton baton-setup
```

会依次询问显示名称、服务地址（可留空，留空保留 profile 现有配置）和团队密钥
（输入不回显）。写入：

- `~/.dsh/baton/settings.json`（0600）：`displayName` 和 `serverUrl`；
- `~/.config/baton/secret`（0600）：团队密钥。

`settings.json` 会覆盖 profile patch 里的同名字段；执行环境仍在面板里配置。
完成后重启 DSH 或重新加载插件。

## 执行环境

每个安装自己可视化配置目录：点面板顶部的文件夹按钮打开「本机执行环境」，
为每个环境填写 key、显示名称和本机绝对目录。配置保存在
`~/.dsh/baton/environments.json`（0600）。

只有 key 和名称会暴露给同房间成员，绝对路径不会离开本机。因此发送方是从
**对方的**已公开环境列表里选择，接收方仍映射到自己的目录。profile 配置里的
`environments` 只是新安装的初始种子；可视化编辑器保存后，以本机文件为准。

保存时会验证目录存在并转换为规范化绝对路径。断线时可以保存，重连后上报；
如果本机保存成功但上报失败，面板会明确提示，避免把“已保存”误认为“对方已收到”。

## 任务删除与列表

- 收件箱和已发出的任务均可首次删除，移入“已删除”；对方的列表和关联会话不受影响。
- 在“已删除”中可以恢复，也可以二次确认永久删除。你确认后无法再恢复或审批该任务。
- 只有双方都确认永久删除，服务端才清理在线数据库中的任务正文；保留最小的任务 ID/有效期，
  避免网络重试重新创建已删除任务。原有七天过期策略继续生效，已有备份按保留周期过期。
- 删除或恢复任务始终不会删除 DSH 会话，也不会重新提交消息。
- 左侧导航支持折叠/展开，任务列表在收件箱、已发出的和已删除三个标签中独立滚动。

## 面板

侧边栏入口在「自动化任务」下面。点开后右侧主区域显示收件箱：左侧房间、中间任务、
右侧详情。只有「接受并启动」才创建会话并提交 brief；拒绝只更新状态。
`需核对` 只能人工确认后收起。

### 接受前修正说明

收到的待确认任务支持直接编辑“启动任务说明”，并可展开查看发送方原文或恢复原文。
切换任务、刷新列表时保留当前面板内各任务的修改；空白或超过 8192 UTF-8 字节时不能启动。
点击“接受并启动”后，会先将确认稿写入本机启动记录，再审批并提交到新会话。
命名失败、重启后“继续启动”仍使用这份确认稿，不会退回发送方原文；已确认的内容不再编辑。
发送方原文和服务端任务保持原样，尚未点击接受的草稿不会跨页面重载保存。

发送方选择环境 key，本机把它映射到自己的绝对 `cwd`；不传远端路径，也没有默认回退目录。

## 派单功能迁移

自动派单及其项目配置、任务预览界面已移至独立的**接单台插件**。
Baton 忽略旧的 `dispatchEnabled`、`projectsFile` 设置，不启动执行器、不领取自动任务、不启动任务预览。
已有设置、凭据、`jobs.json`、`projects.json`、派单锁、worktree 和 DSH 会话全部保留；
不自动迁移、清理或重跑旧任务。后续请在接单台继续处理。

旧 `/api/baton` 下的 `dispatch.*`、`projects.*` 操作，即使离线也统一返回 HTTP 410、
`code: "dispatch_moved"`，明确提示改用接单台，不执行派单操作或清理数据。
Baton 不再导出派单模块，也不再提供项目配置命令。

## Agent 工具

手动接力使用三个工具：`team_rooms`、`team_task_send`、`team_tasks`。
审批入口不暴露给 Agent，远端标题、brief 和显示名不会进入当前 Agent 上下文。
Baton 只注册这三个工具；接单台通过 `dispatch_job_result`、`dispatch_job_preview` 处理自动任务。

## 更新

每次发布都会递增版本号。**只有从 npm registry 安装**时，插件管理器才能检查更新：

- **npm 安装**：插件管理器可以比较本地版本和 registry 版本并提示更新。
- **Git 地址或本地目录安装**：没有默认 registry 来源，所以会显示“无法检查更新”；
  需要重新安装最新提交或 Release 包。

公开包名为 `@ohmynpm/dsh-baton`。Tag 发布流程通过测试后使用 npm Trusted Publishing，
bundle 始终引用包内安全示例 patch，本机安装 patch 不在发布白名单中。

## 开发

```sh
npm ci
npm test          # 人工 Host、连接、启动记录、配置脚本与包边界回归
npm run preview   # http://127.0.0.1:4371，内存示例数据
```

`npm run test:flow` / `npm run test:integration` 还需要构建好的 Rust 服务端；独立仓库可通过 `BATON_SERVER_BIN` 指定程序绝对路径，父仓库布局仍可作为默认；
浏览器回归 `npm run test:client` 需要单独安装 `playwright/test` 和 Chromium。
先启动 `npm run preview` 的内存示例服务，再运行浏览器回归；客户端回归还检查没有派单入口和请求。
`npm run test:tasks` 覆盖执行环境配置、接受前编辑说明、独立删除与恢复、导航折叠，以及桌面和手机下 160 条任务的滚动。

## 许可证

[MIT](LICENSE)
