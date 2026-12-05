# Final Exact Timing-Screen Package V2 (Stage 8 Checkpoint 2 Revision)

- **Date:** 2026-12-01
- **Status:** `proposed_for_codex_review_and_separate_owner_approval_not_executable`
- **Owner / Preparer:** Antigravity (sole Stage 8 implementation owner)
- **Reviewer:** Codex (Checkpoint 2 re-review) -> then **Owner** (explicit separate physical measurement authorization)
- **Refreshed Package JSON (V2):** `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json` (`SHA-256: d2593b14c725e3d8fc1cd803bcc056d27504728bfb72bb382a3d12024b388d29`)
- **Fresh Verification Audit:** `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/verification-v3.json` (`SHA-256: 956b3cb1f44aa143e140492999f4ac46a4c8d9af2da11461238327cc3724628a`)
- **Supersedes (without modifying):**
  - Reviewed V1 package `docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/timing-r1-v4-final-package-20261201.json` (`2e0636de...`) and `docs/REGION-LAB-TIMING-R1-FINAL-PACKAGE-2026-12-01.md` (`da48b9f7...`)
  - Historical provisional draft `docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-measurement-draft-20261201.json` (`020c8430...`) and `docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md` (`db5a3c3d...`)

> **Non-Executable Notice:** This package is a reviewable prospective specification (`executable: false`, `isApprovalReceipt: false`, `authorizesPhysicalPreflight: false`, `authorizesMeasurement: false`, `attemptsAuthorized: 0`). It does **not** authorize physical host preflight or the 9-cell screen. Current `calibration/region-lab/approval.timing-feasibility-r1.json` (`c43189f5...`) remains deferred (`attemptsAuthorized: 0`, `attemptConsumed: false`), and the authoritative consumption ledger is absent.

---

## 1. Resolution of Codex Checkpoint 2 Blocker (`docs/CODEX-STAGE8-CHECKPOINT2-REVIEW-2026-12-01.md`)

Added runtime pre-native binding verification in `calibration/region-lab/lib/timing-r1-package-binding-v4.mjs` (`c2243486...`), wired directly into `physicalPreflightV4` and `runTimingCampaignV4` in `calibration/region-lab/lib/timing-r1-harness-v4.mjs` (`214fe076...`) **before** `new TimingBrokerSessionV4(...)`, `broker.start()`, directory creation, or ledger writes:

1. **Activation-receipt schema enforcement:** Requires exact `packageFile` (relative, inside repo, no traversal), `packageSha256` (exact match against disk bytes), `finalSourceInventorySha256`, `approvedRunId` (`/^timing-r1-[a-z0-9-]{1,50}$/`), and `containmentProposalSha256` alongside base `authorization(receipt, { physical: true })` and `assertWin32ContainmentV4Approval(...)`.
2. **Package-to-disk cryptographic binding:** Parses the approved package JSON and verifies:
   - `pkg.format`, `pkg.proposedRunId === receipt.approvedRunId`, protocol SHA (`d8f0cd26...`), containment V4 proposal/receipt SHAs (`4f616fd8...` / `c5a8cb16...`);
   - Complete **44-file** `finalSourcePins` matching live `timingSourcesV4()` file-by-file AND aggregate `finalSourceInventorySha256` (`c857ca48...`) matching both package and receipt;
   - Frozen broker binary (`3981d195...`), C# source (`145b476f...`), and build provenance (`ae5ab963...`);
   - Exact unchanged schedule (`seed 9103`, `151,000 ms`), all 9 deterministic plan hashes/root counts, unchanged `limits`, and unchanged `analysis`.
3. **Run ID & pre-start authoritative ledger / run directory conflict checks:**
   - Enforces `runId === receipt.approvedRunId === pkg.proposedRunId` before `broker.start()`.
   - Before registration/ledger creation (and on standalone `--preflight`), rejects any existing readable ledger, corrupt/unreadable ledger (`TIMING_R1_ATTEMPT_ALREADY_CONSUMED`), or conflicting run directory (`TIMING_R1_RUN_ALREADY_EXISTS`) before `broker.start()`.
   - Once `registration.json` is written for the active run, per-cell `preflight` re-verifies the entire package/source/run binding and permits **only** this exact `runId`'s readable ledger (`ledgerRunId === runId && !priorAttemptConsumed`).
   - `runTimingCampaignV4` also binds `auditSha256` to `binding.packageSha256` and stamps `approvedPackageSha256`, `approvedSourceInventorySha256`, and `approvedRunId` into `registration.json` / `report.json`.

---

## 2. Frozen Provenance & 44-File Source Inventory

