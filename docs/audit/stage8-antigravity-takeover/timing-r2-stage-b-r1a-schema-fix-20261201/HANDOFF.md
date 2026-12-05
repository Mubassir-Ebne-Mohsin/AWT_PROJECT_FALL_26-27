# Handoff: Narrow Stage B R1a Correction — Raw `remainingPids` Wire-Schema Validation Only

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Addresses:** **R1a only** from `docs/CODEX-R2-R1-TRANSPORT-FIX-REVIEW-2026-12-01.md` (raw `remainingPids` array validation in `Win32JobBrokerClientV3.verifyJob`).
- **Deferred to subsequent sequential checkpoints (NOT modified here):**
  - R2: anchored scheduling & bounded watchdogs (`Phase 1` & `Phase 2`)
  - R3: real Stage B CLI & `Phase 3` fixture wiring
  - R4: `Phase 3` invocation-count accounting & repinned Stage B V3 packet/source-closure
- **Status:** Source-only synthetic checkpoint — **zero compilation, zero native execution, zero receipt activation, zero physical preflight/measurements, zero edits to pinned C# sources or frozen R1/V3/V4 files/ledgers, zero commits or pushes.**
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## Defect Fixed (R1a Only; Zero Edits to Pinned C# Source)

1. **`calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs`** (`3af364c5...` archived R1 baseline -> `1a6974e5b6cc189b79f35e003385f53c564c50de626bc94da8afe777fa83c8f0`):
   - In `verifyJob`, validates `Object.prototype.hasOwnProperty.call(reply, 'remainingPids') && Array.isArray(reply.remainingPids)` on the **original** wire reply **before** deriving `remainingEmpty` and `completeExit`.
   - Missing or malformed `remainingPids` (`missing`, `null`, `string`, `object`, etc.) NEVER fabricate `[]`: they return `ok: false, exited: false, verified: false, remainingPids: null, remainingPidsValid: false, rawRemainingPidsType` (`'missing' | 'null' | 'string' | 'object' | ...`), `reason: 'VERIFY_REMAINING_PIDS_INVALID_SCHEMA'`, and **retain `jobId` in `this.activeJobIds`**.
   - Preserves exact valid C# `HandleVerify` handling (`remainingPids: []` -> `remainingPidsValid: true, rawRemainingPidsType: 'array', remainingPids: [], completeExit: true`, clearing `activeJobIds`), and preserves all existing identity, cutoff, root-exit, descendant-verification, `assignedCount`, `terminateJob`, and `HandleShutdown` checks.
2. **`calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs`** (`429fe375...` archived R1 baseline -> `8e2d8bc2cb7491261c5ac55d2d8468d22c339a05794766f5c363afcfb576f68d`):
   - Preserved all 6 prior tests untouched and added a 7th raw-Buffer wire-level regression test through `Win32JobBrokerClientV3.onStdoutData` (with mid-frame Buffer splits) covering:
     - (a) missing `remainingPids`
     - (b) `remainingPids: null`
     - (c) `remainingPids: "invalid"`
     - (d) `remainingPids: {}`
     - End-to-end `OwnedHostSamplerR2` check proving malformed `remainingPids` yields `sample.valid === false`, `sample.cleanupComplete === false`, and retained `activeJobIds`
     - (e) exact valid C# `remainingPids: []` positive control (`proof.ok === true`, `isVerifiedExitProofR2(proof) === true`, `activeJobIds` cleared, clean shutdown)

## Deliverables & Exact SHA-256 Hashes

| Artifact | SHA-256 | Notes |
|---|---|---|
| Archived R1 baseline `baseline/timing-r2-win32-broker-client-v3.mjs` | `3af364c55cb2de94ab24ca8ec7bc4bed113e96d34b6365723037f2685d0d54aa` | Pre-R1a reviewed transport |
| Archived R1 baseline `baseline/timing-r2-broker-v3-wire-protocol.test.mjs` | `429fe375fdcbc172d956890522a1b2821ab005c66062c27a5ed38ca16e2d4c43` | Pre-R1a reviewed wire suite |
| Archived R1 baseline `baseline/r1-transport-verification-v2.json` | `d7931e626a93e52aa5b563acd3466f2775c7b7d2ad6578f212c6cd622cda4325` | Pre-R1a reviewed audit |
| **Updated** `calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs` | `1a6974e5b6cc189b79f35e003385f53c564c50de626bc94da8afe777fa83c8f0` | R1a raw `remainingPids` array guard |
| **Updated** `calibration/region-lab/test/timing-r2-broker-v3-wire-protocol.test.mjs` | `8e2d8bc2cb7491261c5ac55d2d8468d22c339a05794766f5c363afcfb576f68d` | 7 source-derived raw-Buffer tests (incl. R1a a–e) |
| Unchanged `calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs` | `ee44f613a7b1554af70f7177d9cd2c80eb7411453e74a535f91ea71c04a1b693` | Verified untouched |
| **NEW** `mutant-loader.mjs` | `a0caa73257c9d4a1386fdfb22890e198d85a4153c78a0b53739dedbdaf6da609` | 7 R1+R1a in-memory mutations (`R1M1`–`R1M6` + `R1AM7`) |
| **NEW** `run-r1a-schema-verification.mjs` | `33fdf0a5e928204cc5c1185716c7bb7109e9f2ca158225e35ff255e4eb29edd3` | Exclusive R1a verification runner |
| **NEW exclusive audit** `r1a-schema-verification.json` | `a5a2e8bf9ac94a47fb274962d78aa39c5694dc94cdc3c4d4244d202b9c3c5e77` | **`overallPass: true`** |

## Verification Summary (`r1a-schema-verification.json` `a5a2e8bf...`)

- **ESM syntax (`node --check`):** `3/3` pass.
- **Synthetic tests:** **`37/37` R2 tests PASS** (7 suites, including `7/7` wire-protocol tests) + **`53/53` compatible frozen R1/V4 tests PASS** (4 suites) = **`90/90` PASS**.
- **Runtime mutations (`R1M1`–`R1M6` + `R1AM7`):** **`7/7` caught** (`exitStatus: 1`, `timedOut: false`, `targetMissing: false` on every mutant). Specifically, **`R1AM7_BYPASS_RAW_REMAINING_PIDS_ARRAY_GUARD`** failed cleanly with **`AssertionError`** (`hasAssertionError: true`, `counts: { tests: 7, pass: 6, fail: 1 }`).
- **Deferred CLIs fail closed:** Stage B CLI exits `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`); Stage C CLI exits `2` (`TIMING_R2_PHYSICAL_NOT_AUTHORIZED`).
- **Preservation:** `0` Stage B `.exe` binaries, `0` R2 ledger, `13/13` consumed `screen1` files verified, `44/44` frozen V4 pins (`c857ca48...`), and `18/18` preserved artifact hashes (pinned C# sources `cfbade5b...`/`c1dc900f...`, Stage B V1/V2 packets & audits, prior R1 audits `daf45f62...`/`d7931e62...`, archived R1 baselines, R1 ledger `09f2c813...`, frozen V1/V2 binaries) verified byte-identical.

## Remaining Limitations & Next Step
- Synthetic source-derived wire fixtures establish engineering transport compatibility only, not physical native execution.
- R2 (anchored scheduling / bounded watchdogs) and R3/R4 (real Stage B CLI/Phase 3 fixture wiring, invocation-count accounting, and repinned Stage B V3 packet) remain deferred to subsequent sequential checkpoints after Codex accepts R1/R1a.
