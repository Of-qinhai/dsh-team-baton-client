# Parallel dispatch and fixed-port preview implementation plan

**Goal:** Execute independent jobs concurrently, reliably surface their outcomes, and inspect one selected worktree through the project's existing authenticated localhost ports.

**Architecture:** Keep one durable checkpoint and DSH session per job. A bounded device scheduler claims additional jobs without recovering known jobs into duplicate executions. Preview is a separate, device-wide exclusive resource: explicit switching stops only managed process groups, verifies worktree identity and port availability, and starts the selected project's configured commands. Task ownership, execution outcome and Feishu notification acknowledgement remain independent.

**Tech stack:** Existing Node ESM plugin, DSH tools and authenticated panel route, React client, Rust WebSocket dispatcher, Rust Feishu bridge. No additional runtime dependencies.

## 1. Dispatch scheduling and result handling

- [x] Add failing worker tests for two concurrent sessions, independent observation, one reviewed task not blocking unrelated work, legacy capacity one, bounded capacity and uncertain submission never repeated.
- [x] Extend `job.claim` with `maxConcurrentJobs` (1–4, default 1) and `knownJobs` (owned local checkpoint identifiers). Recover unknown existing jobs first; never reassign active jobs or exceed requested running capacity. Preserve default behavior for legacy clients.
- [x] In `jobs.js`, process each job independently, preserve serialized checkpoint writes, retain valid structured results across later output and truncated reads, and expose safe result and pending-report state to the local panel. The verified DSH API is newest-first with `output.truncated`; reread the same cursor with bounded budgets instead of inventing pagination fields.
- [x] Add authenticated job-status queries to the bridge and map state-specific input rejections to concrete Chinese responses. Include `needs_review` notifications so unconfirmed results are visible.
- [x] Register a session-bound `baton_job_result` tool in `index.js`, delegating validation/persistence to the worker. Retain token/round-validated text reports as compatibility fallback. Never infer success from idle alone.
- [x] Verify JS worker and Rust dispatch/bridge tests, including unauthorized query/input cases and stable notification event identifiers. Keyed `job.list {jobId}` reconciles older lost-ack continuations without the recent-20 limit; unknown recoveries report at the server's round without executing.

## 2. Project configuration and preview supervisor

- [x] Add failing configuration/preview tests before implementation. Optional `maxConcurrentJobs` defaults to 1. Optional project `preview` contains a localhost HTTP URL and a list of repository-keyed argv commands, each with an explicitly reserved port.
- [x] Validate and privately save these settings through `projects.js` and `project-settings.js`; omit credentials from every browser response.
- [x] Implement `previews.js`: serialize starts/stops, verify the selected job manifest, reject occupied ports, bind managed ports exclusively across preview configurations, start commands without a shell in their task worktrees, poll configured localhost readiness with a timeout, and terminate only owned process groups on switching, failure and disposal.
- [x] Require explicit UI confirmation when replacing an active preview. Refuse human preview on running Agent jobs. Agent previews require a trusted session-bound tool and cannot be evicted. Approval/unknown state retains the original lease session and round; eventual idle safely releases it even after the job advances rounds. No automatic dependency installation or copying of credential files.
- [x] Add authenticated `dispatch.preview.*` and `dispatch.workspace` actions; resolve local paths on the host from the saved manifest, never trust a browser-supplied command or path. Enforce retained readonly flags, not just current project settings. Queued human stops validate round and mode inside the supervisor.

## 3. User interface and documentation

- [x] Add bounded concurrency and optional per-project preview fields to the existing settings dialog.
- [x] Show local outcome/report delivery state and preview state in automatic tasks. Add open-workspace, start/switch-preview, stop-preview and local browser-link controls. Use explicit labels, accessible inputs and existing modal focus behavior.
- [x] Update preview fixtures and browser regressions for fixed URL and switching confirmation. Actual process tests cover occupied ports and descendant cleanup. Include `previews.js` in the npm whitelist.
- [x] Document configuration, shared-port limitations, task isolation, blocked jobs, local-only links and notification semantics in `DISPATCH.md` and user guides.

## 4. Verify and review

- [x] Run Node unit tests, Rust tests/fmt/Clippy, synthetic WebSocket flow and relevant browser regressions. Test actual child-process cleanup and that an unrelated listener is untouched. Shared Git mutations are serialized by canonical common directory, with a regression that failed before implementation.
- [x] Review cross-project compatibility, private-data projection and persistence/race hazards. Verify release prerequisites with aggregate task counts, preserve live grants and data, retain rollback artifacts, and avoid reloading local DSH. Rust server deployment is container-only; only the plugin is eligible for npm publication.
