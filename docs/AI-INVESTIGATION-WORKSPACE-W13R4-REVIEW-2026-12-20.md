# AI Investigation Workspace W13-R4 Rehearsal-Only Review (2026-12-20)

## Status
- **Packet Status:** `ACCEPTED_SOURCE_ONLY` (receipt **INACTIVE**)
- **Packet SHA-256:** `7372aa35c56e3b353d1d38bb50b455f88208a74cd0c00826d9a41780838c8b0b`
- **Packet Path:** [packet.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/packet.json) (`4,708` bytes, `64,937` pins)
- **Run ID:** `investigation-workspace-w13r4-20261220-screen1`
- **Inactive Receipt:** [approval.rehearsal.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/approval.rehearsal.json) (SHA-256 `70231340898e9accf9ffadd8f1519401faa371e904387a10edab63545fa0b78b`, `authorized: false`, `liveModelCallsAuthorized: false`)
- **Supersedes:** Consumed `W13-R3` (`8c337b8212cbdc634f9005c36b7a50bc8265061c46b2eb64b604b4c58dad0483`, `47/47` sealed hashes verified; see [W13-R3 Result](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/AI-INVESTIGATION-WORKSPACE-W13R3-RESULT-2026-12-20.md))
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls remain **disabled**.

## Change Over W13-R3
- **Pre-consumption non-Administrator PowerShell guard (`Run-WorkspaceRehearsal.ps1`):** Immediately after the review-only guard (and before `--approval`, `--preflight`, `Initialize-HostTreeFactory`, or `--consume`), rejects elevated Administrator shells with `ELEVATED_ADMIN_SHELL_FORBIDDEN_ATTEMPT_UNUSED` so PostgreSQL 17 `initdb.exe` can never crash with `0xC0000005` and waste an attempt.
- **Retained fixes:** Case-insensitive Windows env sanitization (`ComSpec`, `windir`, `Path`, `SystemRoot`), short space-free `%TEMP%` PostgreSQL cluster + `Remove-VerifiedTempCluster`, R5 low-memory PG flags (`shared_buffers=16MB`, `max_connections=8`, `work_mem=1MB`, `maintenance_work_mem=16MB`), error-preserving `finally`, and `SF_W13_PHASE: 'build'` for W13's read-only `source/web`.

## Reused Verified W13 Build (Read-Only, Zero Rebuild)
- **W13 Packet SHA-256:** `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- **`buildManifestSha256`:** `2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06`
- **`buildEvidenceSha256`:** `54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462`
- **Preserved gates:** `768 MiB` Rehearsal floor (parent + host recorders), `>=4` CPUs, AC power `Online`, `500 ms` interval, `360000 ms` work / `90000 ms` cleanup deadlines, `64 MiB` loopback Redis (`--pull=never`, exact local digest), frozen Win32 Job containment, no retry, `liveModelCallsAuthorized: false`.

## Offline Verification Results (First-Try Pass)
| Check | Result | Evidence |
| --- | --- | --- |
| JS Syntax (`node --check`) | `12/12` PASS | [syntax-verification.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/syntax-verification.json) |
| PowerShell AST & Fake Checks | `13/13` PASS | [powershell-tests.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/powershell-tests.json) |
| Offline Policy + Integration Tests | `32/32` PASS | [offline-tests.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/final/offline-tests.tap) |
| Syntax-Valid Deliberate Faults | `17/17` detected | [fault-results-final.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r4-20261220/final/fault-results-final.json) |
| Review-Only `Run-BrowserRehearsal.ps1` | PASS (`64,937` pins) | Verified offline |
| Inactive Receipt Fail-Closed (`--approval rehearsal`) | PASS (`OWNER_AUTHORIZATION_REQUIRED`) | Verified offline |
| `attempt.rehearsal.json` / `runs/` absent | PASS | Confirmed absent |
| W13-R3 Sealed Run Reverification | PASS (`47/47` sealed hashes) | Verified offline |
| W13 Sealed Build Reverification | PASS (`63` files, exact hashes) | `w13/check.cjs --verify-phase build` exit `0` |
| R5 Saved Checks Reverification | PASS (`12/12` checks) | `i2-r5/check.cjs --verify-run` exit `0` |

## Important Execution Requirement
Run `W13-R4` in a **regular (non-Administrator) PowerShell** window (e.g., `PS C:\Users\mubas>`, **NOT** "Run as Administrator"). If opened elevated, the new guard rejects safely with `ELEVATED_ADMIN_SHELL_FORBIDDEN_ATTEMPT_UNUSED` without consuming the attempt.

## Exact Separate Owner Authorization Required
Reply with:

> I authorize activating only the W13-R4 Rehearsal receipt for packet 7372aa35c56e3b353d1d38bb50b455f88208a74cd0c00826d9a41780838c8b0b, run investigation-workspace-w13r4-20261220-screen1, bound to verified W13 buildManifestSha256 2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06 and buildEvidenceSha256 54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462, and exactly one isolated full-workspace browser rehearsal (no rebuild) run from a normal (non-Administrator) PowerShell window using temporary PostgreSQL 17 in %TEMP%, one owned 64 MiB Redis container (exact local digest, no pull), Edge browser, the owner-requested 768 MiB Rehearsal RAM floor, 4 CPUs, AC power, 360000 ms budget, cleanup, no retry and live-model-off gates. I understand that failures after the Rehearsal ledger is created consume that attempt.
