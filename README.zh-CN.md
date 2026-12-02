# Baton DSH 插件

[English](README.md) | 中文

Baton 的 DSH 侧：接收队友的任务、人工确认后在你配置的目录里启动会话。
中继服务端在独立仓库：[dsh-team-baton](https://github.com/Of-qinhai/dsh-team-baton)。

公开源码默认不连接任何服务器。你需要自己部署服务端，或向团队管理员获取服务地址和共享密钥。

## 要求

0.6.0 起，「自动任务」中可对需要检查的旧任务执行 **结束并移除**：确认 Agent 已停止后，同步结束服务端任务、释放接单占用，并从本机列表移除。工作区和会话保留；断线只重试结束确认，不重跑业务。之后在飞书新发链接并 @ 机器人即可创建新任务。需要服务端 0.2.2、feishu-bro 0.2.1 或更高版本，见 [旧任务恢复](DISPATCH.md#end-an-old-task-and-start-fresh-060)。

0.5.0 起，顶栏时钟图标 **自动任务** 可查看本机飞书接单状态、准备阶段和安全的失败说明；会话 ID 保存后可直接 **打开会话**。0.5.1 起，无会话记录时明确提示无法定位；创建过程中断则提示创建结果未确认。需要人工检查时暂停接单，升级不会自动重跑旧任务。详见 [自动任务可见性](DISPATCH.md#observe-automatic-tasks-050)。

0.4.0 起可在 Baton 顶栏的 **自动接单配置** 中管理项目、复用已有工作目录、读取 Git 分支并选择开发基准和交付目标。每个项目只需配置一次，支持多个仓库；保存后重载插件生效。设备凭据保持在本机私有文件中，不显示在界面。完整说明见 [自动接单配置](DISPATCH.md#visual-configuration-040)。

- DSH Desktop。已在 Electron 44 / Node 24 验证；其他版本可能改变
  `sessionController` / `workspaceRegistry` / `uiWorkspace` 的接口。
- 一个运行中的 `baton-server`，或团队的服务地址和密钥。
- Node 22+ 仅用于开发测试和预览；安装版复用 DSH 的 React，不需要构建。

## 安装

插件包自带一个**安全的占位** `cordis.patch.yml`（`serverUrl` 为空），所以可以先安装、
再通过 DSH profile 配置，不会因为缺少 patch 文件安装失败。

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

## 本机 Agent 派发（显式启用）

0.3 版本新增服务端派发工作项的本机执行器：自动准备隔离 Git worktree、读取工作项资料，
后续回复沿用原 DSH 会话与固定基线。默认关闭，原房间手动接力及接受流程保持兼容。
私有项目配置、一次性 `baton-projects-setup` 命令、完成报告与重启恢复操作见
[DISPATCH.md](DISPATCH.md)。

## Agent 工具

自动任务可在「自动接单配置」中设置每台设备同时执行 1–4 单（默认 1）。每单保持独立 worktree 和会话；「本机预览设置」沿用 Auth 已授权的固定地址与端口，每次只预览一单。「自动任务」提供打开工作目录、本机验收、确认切换和停止预览入口。Agent 验证占用期间不允许抢占；外部进程占用端口时提示处理，不会直接杀进程。依赖与运行配置需在本机准备，插件不会复制密钥文件。

自动会话使用 `baton_job_result` 持久化结果，使用 `baton_job_preview` 协调固定端口验证；工具核验真实调用会话及任务轮次。会话空闲但没有有效结果时，会明确报告「结果尚未确认」。飞书可发送 `任务 <job-id> 状态` 查询进度，无须触发新一轮执行。详见 [DISPATCH.md](DISPATCH.md)。

手动接力使用三个工具：`team_rooms`、`team_task_send`、`team_tasks`。
审批入口不暴露给 Agent，远端标题、brief 和显示名不会进入当前 Agent 上下文。

## 更新

每次发布都会递增版本号。**只有从 npm registry 安装**时，插件管理器才能检查更新：

- **npm 安装**：插件管理器可以比较本地版本和 registry 版本并提示更新。
- **Git 地址或本地目录安装**：没有默认 registry 来源，所以会显示“无法检查更新”；
  需要重新安装最新提交或 Release 包。

公开包名为 `@ohmynpm/dsh-baton`。Tag 发布流程通过测试后使用 npm Trusted Publishing，
发布前会把安装 patch 替换为安全示例。

## 开发

```sh
npm ci
npm test          # Host、连接、派发、Git 隔离和配置回归
npm run preview   # http://127.0.0.1:4371，内存示例数据
```

`npm run test:flow` / `npm run test:integration` 还需要 Rust 服务端源码；
浏览器回归 `npm run test:client` 需要单独安装 `playwright/test` 和 Chromium。

## 许可证

[MIT](LICENSE)
