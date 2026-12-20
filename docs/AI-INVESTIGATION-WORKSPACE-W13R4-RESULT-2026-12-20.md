# AI Investigation Workspace W13-R4 Rehearsal Result (2026-12-20)

## Outcome
- **Status:** `CONSUMED_FAILED_NO_RETRY` (Rehearsal attempt consumed; do not retry `W13-R4`)
- **Packet SHA-256:** `7372aa35c56e3b353d1d38bb50b455f88208a74cd0c00826d9a41780838c8b0b`
- **Run ID:** `investigation-workspace-w13r4-20261220-screen1`
- **Sealed Evidence:** `47/47` sealed file hashes verified intact
- **Reused W13 Build:** Untouched and intact (zero rebuild needed)
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls `0`.

## Exact Failure & Definitive Diagnosis
- The new non-Admin PowerShell guard **passed**, proving the shell was **not** elevated (correcting the earlier Admin hypothesis).
- RAM stayed healthy (`1858–2042 MiB` preflight/advisory, `768 MiB` floor).
- `pg-init` (`C:\Program Files\PostgreSQL\17\bin\initdb.exe`, pid `20704`) still exited **`3221225477` (`0xC0000005` — Windows `STATUS_ACCESS_VIOLATION`)** with `0` bytes output ([pg-init.process.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/runs/investigation-workspace-w13r4-20261220-screen1/pg-init.process.json)).
- **Owner's direct PowerShell diagnostic succeeded (`EXIT=0`):** running `initdb.exe -D $env:TEMP\sf-pg-diag\data -U sf_diag -A trust --encoding=UTF8 --no-locale` directly from PowerShell initialized PostgreSQL 17 cleanly in seconds.
- **Conclusion:** On this host, `initdb.exe` crashes specifically when spawned inside `OwnedHostTree.cs` / the sanitized Node child — NOT from the host OS, PostgreSQL install, `%TEMP%` path, or elevation.

## Next Step
Additive Rehearsal-only packet **`W13-R5`** moves PostgreSQL 17 `initdb.exe` and `pg_ctl.exe start/stop` directly into `Run-WorkspaceRehearsal.ps1` (outside `OwnedHostTree.cs`, matching proven R5), while keeping `driver.cjs`, `backend.cjs`, `next start`, and Edge browser under frozen `OwnedHostTree.cs` Win32 Job containment, reusing the verified W13 Build read-only (zero rebuild), and keeping the `768 MiB` floor. Supplemental JSON: [rehearsal-failure-review.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/rehearsal-failure-review.json).
