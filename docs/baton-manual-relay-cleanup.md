# Baton 人工接力清理报告

基线：`7035f4d`。仓库修改范围：Baton 插件当前工作区。
源码版本为 `0.8.0`，用于区分职责拆分前的 `0.7.0`；未正式发布到 npm、提交、修改本机插件安装或发送真实消息。原 checkout 和已安装插件保留，用户数据不清理。

## 行为边界

- Host 只依赖 `connection.js`、`session.js`，保留房间、人工投递、明确接受后启动会话、继续启动、人工核对及执行环境配置。
- 仅注册 `team_rooms`、`team_task_send`、`team_tasks`；彻底移除 `baton_job_result`、`baton_job_preview` 注册。
- 移除派单执行器、项目配置、任务 worktree 操作、预览管理器和相关后台定时器；旧 `dispatchEnabled`、`projectsFile` 不再生效。
- 旧 `/api/baton` 的 `dispatch.*`、`projects.*` 操作在在线和离线状态均返回 HTTP 410、`dispatch_moved`，明确提示改用接单台；不读取或修改派单记录。
- 不清理旧数据、凭据、派单锁、实际 worktree、DSH 会话或启动记录，不自动迁移或重跑任务。
- npm bundle 直接引用安全的 `cordis.patch.example.yml`；本机 `cordis.patch.yml`、`cordis.patch.local.yml` 不进入包。本机已有 patch 文件未修改。

## 修改路径

以下路径均相对于本报告所列仓库根目录。

| 路径 | 修改 |
| --- | --- |
| `index.js` | 移除派单依赖、工具、路由实现和生命周期；保留迁移诊断 |
| `client.js` | 删除派单/项目/预览 UI、专用样式与图标；保留人工面板和执行环境 |
| `package.json` | 清理 exports、bin、scripts、files，bundle 指向安全示例 patch |
| `package-lock.json` | 同步 0.8.0 版本与命令清理，无依赖变更 |
| `cordis.patch.example.yml` | 删除派单配置示例，说明直接用 profile 配置 |
| `.github/workflows/release.yml` | 移除发布前覆盖本机 patch 的旧步骤；未触发发布 |
| `README.md` | 更新英文职责、迁移、安装包和开发说明 |
| `README.zh-CN.md` | 同步中文说明，无已删除文档或命令链接 |
| `dev/server.mjs` | 删除派单 fixture 状态及操作，旧 API 返回迁移诊断 |
| `dev/client-regression.mjs` | 新增无派单入口/启动请求及旧 API 诊断回归 |
| `test/host.test.js` | 保留原人工测试；派单测试替换为职责、旧配置及旧 API 边界测试 |

## 新增路径

- `test/package.test.js`：入口/命令/白名单一致性、Host 实际依赖图，以及真实 npm tarball 的内容、patch、exports/bin 和双语文档链接校验。
- `test/setup.test.js`：真实 `baton-setup` CLI 的设置保留、私有权限、密钥不回显、无效输入不覆盖文件。保留原混合项目配置测试中的人工 setup 断言。
- `docs/superpowers/plans/2026-12-02-manual-relay-cleanup.md`：本次范围和验证清单。
- `docs/baton-manual-relay-cleanup.md`：本报告。

## 删除路径

迁移确认后删除的派单源码和项目配置命令：

- `jobs.js`
- `projects.js`
- `workspaces.js`
- `previews.js`
- `project-settings.js`
- `projects-setup.mjs`

相关测试：

- `test/jobs.test.js`
- `test/projects.test.js`
- `test/workspaces.test.js`
- `test/previews.test.js`
- `test/project-settings.test.js`
- `test/projects-setup.test.js`
- `test/dispatch-flow.test.js`
- `test/local.test.js`：原先引用仓库外不存在的 `scripts/local.mjs` 并跳过；移除悬空 `local:*` 命令，以本仓库实际提供的 setup CLI 测试覆盖人工配置。

相关开发脚本和旧派单文档：

- `dev/dispatch-parallel-integration.mjs`
- `dev/dispatch-regression.mjs`
- `dev/project-settings-regression.mjs`
- `dev/preview-regression.mjs`
- `DISPATCH.md`
- `docs/superpowers/plans/2026-12-02-parallel-dispatch-preview.md`

## 验证

- TDD 红灯：工具边界检测到旧的两个注册，旧配置检测到 `job.claim`，旧 API 未返回迁移诊断，Host 依赖图和真实 tarball 仍包含派单模块；新增 UI 回归检测到旧自动接单入口。
- `npm test`：71 项通过，0 失败、0 跳过、0 todo，包含全部保留的人工 Host/连接/启动记录测试。
- `npm run test:client`：6 项通过，检查无派单入口和启动请求、执行环境对话框、创建会话、延迟服务注册、导航失败重试及焦点/键盘行为。
- `npm run test:tasks`：7 项通过，检查接受前编辑、会话定位、删除/恢复、桌面和手机 160 条任务滚动、260px 嵌入面板及本机环境。
- `node dev/send-recovery.mjs`：1 项通过，未知投递保留原请求，独立新任务使用新 taskId。
- 实际 `npm pack --ignore-scripts`：由单测生成并检查 tarball，确认没有派单源码、本机 patch 或悬空发布入口；未执行 publish。
- `git diff --check` 通过；人工查看桌面和 260px 面板截图。

UI 回归发现原 `7035f4d` 和修改后都存在相同的窄面板标签溢出：可用宽度 232px，内容 237px。仅在现有 `max-width:340px` 容器查询中将标签间距收紧到 8px，修复后宽度/内容均为 232px。未放宽断言或跳过测试。

Rust 服务端集成脚本支持 `BATON_SERVER_BIN` 指定独立构建路径，避免依赖固定父仓库布局。浏览器和 Host 测试全部使用隔离 fixture，不连接真实 DSH 或团队服务。

## Modern Web Guidance

- `tabs`：我保持三个入口在同一行，仅收紧窄容器中的间距，遵循 “Keep tabs on a single row.”。
- `css-layout`：我复用已有容器查询，按面板宽度适配，而不是裁剪内容掩盖溢出，遵循 “Do NOT use `overflow: hidden` to mask layout issues”。
