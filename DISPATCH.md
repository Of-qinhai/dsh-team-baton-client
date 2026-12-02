# Local Agent dispatch

Dispatch is an explicit per-installation opt-in. The server must independently
allow the installation's existing identity for the same project key, work-item
URL prefix, source chat and sender. There is no default project or baseline.
Manual room handoffs and their approval flow continue to work when dispatch is
disabled or its project configuration is invalid.

Since 0.3.1, every dispatch request also requires an independent installation
credential. The legacy shared room secret alone does not authorize `job.*`
requests. Legacy room authentication and the HTTP bridge are unchanged.

## Observe automatic tasks (0.5.0+)

Open **自动任务** (the clock icon in the Baton toolbar) to see this device's
claimed Feishu jobs. This is separate from the manual room inbox. The dialog
refreshes every two seconds and shows up to 100 local records, prioritizing jobs
that need review. History can be read even when the Baton server is offline or
dispatch is disabled. Jobs still queued on the server are not local records yet.

A DSH session is created only after the independent repository worktrees and
required work-item materials are ready. Before that, the dialog explicitly shows
**尚无可定位的 DSH 会话记录**. This means no session ID was saved; it does not
prove that interrupted session creation had no side effects. Since 0.5.1,
interrupted creation explicitly reports an unconfirmed result and asks you to
inspect existing DSH sessions before taking further action. Once a session ID
is saved, **打开会话** locates it in DSH;
its title is `[Baton <job-id>] <project-key>`. Deleted or inaccessible sessions
show an error inside the dialog without creating a replacement.

New preparation checkpoints retain the operation and repository key, including
validation, fetch, baseline resolution and worktree creation. Failures retain
only a safe error code (for example command timeout), not command output, remote
URLs or raw exceptions. Feishu receives a bounded Chinese diagnostic; local
session IDs, paths, prompt tokens and materials are excluded. Reading the task
list never runs recovery, changes checkpoints or executes a task.

`needs_review` retains workspaces and sessions without automatically rerunning
that task. Other jobs can use available execution slots. A reviewed or waiting
job whose session is running, pending approval or unavailable still reserves a
local slot. Older checkpoints without diagnostics cannot reveal the original
exception; upgrading does not reconstruct it or automatically rerun a task.

### End an old task and start fresh (0.6.0+)

Requires Baton server **0.2.2+** and feishu-bro **0.2.1+**. Choose **结束并移除**
on a job needing review. Inspect its DSH session first and stop any execution,
queued prompts and pending tool approvals. A missing session ID does not prove
that interrupted creation had no side effects. Confirm the checkbox, then select
**确认结束并移除**. Known active sessions and unavailable session state block the
operation; a session confirmed deleted does not block it.

The plugin saves a private cancellation intent, asks the independently
authenticated server to mark the original job `cancelled`, then hides its local
list entry only after acknowledgement. The server releases active capacity and
URL deduplication in the same transaction. Cancellation is idempotent. A lost
reply or interrupted local save retains the intent; reconnect/restart retries
only cancellation confirmation with the same event ID, never a business prompt.
Other jobs needing review retain their individual records and safety reservations.

Task checkpoints, repository worktrees, branches, files and DSH sessions remain
available for audit; this action does not delete them or terminate a running
agent. It only ends the task workflow after the operator confirms it is stopped.
Do not delete checkpoints or locks to bypass the workflow.

To start fresh, send the work-item URL in a **new Feishu message** and @ the bot.
This creates a new job ID and independent worktrees using the current project
configuration. Replying to the cancelled job cannot reopen it, and replaying its
original intake message still refers to the cancelled job. Old work is not
silently reused or rerun. Feishu receives a bounded cancellation notification.

## Configure once

### Visual configuration (0.4.0+)

Open Baton and select **自动接单配置** (the branch icon next to the existing
directory settings). Add a project key matching the server's authorization and
one or more repositories. Each repository can reuse an existing local environment
directory or use the directory picker.

