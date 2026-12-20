# AI Investigation Workspace W13-R5 Rehearsal-Only Review (2026-12-20)

## Status
- **Packet Status:** `ACCEPTED_SOURCE_ONLY` (receipt **INACTIVE**)
- **Packet SHA-256:** `69eae0501b00f86727225716d3a90ca3f8e4fe9d3b048cae3aaa9edd1e459ec4`
- **Packet Path:** [packet.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/packet.json) (`4,745` bytes, `65,009` pins)
- **Run ID:** `investigation-workspace-w13r5-20261220-screen1`
- **Inactive Receipt:** [approval.rehearsal.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/approval.rehearsal.json) (SHA-256 `ffaa2995ae363880afc28f864c25a95fc197b6f6a5506af90f01ee9bc0ac852d`, `authorized: false`, `liveModelCallsAuthorized: false`)
- **Supersedes:** Consumed `W13-R4` (`7372aa35c56e3b353d1d38bb50b455f88208a74cd0c00826d9a41780838c8b0b`, `47/47` sealed hashes verified; see [W13-R4 Result](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/AI-INVESTIGATION-WORKSPACE-W13R4-RESULT-2026-12-20.md))
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls remain **disabled**.

## Change Over W13-R4 (Matches Proven R5 PostgreSQL Lifecycle)
- **Host-managed PostgreSQL 17 outside `OwnedHostTree.cs`:** `Run-WorkspaceRehearsal.ps1` now runs `initdb.exe` (`45s` timeout) and `pg_ctl.exe start/stop` (`25s`/`20s` timeouts, R5 low-memory flags) directly from PowerShell via `Invoke-PgUtility` (`Start-Process` with file-redirected logs and PID wait — avoiding `OwnedHostTree.cs` where `initdb.exe` crashed `0xC0000005` and avoiding pipe-EOF hangs).
- **Guaranteed cleanup & proof:** `finally` stops PostgreSQL cleanly, verifies `postmaster.pid` is absent, writes `pg-stop-host.json`, runs `external-cleanup` (Redis absence), and removes both `browser-temp` and the owned `%TEMP%` PG cluster via `Remove-VerifiedTempCluster`.
- **Containment preserved:** `driver.cjs`, `backend.cjs`, `next start`, and Edge browser remain inside frozen `OwnedHostTree.cs` Win32 Job containment; `driver.cjs` verifies `postgres-intent.json` and `postmaster.pid` before starting Redis/API/Next/Edge. `check.cjs.verifyRehearsal()` enforces `pg-stop-host.json` (`pgStopped === true`, `postmasterPidAbsent === true`).

## Reused Verified W13 Build (Read-Only, Zero Rebuild)
- **W13 Packet SHA-256:** `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- **`buildManifestSha256`:** `2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06`
- **`buildEvidenceSha256`:** `54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462`
- **Preserved gates:** `768 MiB` Rehearsal floor (parent + host recorders), non-Admin guard, case-insensitive Windows env sanitization, `>=4` CPUs, AC power `Online`, `500 ms` interval, `360000 ms` work / `90000 ms` cleanup deadlines, `64 MiB` loopback Redis (`--pull=never`, exact local digest), no retry, `liveModelCallsAuthorized: false`.

## Offline Verification Results
| Check | Result | Evidence |
| --- | --- | --- |
| JS Syntax (`node --check`) | `12/12` PASS | [syntax-verification.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/syntax-verification.json) |
| PowerShell AST & Fake Checks | `14/14` PASS | [powershell-tests.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/powershell-tests.json) |
| Offline Policy + Integration Tests | `33/33` PASS | [offline-tests.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/final/offline-tests.tap) |
| Syntax-Valid Deliberate Faults | `18/18` detected | [fault-results-final.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r5-20261220/final/fault-results-final.json) |
| Review-Only `Run-BrowserRehearsal.ps1` | PASS (`65,009` pins) | Verified offline |
| Inactive Receipt Fail-Closed (`--approval rehearsal`) | PASS (`OWNER_AUTHORIZATION_REQUIRED`) | Verified offline |
| `attempt.rehearsal.json` / `runs/` absent | PASS | Confirmed absent |
| W13-R4 Sealed Run Reverification | PASS (`47/47` sealed hashes) | Verified offline |
| W13 Sealed Build Reverification | PASS (`63` files, exact hashes) | `w13/check.cjs --verify-phase build` exit `0` |
| R5 Saved Checks Reverification | PASS (`12/12` checks) | `i2-r5/check.cjs --verify-run` exit `0` |

*Initial failures retained:* (1) `Run-WorkspaceRehearsal.ps1` line 47 had an extra escaped quote in `Quote-Argument` (fixed before verification); (2) `Test-LauncherOffline.ps1` wrote fake `postgres-intent.json` to nonexistent `C:\fake\owned` (fixed to use a throwaway temp dir cleaned in `finally`); (3) initial `fault-check.cjs` detected `17/18` because `pgStopProofRemoved` lacked a direct regression test on `verifyRehearsal()` (added test; rerun detected `18/18`).

## Exact Separate Owner Authorization Required
Reply with:

> I authorize activating only the W13-R5 Rehearsal receipt for packet 69eae0501b00f86727225716d3a90ca3f8e4fe9d3b048cae3aaa9edd1e459ec4, run investigation-workspace-w13r5-20261220-screen1, bound to verified W13 buildManifestSha256 2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06 and buildEvidenceSha256 54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462, and exactly one isolated full-workspace browser rehearsal (no rebuild) using host-managed PostgreSQL 17 in %TEMP% (outside OwnedHostTree.cs, matching R5), owned Win32 Job containment for driver/API/Next/Edge, one owned 64 MiB Redis container (exact local digest, no pull), Edge browser, the owner-requested 768 MiB Rehearsal RAM floor, non-Admin guard, 4 CPUs, AC power, 360000 ms budget, cleanup, no retry and live-model-off gates. I understand that failures after the Rehearsal ledger is created consume that attempt.
