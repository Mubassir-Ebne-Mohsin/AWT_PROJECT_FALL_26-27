# AI Investigation Workspace W13-R5 Rehearsal Result (2026-12-20)

## Outcome
- **Status:** `CONSUMED_FAILED_NO_RETRY` (Rehearsal attempt consumed; do not retry `W13-R5`)
- **Packet SHA-256:** `69eae0501b00f86727225716d3a90ca3f8e4fe9d3b048cae3aaa9edd1e459ec4`
- **Run ID:** `investigation-workspace-w13r5-20261220-screen1`
- **Sealed Evidence:** `8/8` sealed file hashes verified intact
- **Reused W13 Build:** Untouched and intact (zero rebuild needed)
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls `0`.

## Breakthrough: PostgreSQL 17 `initdb.exe` **100% SUCCEEDED**
- Moving PostgreSQL 17 out of `OwnedHostTree.cs` completely eliminated the `0xC0000005` crash!
- [pg-init.stdout.log](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/runs/investigation-workspace-w13r5-20261220-screen1/pg-init.stdout.log) ends with: `Success. You can now start the database server using: ...`
- `pg-init.stderr.log`: **0 bytes**.
- RAM at start: `1935.91–2118 MiB` free (`768 MiB` floor).

## Exact Bug That Stopped W13-R5
- PowerShell 5.1 `Start-Process -PassThru` returns **`$null`** for `$proc.ExitCode` when `$proc.Handle` is not cached before calling `$proc.WaitForExit(timeoutMs)` ([pg-init.process.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/runs/investigation-workspace-w13r5-20261220-screen1/pg-init.process.json): `"code": null`).
- `Invoke-PgUtility` treated `$null -ne 0` as failure and threw `PG_UTILITY_FAILED:pg-init:exit=`.

## Fix Verified in W13-R6
- Cache `$null = $proc.Handle` immediately after `Start-Process -PassThru`, call `$proc.WaitForExit()` after timeout wait, and validate `$null -eq $code -or $code -ne 0`.
- Verified offline in PowerShell 5.1 against real `cmd.exe /c echo ok` (`code: 0`) and `cmd.exe /c exit 7` (`PG_UTILITY_FAILED:...:exit=7`).
- Supplemental JSON: [rehearsal-failure-review.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/rehearsal-failure-review.json).
