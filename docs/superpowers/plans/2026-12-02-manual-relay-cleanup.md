# Baton manual relay cleanup

**Goal:** Keep rooms, explicit human handoffs and local environment configuration in Baton. Dispatch belongs to the independent 接单台 plugin.

**Scope:** Only this worktree. Migration has been confirmed, so dispatch source, tests and scripts can be removed. Preserve all user data and manual collaboration tests. Do not publish, commit, replace installed plugins, send real messages or start work on the new plugin.

- [x] Add boundary tests for tool registration, legacy settings/API isolation, package contents and UI; observe failures.
- [x] Remove dispatch host/client integration and migrated source/tests/scripts; return HTTP 410 with a migration diagnostic for old API actions.
- [x] Clean package exports/bin/scripts/whitelist, safe installation patch and both READMEs; preserve setup coverage without external skipped tests.
- [x] Run npm test, fixture UI regressions and actual package inspection; review every changed/deleted path.
