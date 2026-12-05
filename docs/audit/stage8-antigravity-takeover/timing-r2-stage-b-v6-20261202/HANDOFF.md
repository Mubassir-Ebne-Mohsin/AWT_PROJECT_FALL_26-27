# Stage B V6 Narrow Cutoff-Clamping Fix Handoff

- **Date:** 2026-12-02
- **Owner:** Antigravity (sole Stage 8 implementation owner)
- **Basis:** [CODEX-R2-STAGE-B-V5-REVIEW-2026-12-02.md](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/CODEX-R2-STAGE-B-V5-REVIEW-2026-12-02.md) (`dd207e06...`)
- **Scope:** Strictly **source-only** narrow fix for the single `[P2]` immutable-cutoff clamping gap (`stageBCompilationExecuted: false`, `stageBNativeExecuted: false`, `stageCExecuted: false`, `attemptsAuthorized: 0`, `stage8Complete: false`). Zero compilation, native execution, measurements, receipt activation, commits, or pushes.

## Narrow Correction Implemented

- In [timing-r2-win32-broker-client-v4.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs) (`be0d8e85...`), `Win32JobBrokerClientV4.getVerifiedEmergencyJobProof`:
  - Requires finite acknowledged stored `lockedCleanupDeadlineParentMs` and `lockedCleanupDeadlineEpochMs` alongside `cutoffAcknowledged === true` and `brokerCutoffTicks` (missing/invalid stored cutoff fails closed with `EMERGENCY_CUTOFF_NOT_ACKNOWLEDGED`).
  - Rejects any non-null/non-undefined non-finite caller bound (`EMERGENCY_CUTOFF_INVALID_CALLER_BOUND`).
  - Clamps both receipt-time (`recvAt`) and verification-time (`isCleanupCutoffExpiredR2`) bounds to the **earliest** (minimum) of stored monotonic cutoff, stored epoch mapping, and any finite caller-supplied `deadlineAt` / `cleanupDeadlineEpochMs` across both clock domains. Caller deadlines may shorten, **never extend**, the acknowledged cutoff; late proofs fail closed (`STALE_EMERGENCY_EXIT_PROOF`) and retain `activeJobIds`.
- Added raw-Buffer test `V4-6` in [timing-r2-broker-v4-emergency-proof.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs) (`90c8665e...`) exercising BOTH `client.getVerifiedEmergencyJobProof` AND the real CLI verifier wrapper `createBrokerV4EmergencyExitVerifierR2()` across: late receipt+verify with widened caller bounds, in-budget receipt with late verify under widened bounds, mixed-clock single-field widening and mixed widen+shorten, exact-cutoff rejection, earlier caller bounds shortening the window, missing stored cutoff / non-finite caller bound, and an in-budget positive control.
- Added targeted runtime mutation `R4M19_CALLER_BOUNDS_WIDEN_LOCKED_EMERGENCY_CUTOFF` restoring caller precedence over min-clamping and caught via `AssertionError` (`exitStatus: 1`, `timedOut: false`).

## Changed & New Files (SHA-256)

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs` | `be0d8e857ecc40d4fc4289bae8fe826ffd56d65d1c2d0482daaac159e9bd05d4` |
| `calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs` | `90c8665e2e4ef782ad51248519a35009efca9681d7c1d423b2e0b2b23cb4515e` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v6.proposed.json` (NEW) | `b2873bfe9c860e17e498f67bf3e9a8ab2b774cb0dcba5dcde3205f34ddeda15f` |
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V6-PROPOSAL.md` (NEW) | `c40a7edcaa1d8e7019a0107e37614d5d78a4dcc386bdd619fe0b01d28629afab` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v6-20261202/stage-b-v6-verification.json` (NEW) | `f677c7ab09b04fc651605cb0548aca43102196f80e25bacd4b4de6addb8b36b8` |

## Verification Summary (`stage-b-v6-verification.json` `f677c7ab...`)

- **33-file Stage B V6 closure:** `a61e20e3206c5e24122fa6c17f17d297299a0d3ad72b406164e0ed31d5d13a73` (`28` local ESM closure modules, `0` missing, `packetPinsMatchLive: true`).
- **Syntax checks:** `20/20` R2 `.mjs` files pass `node --check`.
- **Tests:** `60/60` R2 synthetic tests (all `10` suites) + `53/53` compatible frozen R1/V4 tests = **`113/113` pass** (zero initial failures).
- **Mutations:** `19/19` runtime mutations (`R3M1`–`R4M19`, all caught via `AssertionError`, `exitStatus: 1`, `timedOut: false`) + `7/7` Stage B V6 packet mutations (`PM1`–`PM7`) = **`26/26` caught**.
- **Deferred CLIs:** Stage B V6 `--build-and-validate`, Stage C `--preflight`, and Stage C `--measure` all exit `2`.
- **Preservation & isolation:** `0` Stage B `.exe` binaries (`power-status.exe`, `job-broker-v3.exe`, `job-broker-v4.exe`), `0` R2 ledger, `13/13` `screen1` manifest + `report.json` (`076ab7ea...`), `44/44` frozen V4 pins (`c857ca48...`), archived V5 baselines under `timing-r2-stage-b-v6-20261202/baseline/`, and all `24/24` preserved artifacts intact (including Stage B V5 packet `78ec7084...`, V5 guide `5a977cfd...`, V5 audit `ed6afd47...`, Broker V4 C# `636018e8...`, Broker V3 C# `cfbade5b...`, helper C# `c1dc900f...`, accepted V3 client `1a6974e5...`, V1–V4 packets/audits, deferred receipt `9debada6...`).

## Next Step & Limitations

- Return this narrow Stage B V6 checkpoint to **Codex** for re-review before requesting separate explicit owner Stage B build & isolated native validation authorization.
- Native Windows compilation and execution of Broker V4 remain mandatory after Codex re-review and separate owner authorization. Ungraceful external broker kills before proof emission remain honestly unresolved/inconclusive. **Stage 8 remains incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).
