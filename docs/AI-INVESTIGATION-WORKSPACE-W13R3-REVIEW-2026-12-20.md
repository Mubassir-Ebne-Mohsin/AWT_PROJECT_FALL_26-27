# AI Investigation Workspace W13-R3 Rehearsal-Only Review (2026-12-20)

## Status
- **Packet Status:** `ACCEPTED_SOURCE_ONLY` (receipt **INACTIVE**)
- **Packet SHA-256:** `8c337b8212cbdc634f9005c36b7a50bc8265061c46b2eb64b604b4c58dad0483`
- **Packet Path:** [packet.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/packet.json) (`4,663` bytes, `64,865` pins)
- **Run ID:** `investigation-workspace-w13r3-20261220-screen1`
- **Inactive Receipt:** [approval.rehearsal.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/approval.rehearsal.json) (SHA-256 `82ee7dfa278128828ba06720149e71e540757ed940f6831707b0712cedea5fdf`, `authorized: false`, `liveModelCallsAuthorized: false`)
- **Supersedes:** Consumed `W13-R2` (`afd9b94f65567a8fce4f9272c4e25455c70a0cb6cadfbfdfcb2d7a02be415811`, `47/47` sealed hashes verified; see [W13-R2 Result](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/AI-INVESTIGATION-WORKSPACE-W13R2-RESULT-2026-12-20.md))
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls remain **disabled**.

## Fixes Over W13-R2 (Fixing `initdb.exe` `0xC0000005`)
1. **Case-insensitive Windows env sanitization (`common.cjs`):** `sanitizeEnvObject()` checks `key.toUpperCase()` against uppercase retained keys so Windows mixed-case `ComSpec`, `windir`, and `Path` survive while secrets and preloads (`GEMINI_API_KEY`, `NODE_OPTIONS`, `DATABASE_URL`, `DOCKER_CONTEXT`) are still stripped.
2. **Short space-free `%TEMP%` PostgreSQL cluster + R5 low-memory flags (`common.cjs`, `driver.cjs`, `backend.cjs`, `Run-WorkspaceRehearsal.ps1`):** Matches R5 (where `initdb.exe` passed on this machine) by placing the PG cluster at `%TEMP%\stressforge-investigation-workspace-w13r3-20261220-screen1\data` (with `ownership.json` and `Remove-VerifiedTempCluster` cleanup verification) and starting PostgreSQL with `-c shared_buffers=16MB -c max_connections=8 -c work_mem=1MB -c maintenance_work_mem=16MB` (`initdb.exe` timeout `45000 ms`).
3. **Error-preserving `finally` (`driver.cjs`):** Requires `apiClean === true` only when `api` was actually launched (`(api && !apiClean)`), so early failures before `api` starts are never masked (while `verifyRehearsal` still requires `runtime-cleanup.json.apiClean === true`).

## Reused Verified W13 Build (Read-Only, Zero Rebuild)
- **W13 Packet SHA-256:** `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- **`buildManifestSha256`:** `2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06`
- **`buildEvidenceSha256`:** `54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462`
- **Preserved gates:** `768 MiB` Rehearsal floor (parent + host recorders), `>=4` CPUs, AC power `Online`, `500 ms` interval, `360000 ms` work / `90000 ms` cleanup deadlines, `64 MiB` loopback Redis (`--pull=never`, exact local digest), frozen Win32 Job containment, no retry, `liveModelCallsAuthorized: false`.

## Offline Verification Results
| Check | Result | Evidence |
| --- | --- | --- |
| JS Syntax (`node --check`) | `12/12` PASS | [syntax-verification.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/syntax-verification.json) |
| PowerShell AST & Fake Checks | `12/12` PASS | [powershell-tests.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/powershell-tests.json) |
| Offline Policy + Integration Tests | `31/31` PASS | [offline-tests.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/final/offline-tests.tap) |
| Syntax-Valid Deliberate Faults | `16/16` detected (first try) | [fault-results-final.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r3-20261220/final/fault-results-final.json) |
| Review-Only `Run-BrowserRehearsal.ps1` | PASS (`64,865` pins, no preflight/exec) | Verified offline |
| Inactive Receipt Fail-Closed (`--approval rehearsal`) | PASS (`OWNER_AUTHORIZATION_REQUIRED`) | Verified offline |
| `attempt.rehearsal.json` / `runs/` absent | PASS | Confirmed absent |
| W13-R2 Sealed Run Reverification | PASS (`47/47` sealed hashes) | Verified offline |
| W13 Sealed Build Reverification | PASS (`63` files, exact hashes) | `w13/check.cjs --verify-phase build` exit `0` |
| R5 Saved Checks Reverification | PASS (`12/12` checks) | `i2-r5/check.cjs --verify-run` exit `0` |

## Exact Separate Owner Authorization Required
Reply with the exact statement below to authorize activating ONLY the `W13-R3` Rehearsal receipt (do not run before activation):

> I authorize activating only the W13-R3 Rehearsal receipt for packet 8c337b8212cbdc634f9005c36b7a50bc8265061c46b2eb64b604b4c58dad0483, run investigation-workspace-w13r3-20261220-screen1, bound to verified W13 buildManifestSha256 2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06 and buildEvidenceSha256 54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462, and exactly one isolated full-workspace browser rehearsal (no rebuild) using temporary PostgreSQL 17 in %TEMP% (case-insensitive Windows env sanitization, R5 low-memory PG flags), one owned 64 MiB Redis container (exact local digest, no pull), Edge browser, the owner-requested 768 MiB Rehearsal RAM floor (parent and host recorders), 4 CPUs, AC power, 360000 ms budget, cleanup, no retry and live-model-off gates. I understand that failures after the Rehearsal ledger is created consume that attempt.