- **Timing protocol:** `calibration/region-lab/timing-feasibility-r1.proposed.json` — `d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`
- **Win32 containment V4 proposal / receipt:** `4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3` / `c5a8cb1605a04fa6f682b17c99e9d21f32b66776caeb29ae6111f7cebaf24777`
- **Frozen Win32 broker binary (`42,496 B`, x64, `--mode=power-query`):** `3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f` (source `145b476f...`, provenance `ae5ab963...`, adapter `324ac41d...`)
- **Final 44-file `timingSourcesV4()` inventory:**
  - `finalSourcePinCount`: **44**
  - `finalSourceInventorySha256`: `c857ca480852f9d2852d57e82792db9c163f9f17e6fcd707921dfd4743182c75`
  - Unchanged Checkpoint 1 runtime files: `timing-r1-integration-v4.mjs` (`2644c7f7...`), `timing-feasibility-v4.mjs` (`809095c9...`), `timing-r1-resource-worker-v4.mjs` (`00632dbe...`).
  - Added/updated for Checkpoint 2 pre-native binding: `timing-r1-package-binding-v4.mjs` (`c2243486...`), `timing-r1-harness-v4.mjs` (`214fe076...`), `timing-r1-package-binding-v4.test.mjs` (`16f750cc...`), `build-v2-package.mjs` (`30fb8d5f...`), `run-checkpoint2-v2-checks.cjs` (`2449ee08...`), `mutant-loader.mjs` (`f553d563...`).

---

## 3. Unchanged 9-Cell Matrix, Limits & Accurate Power Policy

- **Schedule:** `seed = 9103`, `3000 ms` warmup, `10000 ms` observation, `2000 ms` drain per cell, `2000 ms` cooldown between cells -> **`151,000 ms` (151 s)** scheduled work (`campaignWatchdogMs = 300,000 ms`, `cellWatchdogMs = 60,000 ms`). All 9 deterministic plan hashes (`f7e09ac0...` through `6f37b006...`) match `makePlans()` verbatim.
- **Unchanged Resource & Power Gates (verbatim from `timing-feasibility-r1.proposed.json` `commonMonitoring.power` & `resourceGate`):**
  - Pre-cell RAM: `>= 2048 MiB`; during-run RAM: `>= 1536 MiB`; logical CPUs: `>= 4`.
  - **Power policy (clarified verbatim):** Battery (`acPower === false`) fails immediately; AC loss after previously readable AC (`preflightPower === true && acPower !== true`) fails immediately; initially unknown power (`acPower === null`) is allowed and explicitly marked `powerUnverified: true` (the protocol's unknown-power policy is unchanged).
- **Unchanged Timing & Cleanup Gates:**
  - `p99 <= 5 ms` (both full and observation `[3000, 13000)` cohorts), `max <= 50 ms`, `0` early sends, `>= 200` observation roots, shared bounded cleanup `<= 5000 ms` (workers, parent sampler, active jobs, and broker exit).
  - Never sets `acceptance`, `productionCalibrated`, or `stage8Complete` true.

---

## 4. Exact Activation Receipt Schema & Execution Sequence (Pending Separate Owner Approval)

Only **after** Codex accepts Checkpoint 2 V2 and the **Owner explicitly authorizes** physical preflight and exactly ONE 9-cell screen:

1. Archive current deferred `calibration/region-lab/approval.timing-feasibility-r1.json` (`c43189f5...`).
2. Record the owner-authorized activation receipt with these exact required fields:
   ```json
   {
     "proposalSha256": "d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a",
     "engineering": true,
     "measurementExecution": "explicitly_authorized",
     "attemptsAuthorized": 1,
     "attemptConsumed": false,
     "packageFile": "docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json",
     "packageSha256": "d2593b14c725e3d8fc1cd803bcc056d27504728bfb72bb382a3d12024b388d29",
     "finalSourceInventorySha256": "c857ca480852f9d2852d57e82792db9c163f9f17e6fcd707921dfd4743182c75",
     "approvedRunId": "timing-r1-20261201-screen1",
     "containmentProposalSha256": "4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3"
   }
   ```
3. Run standalone preflight:
   ```powershell
   node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --preflight
   ```
4. If preflight passes, run the single 9-cell screen:
   ```powershell
   node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --measure timing-r1-20261201-screen1
   ```
5. Verify saved byte hashes:
   ```powershell
   node --max-old-space-size=192 calibration/region-lab/timing-feasibility-v4.mjs --verify calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1
   ```

---

## 5. Verification Summary (`verification-v3.json`, Synthetic Only)

- **115/115 synthetic tests pass** across 8 suites (`core` 16, `host-sampler` 18, `harness-v3` 24, `win32-broker-v2` 18, `integration-v4` 14, `integration-v4-correction` 12, `integration-v4-r1-fix` 5, NEW `package-binding-v4` 8) — including zero-native `Win32JobBrokerClientV2.prototype.start` positive-path sentinel and Codex's exact counterexample rejected with `brokerStartCalls === 0`.
- **6/6 runtime binding AssertionError mutations caught** (harness guard bypassed, package SHA bypassed, per-file source pin bypassed, `approvedRunId` bypassed, pre-start ledger conflict bypassed, `unchangedLimits` bypassed).
- **4/4 new/changed ESM files syntax & scoped ESLint clean** (`0` errors).
- **Live CLI fail-closed verified:** `--preflight` and `--measure timing-r1-20261201-screen1` both exit `2` with `TIMING_R1_PHYSICAL_NOT_AUTHORIZED`, `ledgerExists: false`, `attemptConsumed: false`, `runDirectory: null`.
- **Preservation:** 64 prior frozen hashes + 12 historical artifacts (preserved v1 package `2e0636de...`, v1 audit `e9fce868...`, v1 guide `da48b9f7...`, draft `020c8430...`, Checkpoint 1 audit `f04751af...`, Codex reviews, pre-edit baselines, deferred receipt `c43189f5...`) verified unchanged.
- **Stage 8 remains incomplete** (latest full reported accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**).
