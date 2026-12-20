# AI Investigation Workspace W13-R2 Rehearsal Result (2026-12-20)

## Outcome
- **Status:** `CONSUMED_FAILED_NO_RETRY` (Rehearsal attempt consumed; do not retry `W13-R2`)
- **Packet SHA-256:** `afd9b94f65567a8fce4f9272c4e25455c70a0cb6cadfbfdfcb2d7a02be415811`
- **Run ID:** `investigation-workspace-w13r2-20261220-screen1`
- **Sealed Evidence:** `47/47` sealed file hashes verified intact
- **Reused W13 Build:** Untouched and intact (zero rebuild needed)
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls `0`.

## What Succeeded
- Packet verification (`64,793` pins), active receipt verification, and Docker/Redis preflight passed.
- **RAM stayed healthy:** `minAvailableMiB = 1636.74 MiB` across `29` parent samples (`768 MiB` floor, `underFloor: false`).
- **Docker Redis:** Created, verified, started (`exit 0`), and cleanly removed (`redisAbsent: true`).
- **Cleanup:** `hostDescendantsVerifiedEmpty: true`, `temporaryDataRemoved: true`, `cleanProcesses: true`, `pgStopped: true`, `redisStopped: true`.

## Exact Failure
- `pg-init` (`C:\Program Files\PostgreSQL\17\bin\initdb.exe`, pid `16500`) exited immediately with code **`3221225477` (`0xC0000005` — Windows `STATUS_ACCESS_VIOLATION`)** and `0` bytes of output ([pg-init.process.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/runs/investigation-workspace-w13r2-20261220-screen1/pg-init.process.json)).
- `runtime-failure.json` recorded the error at `driver.cjs:28` because `finally` threw `OWNED_RUNTIME_CLEANUP_UNVERIFIED` when `apiClean` was `false` (since `api` had not started yet).

## Root Causes Identified
1. **Case-sensitive Windows env sanitization (`common.cjs`):** `retainedEnvironmentNames.has(key)` deleted Windows mixed-case environment keys (`ComSpec`, `windir`, and `Path` in PowerShell sessions) before `safeEnvironment()` ran.
2. **Long space-containing PostgreSQL data path (`driver.cjs`):** `W13-R2` placed `postgres\data` inside the 173-char space-containing repo path instead of R5's short space-free `%TEMP%` directory (`stressforge-<runId>\data`) and omitted R5's low-memory PG flags (`shared_buffers=16MB`, `max_connections=8`, `work_mem=1MB`, `maintenance_work_mem=16MB`).
3. **Unstarted `api` cleanup check (`driver.cjs`):** `finally` required `apiClean === true` even when `api` had never been launched, masking the original `pg-init` failure.

## Next Step
Additive Rehearsal-only packet **`W13-R3`** fixes all three defects while preserving every gate, keeping the `768 MiB` Rehearsal floor, and reusing the verified W13 Build read-only (zero rebuild). Supplemental review JSON: [rehearsal-failure-review.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/rehearsal-failure-review.json).