Select **读取分支** to inspect local Git remotes and existing branch references,
then explicitly select the development baseline and delivery target. Inspection
does not fetch, switch branches or create worktrees. If a remote branch is missing,
update that repository's remote references using your usual Git workflow and read
the list again. The delivery target records the expected review destination; it
does not authorize an automatic push or merge.

Choose a task workspace root outside all source repositories. The optional
material settings select a Meegle profile and the exact available PRD/design
reader tool names. Save once per project; new tasks reuse these defaults. Existing
task rounds retain their original baseline, branch, worktree and session.

The panel reuses the private `workerToken` from an existing valid `projects.json`,
or a private `dispatch-registration.json` with `{workerId,workerToken}` matching
the current installation. Administrators provision that registration after
authorizing the installation on the server. The panel displays only whether
credentials are ready; it never receives or replaces the token. Missing
registration requires administrator setup before saving. Cloud group/person
authorization is managed separately.

**Saving requires a Baton plugin reload to take effect.** Automatic dispatch stays
off unless **插件重载后自动接单** is explicitly selected. Saving neither starts
a session nor changes a running worker; the currently loaded configuration stays
active until reload, including when disabling dispatch. Finish/reconcile active
work before reloading the plugin. Saved projects/settings use private 0600 files
and preserve unrelated settings. You do not need to edit JSON for ordinary
repository or branch configuration.

Use **仅关闭接单** to persist a disabled state independently of project validation.
It preserves the saved project configuration and ignores unsaved form edits, so
an unavailable repository or unmounted volume cannot prevent disabling dispatch.
The disabled state also takes effect after plugin reload.

### Command-line configuration

First run `baton-setup` for the server URL, shared secret and display name. Create
a JSON draft using **your actual values** for the placeholders below; the example
does not identify a real project or choose its baseline for you.

```json
{
  "version": 1,
  "workerToken": "REPLACE_WITH_YOUR_INDEPENDENT_INSTALLATION_DISPATCH_TOKEN",
  "workspaceRoot": "/absolute/path/outside/all/source/repositories/baton-workspaces",
  "projects": [
    {
      "key": "YOUR_SERVER_PROJECT_KEY",
      "repositories": [
        {
          "key": "app",
          "path": "/absolute/path/to/existing/git/root",
          "remote": "origin",
          "baseRef": "refs/remotes/origin/YOUR_BASE_BRANCH",
          "targetRef": "refs/heads/YOUR_TARGET_BRANCH",
          "writable": true
        },
        {
          "key": "reference",
          "path": "/absolute/path/to/reference/git/root",
          "remote": "origin",
          "baseRef": "refs/remotes/origin/YOUR_REFERENCE_BRANCH",
          "targetRef": "refs/heads/YOUR_REFERENCE_BRANCH",
          "writable": false
        }
      ],
      "materials": {
        "reader": "meegle",
        "profile": "YOUR_EXPLICIT_MEEGLE_PROFILE",
        "linkedTools": ["YOUR_AVAILABLE_PRD_READER", "YOUR_AVAILABLE_DESIGN_READER"]
      }
    }
  ]
}
```

Remove the second repository if it is unnecessary. `profile` may be omitted to
use the default Meegle profile. Set `linkedTools` to the exact authorized reader
tool names available to the dispatched DSH agent, or `[]` if there are none.
Linked sources stay unread until a configured available tool actually reads them;
required unread materials block delivery. The worker does not invent tool access.

Provision `workerToken` as an independent random secret of at least 32 bytes,
for example a value generated with `openssl rand -hex 32`. Store the same value
in the server's private top-level `workerTokens` map under this installation's
existing UUID: `workerTokens: {"<installation UUID>": "<same independent token>"}`.
Use a different token for each installation. It must not reuse the shared room
key or HTTP bridge credential. Supply it only in the private projects draft;
the setup helper preserves it in the regular 0600 `projects.json` file and does
not copy it into settings, profile patches or project tools. Missing, non-string
or shorter-than-32-byte values disable dispatch before claiming work. A token
that does not match the server's installation mapping is rejected by the server.

