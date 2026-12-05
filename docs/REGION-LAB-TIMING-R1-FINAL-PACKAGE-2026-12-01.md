# Final Exact Timing-Screen Package (Stage 8 Checkpoint 2)

- **Date:** 2026-12-01
- **Status:** `proposed_for_codex_review_and_separate_owner_approval_not_executable`
- **Owner / Preparer:** Antigravity (sole Stage 8 implementation owner)
- **Reviewer:** Codex (Checkpoint 2 review) -> then **Owner** (explicit separate physical measurement authorization)
- **Package JSON:** `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/timing-r1-v4-final-package-20261201.json` (`SHA-256: 2e0636de871083af822ddd546514c7ad0f69e533159eadb2b35fa5dc29439fc1`)
- **Verification Audit:** `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/package-verification.json` (`SHA-256: e9fce868484aa71cccd04bbded009cc90bc04a7395ec18c4ff6bdadc0ac309a9`)
- **Supersedes (without modifying):** historical provisional non-executable draft `docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md` (`db5a3c3d...`) and `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json` (`020c8430...`).

> **Non-Executable Notice:** This package is a reviewable prospective specification (`executable: false`, `isApprovalReceipt: false`, `authorizesPhysicalPreflight: false`, `authorizesMeasurement: false`, `attemptsAuthorized: 0`). It does **not** authorize physical host preflight or the 9-cell screen. Current `calibration/region-lab/approval.timing-feasibility-r1.json` (`c43189f5...`) remains deferred with `attemptsAuthorized: 0, attemptConsumed: false`, and the authoritative consumption ledger is absent.

---

## 1. Frozen Protocol, Broker Binary & Source Provenance

- **Timing protocol:** `calibration/region-lab/timing-feasibility-r1.proposed.json` — `SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`
- **Win32 containment V4 addendum & approval receipt:**
  - Proposal: `calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json` — `4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`
  - Receipt: `calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json` — `c5a8cb1605a04fa6f682b17c99e9d21f32b66776caeb29ae6111f7cebaf24777`
- **Frozen native Win32 Job Object broker (x64, single-build frozen, zero rebuilds):**
  - C# 5 source: `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs` — `145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8`
  - Frozen binary: `calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe` (`42,496 B`) — `3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f` (runtime `--mode=power-query`)
  - Build provenance: `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json` — `ae5ab963ab49461b35532913b132df9cf7899208ed1a7fde44e242b38b0f91c0`
  - Adapter: `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs` — `324ac41dc1625bc7546b327e0e64213020b6b521fbe684ec3353acc7a5fbe233`
- **Final 39-file source inventory (`timingSourcesV4()`):**
  - Count: **39 pinned files**
  - Aggregate hash (`finalSourceInventorySha256`): `8af8ee92bafda94cb7ef09f1967db5aab26c71085a6a29ecb1c66d08a9c43a0b`
  - Includes Checkpoint 1 accepted `timing-r1-integration-v4.mjs` (`2644c7f7...`), `timing-r1-harness-v4.mjs` (`0d23c308...`), `timing-r1-integration-v4-r1-fix.test.mjs` (`9fd019fa...`), all V3 modules/tests, frozen broker source/binary/provenance/tests, and audit runners/loaders (exact per-file hashes in `timing-r1-v4-final-package-20261201.json`).
- **Completed Pre-Measurement Verification & Review Chain:**
  - Isolated native broker V2 tests: `f650c919...` (18 synthetic + 8 native + 7 faults) + positive-budget native shutdown: `7dfcd498...` / `7f85c20d...` (3/3 native checks + 6 faults)
  - Checkpoint 1 R1 fix audit: `f04751af...` (**107/107** synthetic tests, **9/9** AssertionError faults, 3 ESM lint/syntax clean, 64 prior frozen hashes preserved)
  - Codex Checkpoint 1 review: `docs/CODEX-STAGE8-CHECKPOINT1-REVIEW-2026-12-01.md` (`28d1e93e...`) / `review.json` (`143e49b0...`) — **ACCEPTED** (107/107 replay, 9/9 faults, 6 additional identity probes)

---

## 2. Reconciled Integrated Method (Zero Threshold or Schedule Changes)

- **Process topology:** Exactly **1** parent-owned frozen Win32 Job Object broker (`timing-r1-win32-job-broker-v2.exe --mode=power-query`) per preflight or cell; **0** worker-owned brokers.
- **Worker transport:** `timing-r1-resource-worker-v4.mjs` requests fixed `POWER_COMMAND` queries over real `MessageChannel` -> parent `TimingBrokerSessionV4` / `ResourceBrokerProxyV4`. `timing-r1-echo-worker-v3.mjs` is unchanged.
- **Containment & identity:** Two-phase `CREATE_SUSPENDED` launch -> parent `onPreResume` registration -> explicit `resume`; identity-bound rollback unregistration (`existing` & `registeredBinding` matching `containerId`, `pid`, `identityToken` + verified exit proof); pre-launch worker duplicate coordinator scope refusal (`TIMING_R1_RESOURCE_SCOPE`).
- **Deadline & cleanup accounting:** Per-query conservative deadline capping (`boundedResourceDeadlineV4`) separated from single immutable cell cleanup cutoff (`ownedCleanupMs: 5000`); broker exit accounted inside the same `5000 ms` window; cutoff-lock refusal still invokes worker/sampler close & termination while failing cell validity; `outputBudgetExceeded: true` invalidates samples (`TIMING_R1_QUERY_OUTPUT_BUDGET`).
- **Disclosed unchanged non-blocking P3 notes:** (1) `ResourceBrokerProxyV4.terminateContainer/verifyContainerExited` filter `NaN` deadline inputs to `null` (normal `GuardedHostSamplerV3` callers pass finite numbers or `null`); (2) `coordinator.closePorts()` remains a no-op until `session.close()` closes `session.ports`.

