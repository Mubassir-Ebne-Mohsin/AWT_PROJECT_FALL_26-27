# AI Investigation Workspace W13-R6 Rehearsal-Only Review (2026-12-20)

## Status
- **Packet Status:** `ACCEPTED_SOURCE_ONLY` (receipt **INACTIVE**)
- **Packet SHA-256:** `57489aaa5728f63cd7af5b9e262527b11d94cfd1ad839d240759de7e8ab48d48`
- **Packet Path:** [packet.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r6-20261220/packet.json) (`4,677` bytes, `65,042` pins)
- **Run ID:** `investigation-workspace-w13r6-20261220-screen1`
- **Inactive Receipt:** [approval.rehearsal.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r6-20261220/approval.rehearsal.json) (SHA-256 `ffa9926970fce367b2707246a5dd11e544a8ffca120504c98da6ac99b90fd43e`, `authorized: false`, `liveModelCallsAuthorized: false`)
- **Supersedes:** Consumed `W13-R5` (`69eae0501b00f86727225716d3a90ca3f8e4fe9d3b048cae3aaa9edd1e459ec4`, `8/8` sealed hashes verified; see [W13-R5 Result](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/AI-INVESTIGATION-WORKSPACE-W13R5-RESULT-2026-12-20.md))
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls remain **disabled**.

## Surgical Fix Over W13-R5
- `W13-R5`'s PostgreSQL 17 **`initdb.exe` 100% succeeded** outside `OwnedHostTree.cs` (`Success. You can now start the database server`, 0 bytes stderr). It stopped solely on PowerShell 5.1 `Start-Process -PassThru` returning `$null` for `$proc.ExitCode`.
- `W13-R6` fixes `Invoke-PgUtility` in `Run-WorkspaceRehearsal.ps1` by caching `$null=$proc.Handle` before `$proc.WaitForExit($TimeoutSec*1000)`, calling parameterless `$proc.WaitForExit()` afterward, and checking `$null -eq $code -or $code -ne 0`.
- Verified directly in PowerShell 5.1 against the real `Invoke-PgUtility` AST function using `cmd.exe /c echo ok` (`code: 0`) and `cmd.exe /c exit 7` (`PG_UTILITY_FAILED:exit-7:exit=7`).

## Reused Verified W13 Build (Read-Only, Zero Rebuild)
- **W13 Packet SHA-256:** `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- **`buildManifestSha256`:** `2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06`
- **`buildEvidenceSha256`:** `54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462`
- **Preserved gates:** `768 MiB` Rehearsal floor (parent + host recorders), non-Admin guard, host-managed PG 17 outside `OwnedHostTree.cs`, frozen Win32 Job containment for driver/API/Next/Edge, `64 MiB` loopback Redis (`--pull=never`, exact local digest), `>=4` CPUs, AC power `Online`, `360000 ms` work / `90000 ms` cleanup deadlines, no retry, `liveModelCallsAuthorized: false`.

## Offline Verification Results
| Check | Result | Evidence |
| --- | --- | --- |
| JS Syntax (`node --check`) | `12/12` PASS | [syntax-verification.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r6-20261220/syntax-verification.json) |
| PowerShell AST & Real `Invoke-PgUtility` Checks | `16/16` PASS | [powershell-tests.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r6-20261220/powershell-tests.json) |
| Offline Policy + Integration Tests | `33/33` PASS | [offline-tests.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r6-20261220/final/offline-tests.tap) |
| Syntax-Valid Deliberate Faults | `18/18` detected | [fault-results-final.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r6-20261220/final/fault-results-final.json) |
| Review-Only `Run-BrowserRehearsal.ps1` | PASS (`65,042` pins) | Verified offline |
| Inactive Receipt Fail-Closed (`--approval rehearsal`) | PASS (`OWNER_AUTHORIZATION_REQUIRED`) | Verified offline |
| `attempt.rehearsal.json` / `runs/` absent | PASS | Confirmed absent |
| W13-R5 Sealed Run Reverification | PASS (`8/8` sealed hashes) | Verified offline |
| W13 Sealed Build Reverification | PASS (`63` files, exact hashes) | `w13/check.cjs --verify-phase build` exit `0` |
| R5 Saved Checks Reverification | PASS (`12/12` checks) | `i2-r5/check.cjs --verify-run` exit `0` |

*Initial failure retained:* `Test-LauncherOffline.ps1` initially ran `cmd.exe` while `Invoke-PgUtility` was still overridden by the earlier fake stub (fixed by re-loading the real `Invoke-PgUtility` AST before the `cmd.exe` tests; rerun passed `16/16`).

## Exact Separate Owner Authorization Required
Reply with:

> I authorize activating only the W13-R6 Rehearsal receipt for packet 57489aaa5728f63cd7af5b9e262527b11d94cfd1ad839d240759de7e8ab48d48, run investigation-workspace-w13r6-20261220-screen1, bound to verified W13 buildManifestSha256 2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06 and buildEvidenceSha256 54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462, and exactly one isolated full-workspace browser rehearsal (no rebuild) using host-managed PostgreSQL 17 in %TEMP% (PS5 ExitCode Handle fix), owned Win32 Job containment for driver/API/Next/Edge, one owned 64 MiB Redis container (exact local digest, no pull), Edge browser, the owner-requested 768 MiB Rehearsal RAM floor, non-Admin guard, 4 CPUs, AC power, 360000 ms budget, cleanup, no retry and live-model-off gates. I understand that failures after the Rehearsal ledger is created consume that attempt.
