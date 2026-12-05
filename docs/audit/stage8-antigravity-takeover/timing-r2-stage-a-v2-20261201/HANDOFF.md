# Handoff: `timing-feasibility-r2` Stage A V2 Corrective Checkpoint (R1, R2, R3 Resolved)

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Addresses:** `docs/CODEX-R2-STAGE-A-REVIEW-2026-12-01.md` (R1, R2, R3 blockers + honest Stage A source-closure note)
- **Authorized scope:** Stage A ONLY for exact R2 packet `5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b` (source & synthetic tests only; zero compilation, zero native execution, zero physical preflight/measurements, zero edits to frozen R1/V3/V4 files, prior audits, or ledgers).
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## Preserved Baseline & Updated/New Stage A V2 Artifacts

| Artifact | SHA-256 | Notes |
|---|---|---|
| Archived Stage A v1 `timing-r2-host-sampler.mjs` | `94c21df3...` | Preserved in `timing-r2-stage-a-v2-20261201/baseline/` |
| Archived Stage A v1 `timing-r2-harness.mjs` | `73e0aa54...` | Preserved in `timing-r2-stage-a-v2-20261201/baseline/` |
| Preserved Stage A v1 `stage-a-verification.json` | `626402b6...` | Untouched in `timing-r2-stage-a-20261201/` |
| **Updated** `calibration/region-lab/lib/timing-r2-host-sampler.mjs` | `4c11546ed06ff7aa77c99bbd7dc8d85543fde3bb5bfc0f4b78085b00c53bd4de` | Resolves R1, R2, R3 |
| **Updated** `calibration/region-lab/lib/timing-r2-harness.mjs` | `f9d9a4dd360556f721f909aed54f0b632121455ac90535da50375b911a68663c` | Complete 19-file Stage A transitive source closure |
| **Updated** `calibration/region-lab/test/timing-r2-host-sampler.test.mjs` | `0afca3ebca585528f3fb749ce168f9daa4946a93e937475bdea71203b41ad994` | Existing assertions preserved; positive mocks supply complete fields |
| **NEW** `calibration/region-lab/test/timing-r2-ownership-deadlines.test.mjs` | `02622ec343938361a5a1013d04fd1a2c61170617a0a1f93577ddb091d291988e` | Dedicated R1/R2/R3 counterexample & fake-clock tests |
| **NEW** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v2-20261201/run-stage-a-v2-verification.mjs` | `79f962bd6737432df548b45307fcbb94b072d37f01828612e53f3ba57e64a57b` | Exclusive Stage A v2 verification runner |
| **NEW** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v2-20261201/mutant-loader.mjs` | `6f019dcc424914281b9671582a87e4a34c74cee5dbc362cf9c32b267da93f3df` | 14 in-memory runtime mutations |
| **NEW** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-v2-20261201/stage-a-v2-verification.json` | `665af779808825b212e16793c8acf3072b4eb15f9bd79f3203f9706807cd5ab3` | Fresh verification evidence |
| Stage A 19-file source closure inventory SHA-256 | `1c5f0dbf308f880e797b7ba2a96017b77fe51ca508ff03198a6c1e6fddb73ee4` | Stage A source-only closure (NOT Stage C physical runtime provenance) |

## Blockers Resolved

1. **R1 [P1] Strong exit-proof validation (`isVerifiedExitProofR2` + `cleanupScope`):**
   - Now affirmatively requires `ok === true`, `exited === true`, `verified === true`, `rootExited === true`, `descendantsChecked === true`, `inBudget === true`, `remainingPids.length === 0`, valid `verifiedAt < deadlineAt` when provided, and non-expired cutoff.
   - Missing/negative fields or stale/late proofs record `STALE_EXIT_PROOF`, retain unresolved ownership in `this.scopes`/`this.quarantinedScopes`, and invalidate both `sample` and `close()`.
2. **R2 [P1] Atomic pre-execution handle validation & quarantine rollback (`inspectHandle` + `quarantineScope`):**
   - Affirmatively requires `treeBounded === true`, `preExecutionBound === true`, `survivesWorkerTermination === true`, coherent `role`/`generation`/`containerId`/`identityToken` identity, and non-colliding `scopeId`.
   - Invalid/unbound/colliding handles are never dropped on throw: they are quarantined under a unique quarantine key (`this.quarantinedScopes`), record `OWNED_QUERY_CONTRACT_QUARANTINED`, and undergo forced verified rollback under the shared cutoff. Any failed/unverified quarantine rollback remains permanently in `unresolvedScopeIds` and keeps `close().cleanupComplete === false`.
3. **R3 [P1] Single bounded deadline through launch/stop/completion + immutable shared cleanup cutoff propagation:**
   - Launch is bounded immediately via `DeadlineTimers` (`boundedUntil`) under the original immutable `sampleHostDeadline = callStart + 5000 ms` (clamped by `this.closeDeadline` if closing) with zero reset on resume/completion.
   - `close({ deadlineAt, cleanupDeadlineEpochMs })` locks ONE write-once immutable monotonic cutoff (with explicit `timeOrigin` clock mapping); repeated `close()` calls are idempotent and never renew the window or clear unresolved debt/faults.
   - Every `startOwnedQuery`, `terminateOwnedTree`, and `verifyExited` receives explicit `{ deadlineAt, cleanupDeadlineEpochMs, remainingMs, timeOrigin, now }` options (never `undefined`).
   - Expired-before-receipt `close()` refuses to start new terminate/verify calls and returns `expiredBeforeReceipt: true, cleanupComplete: false`.
   - Late launch resolution after timeout/stop attaches `handleLateLaunch()`, quarantining the late handle (`LATE_LAUNCH_RESOLVED`) and running bounded forced cleanup under the locked shared cutoff without clearing debt or turning `close().cleanupComplete` green.
4. **Honest Stage A inventory scope:**
   - Expanded `TIMING_SOURCE_ALLOWLIST_STAGE_A_R2` to 19 files covering the complete transitive local ESM closure of all Stage A R2 modules while explicitly disclosing that it is Stage A source-only (not complete Stage C physical-runtime provenance, which awaits Stage B binaries/provenance and Stage C integrated worker/collector runtime).

## Fresh Verification (`stage-a-v2-verification.json` `665af779...`)

- **ESM syntax:** `10/10` new `.mjs` files pass `node --check`.
- **New R2 synthetic tests:** **`21/21` PASS** across 5 suites (including all R1/R2/R3 Codex counterexamples, fake-clock hung launch, no-reset completion, early/expired cutoff, late proof, late launch, near-cutoff multi-scope, and idempotent close).
- **Post-consumption compatible frozen R1/V4 tests:** **`53/53` PASS** across 4 suites.
- **Live deferred R2 CLI:** Both `--preflight` and `--measure timing-r2-20261201-screen1` fail closed with exit `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`, `ledgerExists: false`, `attemptConsumed: false`).
- **In-memory runtime mutations:** **`14/14` CAUGHT** (all 7 original + 7 new R1/R2/R3 mutations: `M8` unverified exit proof, `M9` missing root/descendants, `M10` `preExecutionBound=false`, `M11` `survivesWorkerTermination=false`, `M12` unbounded launch, `M13` second `close()` cutoff renewal, `M14` dropped cutoff options on `terminateOwnedTree`).
- **Preservation & zero compilation:** `stageBBinariesExist: false`, `r2LedgerExists: false`, `13/13` consumed `screen1` files, `44/44` frozen V4 pins (`c857ca48...`), and `10/10` pinned preserved hashes (including prior Stage A v1 audit `626402b6...` and archived v1 baselines) verified byte-identical.

## Next Step
Codex reviews this corrected Stage A V2 checkpoint (`665af779...`, 19-file source closure `1c5f0dbf...`). No compilation, native execution, or Stage B approval request is made until Codex accepts Stage A V2.