```sh
baton-projects-setup /absolute/path/to/projects-draft.json
# From a source checkout instead:
node /absolute/path/to/dsh-baton/projects-setup.mjs /absolute/path/to/projects-draft.json
```

The helper validates the supplied configuration, writes
`$BATON_HOME/projects.json` with mode 0600, preserves existing settings, and sets
`dispatchEnabled: true` plus the absolute `projectsFile` in `settings.json`.
`BATON_HOME` defaults to `~/.dsh/baton`. The helper performs no business queries,
Git fetches or worktree creation. Restart/reload the plugin after setup.

For manual setup, save the same JSON as a regular 0600 file, then add
`dispatchEnabled: true` and optionally `projectsFile: /absolute/.../projects.json`
to the plugin configuration. Private `settings.json` values take precedence over
the profile patch. Missing configuration fails closed. Disable by setting
`dispatchEnabled` to `false` in settings and restarting the plugin.

Keep the Meegle CLI on the DSH host's PATH (desktop PATH may differ from your
terminal). Log in manually with the selected profile before enabling dispatch.
The worker never initiates interactive OAuth. It runs `url decode`, then
`auth status --format json`, checks the authenticated host matches the URL,
resolves the decoded `simple_name` through a unique `project search`, and reads
`workitem get` with all fields and bounded pagination. Only HTTPS work-item detail
URLs on `project.feishu.cn` or `meegle.com` are supported. Missing CLI/login,
permissions, ambiguous projects, unsupported URLs or oversized/incomplete
materials produce `awaiting_input`. No work-item mutation commands are used.

## Workspace and execution

Each task owns `<workspaceRoot>/<jobId>/`, containing `manifest.json` and one
worktree per configured repository. That task root becomes the DSH workspace,
so the agent sees every task worktree in one workspace. The worker validates
each canonical Git root, full baseline/target refs and explicitly configured
remote, fetches that remote without interactive prompts, resolves the baseline
to a commit SHA, and creates a unique `baton/<job>/<repo>-<suffix>` branch using
spawn argument arrays. A dirty original checkout is never switched, reset or
used as the execution directory. Baselines and the public manifest are pinned
for every subsequent input round; later fetches do not change them.

There is one worker lock per installation. **同时执行任务数** configures 1–4
executing jobs (default 1); each has independent observation, checkpoints and a
DSH session. Tracked background preparation prevents a slow fetch or material
reader from delaying another task's completion reporting. Disposal drains those
operations before releasing the worker lock. This requires the matching server
concurrency extension. Pending
report delivery retries the same event, never the business prompt. All worktrees
are retained for review. The worker never automatically pushes, merges or
cleans up. Read-only repository flags and prompt rules are **workflow guardrails,
not an OS sandbox**; the DSH agent still needs an appropriate tool/permission
policy. The prompt prohibits modifying original checkouts, writing read-only
references and reading secrets, credentials or unrelated chats.

## Shared fixed-port preview

The concurrency, status-query and result-notification improvements in plugin
**0.7.0** require Baton server **0.2.3+** and feishu-bro **0.2.2+**. Local preview
supervision runs on the device. Upgrade/reload the local plugin only after
checking existing sessions; upgrading does not silently replay interrupted work.

Development runs concurrently; localhost preview is a separate, device-wide
exclusive resource. In **自动接单配置 → 本机预览设置**, enable the preview and
keep the exact host, port and path already allowed by your Auth provider. Choose
each service's repository, fixed port and command argument array. For example:

```json
{
  "maxConcurrentJobs": 2,
  "preview": {
    "url": "http://localhost:5173/",
    "services": [
      {
        "repository": "web",
        "port": 5173,
        "command": ["npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", "5173", "--strictPort"]
      },
      {
        "repository": "api",
        "port": 3000,
        "command": ["npm", "run", "dev"]
      }
    ]
  }
}
```