---

## 3. Unchanged 9-Cell Matrix, Limits & Analysis

- **Schedule:** `seed = 9103`, `3000 ms` warmup, `10000 ms` observation, `2000 ms` drain per cell, `2000 ms` cooldown between cells -> **`151,000 ms` (151 s)** scheduled work (excluding startup/monitoring/cleanup overhead; `campaignWatchdogMs = 300,000 ms`, `cellWatchdogMs = 60,000 ms`).

| Pos | Cell ID | Mode | RPS | Scheduled Roots | Plan SHA-256 (prefix) |
|---:|---|---|---:|---:|---|
| 1 | `timer-r1-baseline-40-seed9103` | baseline | 40 | 519 | `f7e09ac05e41...` |
| 2 | `timer-r1-monitoring-80-seed9103` | monitoring | 80 | 1063 | `975f249024e1...` |
| 3 | `timer-r1-messaging-220-seed9103` | messaging | 220 | 2819 | `2ed7b784cadf...` |
| 4 | `timer-r1-baseline-80-seed9103` | baseline | 80 | 1063 | `b06faae2369c...` |
| 5 | `timer-r1-monitoring-220-seed9103` | monitoring | 220 | 2819 | `9c5986be16d6...` |
| 6 | `timer-r1-messaging-40-seed9103` | messaging | 40 | 519 | `2655a070bcd7...` |
| 7 | `timer-r1-baseline-220-seed9103` | baseline | 220 | 2819 | `df75a999993b...` |
| 8 | `timer-r1-monitoring-40-seed9103` | monitoring | 40 | 519 | `d881036ddbf0...` |
| 9 | `timer-r1-messaging-80-seed9103` | messaging | 80 | 1063 | `6f37b006ad5e...` |

- **Unchanged Resource & Timing Gates (verbatim from `timing-feasibility-r1.proposed.json`):**
  - Pre-cell RAM: `>= 2048 MiB`; during-run RAM: `>= 1536 MiB`; logical CPUs: `>= 4`; AC power required (never battery; AC loss after readable AC invalidates).
  - Dispatch lateness: `p99 <= 5 ms` (both full and observation `[3000, 13000)` cohorts), `max <= 50 ms`, `0` early sends, `>= 200` observation roots.
  - Shared bounded cleanup: `<= 5000 ms` (workers, parent sampler, active jobs, and broker exit).
  - Classification: any operational/unexecuted cell -> `inconclusive`; otherwise any timing failure -> `timing_not_demonstrated`; all 9 pass -> `timing_screen_passed_on_this_host_once`. Never sets `acceptance`, `productionCalibrated`, or `stage8Complete` true.

---

## 4. Exact Execution & Receipt Activation Contract (Pending Separate Owner Approval)

1. **Codex completes Checkpoint 2 review** of this package (`2e0636de...`).
2. **Owner explicitly authorizes** physical host preflight and exactly **ONE** 9-cell timing screen pinned to package `2e0636de...` and source inventory `8af8ee92...`.
3. **Receipt activation (only after Step 2):** Archive current deferred `calibration/region-lab/approval.timing-feasibility-r1.json` (`c43189f5...`), then record the owner-authorized receipt (`proposalSha256: d8f0cd26...`, `engineering: true`, `measurementExecution: "explicitly_authorized"`, `attemptsAuthorized: 1`, `attemptConsumed: false`, plus exact package/inventory SHA-256).
4. **Standalone preflight:**
   ```powershell
   node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --preflight
   ```
   *(Stop if unchanged gates fail; preflight failure consumes 0 attempts.)*
5. **Single 9-cell physical screen (unique proposed run ID `timing-r1-20261201-screen1`):**
   ```powershell
   node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --measure timing-r1-20261201-screen1
   ```
   *(Consumes the single attempt via exclusive ledger `calibration/region-lab/timing-feasibility-runs/timing-feasibility-r1-attempt-consumed.json` after preflight + registration, before cell 1. No ledger reset, no automatic retry.)*
6. **Saved byte-hash verification:**
   ```powershell
   node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --verify calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1
   ```
7. **Return Checkpoint 3 results to Codex** preserving all executed, failed, partial, and unexecuted cells verbatim.

---

## 5. Package Verification Results & Scope Limits

- Verified by `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/build-and-verify-package.mjs` (`043ab821...`) into `package-verification.json` (`e9fce868...`):
  - **39/39** live `timingSourcesV4()` pins match (`8af8ee92...`); **9/9** deterministic plan hashes match; **64/64** prior frozen hashes + Checkpoint 1 audit (`f04751af...`) + historical draft (`020c8430...`) + deferred receipt (`c43189f5...`) verified unchanged.
  - **6/6** deliberate faulty-package mutations caught with `AssertionError` (self-authorization, tampered source pin, missing source pin, relaxed limits, tampered binary hash, premature Stage 8 completion claim).
  - **Live CLI fail-closed verified:** both `--preflight` and `--measure timing-r1-20261201-screen1` exit `2` with `TIMING_R1_PHYSICAL_NOT_AUTHORIZED`, `allowed: false`, `ledgerExists: false`, `attemptConsumed: false`, `runDirectory: null`.
- **Remaining unverified:** integrated physical worker/broker execution, current host RAM/CPU/AC eligibility, physical host dispatch precision, PostgreSQL diagnostic, model corrections, and Stage 8 acceptance (latest full reported accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**).
