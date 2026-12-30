# AI Investigation Workspace W13-R2 Rehearsal-Only Review (2026-12-20)

## Status
- **Packet Status:** `ACCEPTED_SOURCE_ONLY` (receipt **INACTIVE**)
- **Packet SHA-256:** `afd9b94f65567a8fce4f9272c4e25455c70a0cb6cadfbfdfcb2d7a02be415811`
- **Packet Path:** [packet.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/packet.json) (`4,363` bytes, `64,793` pins)
- **Run ID:** `investigation-workspace-w13r2-20261220-screen1`
- **Inactive Receipt:** [approval.rehearsal.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/approval.rehearsal.json) (SHA-256 `0b2d93e9f65b1a9990494f0a322438924cf17faca43a398827a3ad857d8d9fe1`, `authorized: false`, `liveModelCallsAuthorized: false`)
- **Feature Status:** AI Investigation remains **INCOMPLETE**; live model calls remain **disabled**.

## Scope & Single Gate Change
`W13-R2` is an additive **Rehearsal-only** packet that reuses the already-verified W13 production Build **read-only** (zero rebuild) and makes one owner-requested gate change:
- **Rehearsal available-RAM floor:** lowered from `2048 MiB` to **`768 MiB`** (parent recorder in `driver.cjs`, host recorder in `backend.cjs`, `check.cjs` preflight/eligibility/memory validation, and `Run-WorkspaceRehearsal.ps1` 3x advisory check).
- Why: after capping WSL2 via `%USERPROFILE%\.wslconfig` (`memory=512MB`), Docker Desktop leaves `~1982 MiB` free RAM on this 8 GiB laptop, which still tripped W13's `2048 MiB` Rehearsal preflight (`attempt unused`).
- All other gates remain intact: `>=4` logical CPUs, AC power `Online`, `500 ms` memory observation interval, `360000 ms` work / `90000 ms` cleanup deadlines, `64 MiB` loopback Redis container with `--pull=never` and exact local digest, fresh isolated PostgreSQL 17 (`sf_iw13r2_fixture`), frozen Win32 Job containment, no retry, and `liveModelCallsAuthorized: false`.

### Critical Fixes Verified in W13-R2
1. **Host memory recorder:** `backend.cjs` replaces frozen `../investigation-integration/memory-r3.cjs` (hardcoded `2048 MiB`) with local `./memory-parent.cjs` configured at `minimumAvailableMiB: S.REHEARSAL_MINIMUM_MIB` (`768`).
2. **Read-only W13 Build binding (`SF_W13_PHASE='build'`):** W13's sealed `source/web/next.config.ts` calls `w13/binding.cjs.assertSnapshot()`. Because W13's `attempt.rehearsal.json` does not exist, `driver.cjs` passes `SF_W13_PHASE: 'build'` when running `next start` against W13's read-only `source/web`, which verifies W13's sealed `approval.build.json` + `attempt.build.json` + `ownership.json`. Offline tests prove `'build'` passes and `'rehearsal'` fails closed.
3. **Zero writes into W13's sealed run directory:** All W13-R2 artifacts (`rehearsal-memory/`, `postgres/`, `browser-temp/`, `ownership.json`, `saved-run-hashes.json`, logs, screenshots) stay strictly inside `docs/audit/ai-investigation-workspace-w13r2-20261220/runs/investigation-workspace-w13r2-20261220-screen1/`. `verifyDerivedBuild()` runs both before and after rehearsal.

## Reused Verified W13 Build (Read-Only, Untouched)
- **W13 Packet SHA-256:** `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- **W13 Run ID:** `investigation-workspace-w13-20261220-screen1`
- **`buildManifestSha256`:** `2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06`
- **`buildEvidenceSha256`:** `54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462`

## Offline Verification Results
| Check | Result | Evidence |
| --- | --- | --- |
| JS Syntax (`node --check`) | `12/12` PASS | [syntax-verification.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/syntax-verification.json) |
| PowerShell AST & Fake Checks | `10/10` PASS | [powershell-tests.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/powershell-tests.json) |
| Offline Policy + Integration Tests | `29/29` PASS | [offline-tests.tap](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/final/offline-tests.tap) |
| Syntax-Valid Deliberate Faults | `14/14` detected | [fault-results-final.json](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/ai-investigation-workspace-w13r2-20261220/final/fault-results-final.json) |
| Review-Only `Run-BrowserRehearsal.ps1` | PASS (`64,793` pins, no preflight/exec) | Verified offline |
| Inactive Receipt Fail-Closed (`--approval rehearsal`) | PASS (exit `2`, `OWNER_AUTHORIZATION_REQUIRED`) | Verified offline |
| `attempt.rehearsal.json` / `runs/` absent | PASS | Confirmed absent |
| W13 Sealed Build Reverification | PASS (`63` files, exact hashes) | `w13/check.cjs --verify-phase build` exit `0` |
| R5 Saved Checks Reverification | PASS (`12/12` checks) | `i2-r5/check.cjs --verify-run` exit `0` |

*Initial failure retained:* The first `fault-check.cjs` run returned `0/14` because `node --test` defaulted to the spec reporter while the detector regex expected TAP `# fail [1-9]`. Fixed by passing `--test-reporter=tap` in `fault-check.cjs`; rerun detected `14/14` syntax-valid faults.

## Additive Files Created (Uncommitted)
- `nest-boilerplate/nest-boilerplate/test/investigation-workspace-w13r2/`: `common.cjs`, `memory-parent.cjs`, `inventory.cjs`, `backend.cjs`, `browser.cjs`, `cleanup.cjs`, `driver.cjs`, `check.cjs`, `policy.test.cjs`, `rehearsal-integration.test.cjs`, `fault-preload.cjs`, `fault-check.cjs`
- `docs/audit/ai-investigation-workspace-w13r2-20261220/`: `Run-WorkspaceRehearsal.ps1`, `Run-BrowserRehearsal.ps1`, `Test-LauncherOffline.ps1`, `control.json`, `packet.json`, `pin-inventory.ndjson`, `approval.rehearsal.json`, `powershell-tests.json`, `syntax-verification.json`, `final/offline-tests.tap`, `final/fault-results-final.json`
- `docs/AI-INVESTIGATION-WORKSPACE-W13R2-REVIEW-2026-12-20.md`

No frozen W1–W13, R5, `bridge-v1`/`v2`, `inventory-memory-v2`, `memory-r3.cjs`, or `web/next.config.ts` files were edited.

## Exact Separate Owner Authorization Required
Reply with the exact statement below to authorize activating ONLY the `W13-R2` Rehearsal receipt (do not run before activation):

> I authorize activating only the W13-R2 Rehearsal receipt for packet afd9b94f65567a8fce4f9272c4e25455c70a0cb6cadfbfdfcb2d7a02be415811, run investigation-workspace-w13r2-20261220-screen1, bound to verified W13 buildManifestSha256 2e1e74b3684c8a80b0663734551ae855fa67221cc81a6dec444e8ceb34324c06 and buildEvidenceSha256 54d79ab32e3eb2a0f9c1fd4a47eef83460f66dd1e8b9073ab6bf32a446bd1462, and exactly one isolated full-workspace browser rehearsal (no rebuild) using temporary PostgreSQL 17, one owned 64 MiB Redis container (exact local digest, no pull), Edge browser, the owner-requested 768 MiB Rehearsal RAM floor (parent and host recorders), 4 CPUs, AC power, 360000 ms budget, cleanup, no retry and live-model-off gates. I understand that failures after the Rehearsal ledger is created consume that attempt.