`maxConcurrentJobs` belongs at configuration root; `preview` belongs to the
individual project. The backend example assumes its own dev script already
binds port 3000 and fails when occupied. Every service must use its declared
port, without automatic fallback. Commands run without a shell, from the matching
writable task worktree. Prepare dependencies and the project's authorized runtime settings
locally; Baton neither copies `.env` files nor installs dependencies automatically.
Never put tokens or other credentials in the command arguments or preview URL.

In **自动任务**, use **打开工作目录** to reveal the retained task directory in
the OS file manager, or **打开会话** for DSH. Once the task is idle, **本机验收**
starts its configured services and waits for localhost readiness. Switching from
another human preview requires **确认切换**; only the prior managed services are
stopped. All worktrees and other task sessions remain intact. An unrelated
listener causes a visible port-in-use error and is never terminated.

Agents use the session-bound `baton_job_preview` tool to acquire/release the same
fixed-port environment for validation. An Agent lease cannot be evicted by a
human or another job. When busy, the task reports incomplete validation rather
than waiting indefinitely or binding another port. Settling a task releases its
Agent preview after confirming the session is idle. Pending tool approvals and
unknown session state retain the lease; the plugin rechecks after the session
stops. Preview ownership coordinates cooperating Agents; it is not an
OS sandbox against arbitrary shell commands.

The address always refers to this device. It is not sent to Feishu as a public
preview. Switching changes what existing tabs at that address display; refresh
the page and confirm the current task in Baton. Shared database/test accounts
remain shared and must be considered when testing concurrent business changes.
Services stop on explicit stop, switching, startup failure or normal plugin
disposal. After an abnormal host crash, an occupied port requires local review;
the next worker does not kill an unrecognized process. POSIX process groups are
used to clean up launcher descendants on macOS/Linux.

## Completion and privacy

The installed DSH host adapter uses `workspaceRegistry.create`,
`sessionController.create({workspaceId})`, attach/rename, and
`state`/`prompt`/`wait` with mandatory AbortSignals. It uses the durable prompt
request ID, `mode: queue`, and `wait({sessionId, afterSeq, timeoutMs:1000,
maxMessages:50})`. Assistant output is read only from the dispatched session's
`{type:"event",event:{type:"assistant/message",data:{message:{content}}}}`
records, never from unrelated chats. These installed API shapes were inspected
without reading session data or credentials.

Agents preferentially call `baton_job_result` with job ID, round and an unpredictable
round token. The installed tool validates the trusted calling DSH session, not a
session ID supplied in arguments. The result is saved privately before the tool
acknowledges it. Delivery still waits for the session to become idle. A successful
tool call means local persistence, not that Feishu has received the notification.

For compatibility, prompts retain the final `BATON_RESULT` JSON envelope with an unpredictable
round token, exact round, status (`delivered`, `awaiting_input` or `failed`), a
summary, and `sources:[{url,status:"read"|"unavailable",reason?}]`. The worker
accepts a report only after the agent becomes idle. Silence/idle alone means
`needs_review`, with an explicit Feishu notice that execution stopped without a
confirmed outcome. Valid reports survive subsequent messages and truncated output.
The installed DSH API returns newest-first records with `output.truncated`; if no
valid result is available, the worker rereads the same cursor with a bounded
50/100/200/400-message budget. It advances to the stopping state cursor after
reading the window. Exhausting that budget without a result requires review,
never replay or inferred success.
Pending tool input means `awaiting_input`. A delivered report
with required unread/unavailable sources becomes `awaiting_input`.

Only a bounded summary (at most 4096 UTF-8 bytes) and the public manifest leave
the device as task results through `job.update`. Transport authentication adds
`workerToken` separately to every `job.*` request. The token is never inserted
into prompts or job checkpoints and its exact value is included in summary
redaction. Known local paths/session IDs and obvious
credential-shaped text are redacted. The public manifest contains only repository
keys, full baseline/target refs, immutable SHAs, task branch names and writable
flags. Raw materials, output records, local paths and session IDs stay on the
device: checkpoints retain materials and the selected report; DSH retains its
session history. Summary redaction is an additional guardrail, not
a secret-detection guarantee; the agent is instructed to report no secrets.

