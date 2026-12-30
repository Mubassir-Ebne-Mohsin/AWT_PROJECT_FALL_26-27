# Timing-R2 Stage B V6 Proposed Packet (Source-Only Narrow Cutoff-Clamping Fix)

- **Packet:** [timing-feasibility-r2-stage-b-v6.proposed.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b-v6.proposed.json)
- **Status:** `proposed-not-approved-not-executable` (`stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `r2ConsumptionLedgerMustRemainAbsent: true`)
- **Supersedes:** Stage B V5 ([timing-feasibility-r2-stage-b-v5.proposed.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b-v5.proposed.json), `78ec7084...`), preserving V1–V5 packets/guides/audits, Broker V4 C# (`636018e8...`), Broker V3 C# (`cfbade5b...`), helper C# (`c1dc900f...`), and accepted R1/R1a V3 client (`1a6974e5...`) byte-for-byte.
- **Addresses:** The single `[P2]` immutable-cutoff clamping gap in [CODEX-R2-STAGE-B-V5-REVIEW-2026-12-02.md](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/CODEX-R2-STAGE-B-V5-REVIEW-2026-12-02.md) (`dd207e06...`).

## Narrow Delta from Stage B V5

1. **Immutable Cutoff Clamping in `Win32JobBrokerClientV4.getVerifiedEmergencyJobProof`** ([timing-r2-win32-broker-client-v4.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs), `be0d8e85...`):
   - Requires finite stored `lockedCleanupDeadlineParentMs` AND `lockedCleanupDeadlineEpochMs` alongside `cutoffAcknowledged === true` and `brokerCutoffTicks` (missing/invalid stored cutoff fails closed with `EMERGENCY_CUTOFF_NOT_ACKNOWLEDGED`).
   - Rejects any non-null/non-undefined non-finite caller bound (`EMERGENCY_CUTOFF_INVALID_CALLER_BOUND`).
   - Clamps both receipt-time and verification-time checks to the **earliest** (minimum) of stored monotonic cutoff, stored epoch mapping, and any finite caller-supplied `deadlineAt` / `cleanupDeadlineEpochMs` across both domains. Caller deadlines may shorten, **never extend**, the acknowledged cutoff; late proofs fail closed (`STALE_EMERGENCY_EXIT_PROOF`) and retain `activeJobIds`.
2. **Regression & Mutation Coverage** ([timing-r2-broker-v4-emergency-proof.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs), `90c8665e...`):
   - Added raw-Buffer test `V4-6` exercising BOTH `Win32JobBrokerClientV4.getVerifiedEmergencyJobProof` AND the real CLI verifier wrapper `createBrokerV4EmergencyExitVerifierR2()` across: proof received+verified late with widened caller bounds, proof received before cutoff and verified after with widened bounds, mixed-clock single-field widening and mixed widen+shorten, exact-cutoff rejection, earlier caller bounds shortening the window, missing stored cutoff / non-finite caller bound, and an in-budget positive control.
   - Added targeted runtime mutation `R4M19_CALLER_BOUNDS_WIDEN_LOCKED_EMERGENCY_CUTOFF` restoring caller precedence over min-clamping and caught cleanly via `AssertionError`.
3. **Freshly Pinned V6 Closure**:
   - Exact 33-file Stage B closure `a61e20e3206c5e24122fa6c17f17d297299a0d3ad72b406164e0ed31d5d13a73` (`28` local ESM closure modules, `0` missing), exclusive output directory `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v6-run-20261202/`, all compiler, host, budget, and numerical margin gates unchanged.

## Deferred Scope & Limitations

- Zero compilation, native execution, physical measurements, or receipt activation. Native Windows compilation and execution of Broker V4 remain mandatory after Codex re-review and separate explicit owner Stage B authorization.
- Ungraceful external broker kills before proof emission remain honestly unresolved/inconclusive (`EMERGENCY_PROOF_FRAME_MISSING`).
- Stage C physical 9-cell measurements remain future work, and **Stage 8 remains incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).
