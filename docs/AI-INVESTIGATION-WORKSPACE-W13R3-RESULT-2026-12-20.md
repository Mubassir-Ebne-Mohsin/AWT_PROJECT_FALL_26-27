# AI Investigation Workspace W13-R3 Rehearsal Result (2026-12-20)

## Outcome
- **Status:** `CONSUMED_FAILED_NO_RETRY` (Rehearsal attempt consumed; do not retry `W13-R3`)
- **Packet SHA-256:** `8c337b8212cbdc634f9005c36b7a50bc8265061c46b2eb64b604b4c58dad0483`
- **Run ID:** `investigation-workspace-w13r3-20261220-screen1`
- **Sealed Evidence:** `47/47` sealed file hashes verified intact
- **Reused W13 Build:** Untouched and intact (zero rebuild needed)
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls `0`.

## What Succeeded
- Packet verification (`64,865` pins), active receipt verification, and Docker/Redis preflight passed.
- **RAM stayed healthy:** `minAvailableMiB = 1934.46 MiB` across `30` parent samples (`768 MiB` floor, `underFloor: false`).
- **Docker Redis:** Created, verified, started, and cleanly removed (`redisAbsent: true`).
- **Cleanup & unmasked failure:** `hostDescendantsVerifiedEmpty: true`, `temporaryDataRemoved: true` (including `%TEMP%` PG cluster), and `runtime-failure.json` cleanly pointed directly to `pg-init` (`driver.cjs:4`) without masking.

## Exact Failure & Root Cause
- `pg-init` (`C:\Program Files\PostgreSQL\17\bin\initdb.exe`, pid `9888`) exited immediately with code **`3221225477` (`0xC0000005` — Windows `STATUS_ACCESS_VIOLATION`)** and `0` bytes of output ([pg-init.process.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/runs/investigation-workspace-w13r3-20261220-screen1/pg-init.process.json)).
- **Root cause:** The owner's PowerShell session was elevated (**Run as Administrator**, starting in `PS C:\WINDOWS\system32>`). PostgreSQL 17 `initdb.exe` crashes with `0xC0000005` in its restricted-token privilege drop (`CreateRestrictedProcess`) when invoked as Administrator inside a Win32 Job with redirected handles.
- **Read-only confirmation:** `initdb.exe --version` (`PostgreSQL 17.11`) succeeded with `exit 0` under `W13-R3`'s exact `safeEnvironment()` in a normal (non-Admin) shell.

## Next Step
Additive Rehearsal-only packet **`W13-R4`** adds a pre-consumption **non-Administrator PowerShell guard** (fails safely *before* consuming an attempt if opened as Administrator), retains all `W13-R3` fixes, keeps the `768 MiB` floor, and reuses the verified W13 Build read-only (zero rebuild). Supplemental review JSON: [rehearsal-failure-review.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/rehearsal-failure-review.json).