With the matching Feishu bridge/server, send `任务 <job-id> 状态`, `进度`, or
`需要补充什么？` (or reply with that exact query). This reads authorized task
status without creating another execution round. Queued tasks are distinguished
from tasks waiting for input. Other supplemental text retains the explicit
follow-up workflow. The local panel shows pending status reporting; it does not
claim Feishu delivery before the bridge acknowledges it.

## Wire contract and recovery

The existing protocol-v1 connection carries ordinary `{id,type,data}` requests
and `{id,type:"ok",data}` responses. This worker uses:

Every request below includes `workerToken` inside `data`, including retries and
`job.list` reconciliation. The private request wrapper adds it at send time;
durable pending-update payloads contain no authentication credential.

- `job.claim {projects:[key],maxConcurrentJobs:1..4,knownJobs:[id]}` → `{job:null|{id,project,text,workItemUrl,round,source},recovery?}`; **recovery is top-level**. Known active checkpoints avoid duplicate recovery; resumed queued rounds remain claimable. Omitted fields retain legacy capacity-one recovery.
- `job.update {jobId,round,eventId,status,text,manifest?}`; the first running update includes the stored public manifest, reused exactly across rounds.
- `job.inputs {jobId}` → `{inputs:[{id,text,round}]}`.
- `job.inputAck {jobId,inputId}` only after definite prompt acceptance is saved.

The worker uses `job.list {jobId}` to reconcile a lost terminal-update receipt when
the server has already accepted a next-round reply and rejects the old update
as `stale_round`. It only clears the old pending update when the same job/project/
URL is queued or claimed at exactly the next round. Keyed lookup verifies current
worker ownership and project grants and is not limited to the newest 20 jobs.
Reconciled continuation evidence is durable and consumed before prompt submission;
an unknown recovered round instead requires review at the server's current round.
Existing
room/task request methods and transport authentication are unchanged. No worker
IDs, default server allowlists or real project identities are manufactured.

Private 0600 `jobs.json` checkpoints contain job/session/round, immutable private
and public manifests, materials pointers, durable prompt intent/request ID,
acceptance, pending input acknowledgement, output cursor and pending update event
IDs. Intent is saved before session creation or prompt submission. An ambiguous
create/prompt outcome, executing restart or unexpected recovery requires
`needs_review`; nothing silently re-prompts. A known awaiting-input recovery in
the same process stays waiting. A new round must be claimed normally, fetch its
one pending input, verify the retained worktrees and reuse the original session.
Lost input acknowledgements retry acknowledgement only. Lost update responses
retry the same immutable event ID/payload.

After an unclean process exit the stale `dispatch.lock` blocks automatic startup.
Inspect `jobs.json` and retained DSH sessions/worktrees, ensure the old PID is no
longer running, then remove only that lock and reload the plugin. Loading an
unfinished checkpoint still marks it for review; removing the lock never clears
job state. Corrupt state fails closed. There is deliberately no automated
review-resolution or worktree cleanup command: reconcile uncertain execution
with the server/operator before manually resolving it.

## Verification and release

`npm test` covers real temporary Git repositories (including dirty originals,
multiple worktrees and baseline verification), private config/setup, protocol
recovery, same-session follow-ups, prompt/update/ack duplication, completion
reports and host opt-in while preserving legacy manual flows. All business
material reads in tests use synthetic CLI responses; they do not query real
projects or send real Feishu messages.

The tag-triggered release workflow replaces `cordis.patch.yml` with the safe
`cordis.patch.example.yml` immediately before npm Trusted Publishing. Local
private patches must never be packed directly for release. Version 0.3.0 adds
`jobs.js`, `workspaces.js`, `projects.js`, `projects-setup.mjs` and this guide to
the published package; server publication/deployment is handled separately.
Version 0.3.1 requires the independent per-installation dispatch token described
above; existing 0.3.0 project configurations must be updated before dispatch runs.
