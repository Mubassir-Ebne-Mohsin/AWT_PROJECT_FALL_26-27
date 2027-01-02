# PASS — P13 OFFLINE RECORD-SIZE QUALIFIED FOR THE DECLARED SCHEMA

**Date:** 2026-12-27  
**Candidate Namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/` (isolated from frozen P12)  
**R2 Audit Directory:** `docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/`  
**Evidence JSON:** [`qualification-evidence.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/qualification-evidence.json) (SHA-256 `8d2472d59f1eeb980bed4cf7c7a0a8630e73cf527023f397f4711a577bdcbbd5`)

> **Owner decision recorded separately:** Option C storage policy is **approved only** (single persistent capture copy and schema-based reservations under the unchanged `67,108,864` B / 64 MiB cumulative cap), plus source-only P13 remediation and disposable synthetic offline qualification. Frozen **P12** (`rl-sv-confirmatory-r1-p12`), its approval receipt, 6 continuation templates, and **R1** qualification evidence remain byte-for-byte intact and inactive (`authorized: false`, `attemptsAuthorized: 0`). Live engine wiring, packet creation/activation, execution authorization, predictions, physical workloads, native loading, commits, and pushes remain outside scope.

---

## Five Separate Conclusions

| Dimension | Conclusion | Basis |
|---|---|---|
| **Producer Fit** | **`PASS`** | Pure `adaptConfirmatoryProducerOutcome` enforces strict 8-key finite-number `metrics`, exact 20-key pre-hash / 21-key persisted envelope, allowlisted ASCII `errorCode` (`<= 27` B max allowed; regex `^[A-Z0-9_:-]{1,120}$`), and never fabricates metrics. Enforced max `SUCCESS` = `1,074` B; max `ERROR` = `748` B (`>= 15,310` B margin under `16,384` B). |
| **Writer Enforcement** | **`PASS`** | `writeOfflineRecord` validates 20-key pre-hash + 21-key persisted envelopes and UTF-8 buffer caps (`<= 16,384` B schema, `<= 2,097,152` B engine ceiling), accounts for `recordHash` (`+80` B), reserves `buf.length * 2`, commits atomically with zero `.tmp`/overwrite/lost charge. `clearAdmittedRoleMarker` verifies durable file stat, size, SHA-256, envelope, and `recordHash` before unlinking. |
| **Restart & Admission** | **`PASS`** | `scanAndVerifyPersistedOfflineStore` enforces the exact 21-key envelope, `16,384` B schema cap, and `2 MiB` ceiling on reopen (even with freshly recomputed `recordHash`). `evaluateConfirmatoryPrimary` validates `metrics` both in the early 36-role loop and before scoring. |
| **Final-Marker Accounting** | **`PASS`** | `+512` B (`ADMITTED_MARKER_MAX_BYTES`) lingering final marker is included in `computeExactExecutionOrderScenario`, `computeFailurePathPeakScenario`, and conditionally (`remainingOfflineRecords > 0 ? 512 : 0`) in `verifyAndAdmitRemainingStudyStorage` and `runConfirmatoryOfflineSlot` preflight so zero remaining records never double-charge an existing marker. |
| **Live Producer Compatibility** | **`UNVERIFIED`** | No live `enginePredict` adapter exists. [`run-confirmatory-offline.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs#L25) line 25 still throws `LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT`. Live producer output compatibility cannot be claimed from synthetic qualification alone. |

---

## P12 vs P13 Remediation Table (Issues A–D)

| Issue | P12 Reproduction | P13 Fix (`service-variability-confirmatory-r1-p13/`) | Exact `file:line` | Regression & Mutation IDs | Observed Result | Verdict |
|---|---|---|---|---|---|---|
| **A. Unbounded `metrics` & envelope keys** | P12 accepted extra metric key, extra top-level key, and `NaN` in `p95Ms` (`extraMetricAccepted: true`, `extraTopKeyAccepted: true`, `nanAccepted: true`). | Added strict 8-key finite-number `metrics` validator (`validateConfirmatoryOfflineMetrics`, conservation & `p95 >= p50`) and exact 20/21-key envelope validator (`validateConfirmatoryOfflineRecordEnvelope`) shared across adapter, writer, restart scanner, and evaluator. Also added early primary-record check inside `evaluateConfirmatoryPrimary`'s 36-role loop. | [`contract.mjs:108`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs#L108), [`contract.mjs:189`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs#L189), [`storage-store.mjs:1250`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L1250), [`storage-store.mjs:1897`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L1897), [`evaluator.mjs:88`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/evaluator.mjs#L88), [`evaluator.mjs:146`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/evaluator.mjs#L146) | Test 2; `QM_08`, `QM_09`, `QM_10`, `QM_17` | P13 rejects extra metric (`OFFLINE_METRICS_KEYS_INVALID`), extra top-level key (`OFFLINE_RECORD_KEYS_INVALID`), and `NaN` (`OFFLINE_METRICS_VALUE_INVALID`) across writer, restart scanner (even with recomputed `recordHash`), and evaluator (both empty and populated `physicalCaptures`). | **`PASS`** |
| **B. Unbounded thrown errors & marker clearing** | A 17,000-char thrown exception triggered `OFFLINE_RECORD_SCHEMA_CAP_EXCEEDED:...:17612:16384`, returning `FAILED`, `persistedTotalCount: 0`, `unresolvedInterruptedCount: 1`, `INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED`. | Added `normalizeConfirmatoryErrorCode` (never reads `err.message`, safe against throwing getters/`toString()`, strict allowlist), pure `adaptConfirmatoryProducerOutcome` (never throws or fabricates metrics), and verified `clearAdmittedRoleMarker` (requires durable matching file before unlink). | [`contract.mjs:150`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs#L150), [`contract.mjs:252`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs#L252), [`runner.mjs:1608`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/runner.mjs#L1608), [`runner.mjs:1619`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/runner.mjs#L1619), [`storage-store.mjs:1864`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L1864) | Test 4; `QM_11`, `QM_12`, `QM_13` | P13 persists `ENGINE_EXCEPTION_THROWN` (`secretLeaked: false`), `unresolvedInterruptedCount: 0`, clears marker only after durable verification; invalid producer metrics produce `PRODUCER_METRICS_INVALID` without throwing. | **`PASS`** |
| **C. Missing final `+512` B lingering admitted marker** | P12 preflight admitted `offline-2` at exact cap minus 512 B; `MARKER_EIO` on record 252 hit theoretical peak `67,109,376` B (`+512` B over `67,108,864` B). | Added `ADMITTED_MARKER_MAX_BYTES` (`512` B) to `computeExactExecutionOrderScenario`, `computeFailurePathPeakScenario`, and conditionally (`remainingOfflineRecords > 0 ? ADM : 0`) to `verifyAndAdmitRemainingStudyStorage` and `runConfirmatoryOfflineSlot` preflight. | [`storage-store.mjs:335`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L335), [`storage-store.mjs:379`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L379), [`storage-store.mjs:420`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L420), [`storage-store.mjs:662`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/storage-store.mjs#L662), [`runner.mjs:1531`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/runner.mjs#L1531) | Test 5; `QM_14`, `QM_15`, `QM_16` | P13 rejects `+1` B over cap preflight before consuming an attempt (`STORAGE_REMAINING_STUDY_CAP_EXCEEDED:offline-2:peak=67108865:cap=67108864:shortfall=1`, `engineCalls: 0`), accepts exact `67,108,864` B with `MARKER_EIO` retaining marker inside 64 MiB, and avoids double-charging at `remainingOfflineRecords === 0`. | **`PASS`** |
| **D. Live producer compatibility** | No live `enginePredict` wired in P12. | Pure producer adapter exported and qualified against the declared schema; **no live engine wiring added** (out of scope). | [`contract.mjs:252`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs#L252), [`run-confirmatory-offline.mjs:25`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs#L25) | `p12-vs-p13-repro.json` (`issueD`) | `p13PureAdapterExported: true`, `liveEngineAdapterWired: false`, `liveProducerCompatibility: "UNVERIFIED"`. | **`UNVERIFIED`** |

---

## Proven vs Measured Bytes & Margins (16 Strata / 252 Planned Roles)

- **Design SHA-256:** `a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac` (`offlinePlanHash`: `0ee18105527c34726e8eab1ced6f348d3bf39c129cb61ab651a430047afeca41`).
- **Role breakdown:** `36` primary `fit-4x-pooled` + `144` diagnostic-only 15-seed panel (`180` total) + `36` `fit-1x-seg1` ablation + `36` `fit-2x-seg1-2` ablation = **`252`** unique planned records across **`16`** distinct shape strata.
- **Persisted envelope:** exact **`21`** keys (`20` pre-hash + `recordHash`, `+80` B).
- **Allowed error-code bound:** regex `^[A-Z0-9_:-]{1,120}$`, 13-code allowlist; longest allowed code is **`PRODUCER_INPUT_HASH_INVALID`** (**`27`** bytes).
- **Proven enforced maxima (exact 0-byte delta vs serializer, `.tmp`, and disk):**
  - `provenMaxSuccessBytes`: **`1,074` B** (8-key IEEE-754 worst-case 24-char finite floats on longest role keys `fit-2x-seg1-2`/`fit-4x-pooled`).
  - `maxMeasuredValidSuccessBytes`: **`1,018` B** (realistic extreme valid metrics).
  - `provenMaxErrorBytes`: **`748` B** (`fit-2x-seg1-2`/`fit-4x-pooled` with 27-byte `PRODUCER_INPUT_HASH_INVALID` and max-length `invocationId`).
  - `worstCaseMarginUnder16384`: **`15,310` B** under `16,384` B (`OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes`).
  - Shorter `fit-1x-seg1` strata (`30–31` B role key): `1,070` B max `SUCCESS` / `744` B max `ERROR` (`15,314` B margin).
- **Supporting historical evidence only (non-normative):** 912 retained `followup-r1` records have metrics-only sizes of `144–164` B.
- **Byte-guard boundaries verified (Test 3):** `16,383` B / `16,384` B pass, `16,385` B rejects, `2,097,152` B passes, `2,097,153` B rejects, multibyte UTF-8 (`€`, `😀`) and JSON escapes (`\u0000`, `"`, `\`) measured by UTF-8 `Buffer.length`, not JS char length.

---

## Six-Scenario Storage Peaks & Deltas vs Frozen P12

Unchanged cap: **`67,108,864` B (64 MiB)**.

| Scenario | P12 Std Peak (B) | P13 Std Peak (B) | Std Delta (B) | P12 Worst-Failure Peak (B) | P13 Worst-Failure Peak (B) | Failure Delta (B) | Peak Step (Std / Failure) | Admitted? |
|---|---:|---:|---:|---:|---:|---:|---|---|
| **25/25** | 47,983,679 | **47,984,191** | +512 | 47,983,679 | **47,984,191** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **22/22** | 52,968,419 | **52,968,931** | +512 | 52,968,419 | **52,968,931** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **20/20** | 57,139,295 | **57,139,807** | +512 | 57,139,295 | **57,139,807** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **20/25** | 52,475,424 | **52,475,936** | +512 | 52,475,424 | **52,475,936** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **25/20** | 52,647,550 | **52,648,062** | +512 | 52,647,550 | **52,648,062** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **15/15** | 72,551,561 | **72,551,561** | 0 | 72,682,633 | **72,682,633** | 0 | `heldout/V/0.80/3:capture` / `heldout/V/0.80/3:retained-raw-plus-meta` | **NO (REJECTED)** |

---

## Verification, Original Timeout Compliance & Retained Discovery Runs

- **P13 Confirmatory Suite (`p13-confirmatory.tap`):** **`47/47` PASS**, `0` fail, `0` skipped, **`145,809.18` ms** (`--max-old-space-size=256 --test-concurrency=1`). *(Initial discovery run before obsolete fixture updates had 37/47 pass, 10 expected strict-contract failures in Tests 12, 13, 14, 16, 23, 24, 28, 32, 36, 43.)*
- **R2 Qualification Suite (`qual-r2-tests.tap`):** **`6/6` PASS**, `0` fail, `0` skipped, **`89,644.43` ms** (`< 180,000` ms).
  - Retained [`qual-r2-tests-run1.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/qual-r2-tests-run1.tap) (`99f38948...`): 2/6 pass (`70,666.72` ms) — 4 test-harness bugs fixed (`748` vs `747` B for 27-char `PRODUCER_INPUT_HASH_INVALID`; TDZ on `storeForQuick`; 3 vs 2 persisted records in Test 4; 1 row + `expectedRootCount: 7/8` in Test 6b).
  - Retained [`qual-r2-tests-run2.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/qual-r2-tests-run2.tap) (`e3150453...`): 4/6 pass (`70,039.02` ms) — Test 2 exposed that `evaluateConfirmatoryPrimary` skipped metrics validation when `physicalCaptures` was empty (fixed by hardening `evaluator.mjs:88` + testing both empty and populated `physicalCaptures`), and Test 6b needed the matching post-unlink `lstatSync` `EIO` from `fault-matrix.mjs:1200–1204`.
- **R2 Mutation Suite (`mutations.json`):** **`17/17` `BEHAVIORAL`**, `0` survivors, `0` syntax errors, `0` timeouts, `0` infra errors, `minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 17`.
  - **Original timeouts restored & met:** `baselineTimeoutMs: 180,000` (actual **`88,757` ms**), `syntaxTimeoutMs: 30,000`, `targetedTimeoutMs: 120,000` (max individual mutant ~63 s).
  - Retained [`mutations-run1.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/mutations-run1.json) (`a41666cf...`): 16/17 `BEHAVIORAL` — `QM_12` threw `OFFLINE_METRICS_KEYS_INVALID` from the envelope check instead of returning bounded `ERROR`, so Test 4 classified it as `NON_ASSERTION_FAILURE`; tightened Test 4 with `assert.doesNotThrow` so `QM_12` triggers `ERR_ASSERTION` (`BEHAVIORAL`).
  - Mutants verified: `QM_01`–`QM_07` (R1 byte/temp/meta guards re-run against P13), `QM_08`–`QM_10` & `QM_17` (metrics keys, non-finite coercion, unexpected envelope keys, restart envelope check), `QM_11`–`QM_13` (unbounded error message, producer metrics validation, premature marker clear), `QM_14`–`QM_16` (missing final `+512` B marker in offline slot & remaining study, double-charge at 0 remaining).

---

## Evidence Hashes

### R2 Qualification Artifacts (`docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/`)

| File | SHA-256 |
|---|---|
| `qualification-evidence.json` | `8d2472d59f1eeb980bed4cf7c7a0a8630e73cf527023f397f4711a577bdcbbd5` |
| `pin-map.json` | `4a0ebfd727b4ef5f7aa4001e11e25c6d6cdffdd8d2d55880a9dccf1796c59487` |
| `p12-vs-p13-repro.json` | `b2a30a7bb6cfd3f6ae5ebd7410108df926c6fd3af3ce2d43690961b4aa1ec97b` |
| `byte-model.json` | `fa695b78a188ecf2ae5ba25ab2cd733142d9c518770ae8cad28801c39c3db7ae` |
| `p13-confirmatory.tap` | `8e86b04c9ea4cd90690c4a7ca19d5a535339cdf547a45639d580dca65d81a1e2` |
| `qual-r2-tests.tap` | `439b346d2b3cbeb241a4d6d03ef3977a5ce637eb0567e3b68709b31ef4093dc8` |
| `mutations.json` | `78fcc7be67bb2efb568bad3ce1202d3b55664ebc19bdbea5bda52c313ade6e60` |
| `p12-vs-p13-repro.mjs` | `01eb33c1f69970c1c45ce8af1f406c9d772ff9f1f139ebd5eb4d930adc05cefa` |
| `byte-model.mjs` | `d5393d9ff86da3349bad18a31ec43f61130e6e66feede2fedaa34d7e45c5e5f6` |
| `record-size-qual-r2.test.mjs` | `32d954351b94dd3cf0a249189ff51697c19439a7573cdf1a6ff7ad045a2c3356` |
| `mutation-check.mjs` | `141de3cc7539c20199a728fa83a4fb47658e59cb29d5a8ec1f998afe40af435e` |
| `run-qual-r2.mjs` | `f7bc493701befb2b0486d7622357a28ead68f605dba0602dad109de1688656a8` |
| `qual-r2-tests-run1.tap` (retained) | `99f3894866650d6867ec669da8d510f12babc2fa67ff2451aa5d1cacfcc21605` |
| `qual-r2-tests-run2.tap` (retained) | `e315045361603605ccb1a9da6c91d7fb8dd5843df5a7ff95a0159b69738cd8f8` |
| `mutations-run1.json` (retained) | `a41666cf079ca56e65721f7d760725fffcd8eecf2423873a6fd0bc4c29c5417d` |

### P13 Candidate Sources (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/`)

| File | SHA-256 |
|---|---|
| `contract.mjs` | `eb8cd267bc56bd823e84eb7a02620eca5710af1dc845d4d69d36e2386ded2a02` |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` |
| `storage-store.mjs` | `eb88f0b8653d2426c815b7990e004e2a905fdb95f56eac868b9675abd0361430` |
| `runner.mjs` | `6b3f8e1c0e72615b5ebc8030d33e52d32ac866f520dd69c8081e287934eab3f6` |
| `confirmatory.test.mjs` | `116d697af461bb3c136de742cc335e108593f6be8a27a9f3097e95560e77778a` |

---

## Before / After Frozen P12, R1 & Historical Preservation

- **Frozen P12 & R1 (`beforeFrozen.ok === true`, `afterFrozen.ok === true`):**
  - P12 `packet.json`: `a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c` (match)
  - P12 `approval.confirmatory.json`: `b243cdf479b38ed8dd6e64612e6f41d4511424105d60c375937a1847468e090b` (match)
  - P12 `verification.json`: `6534b2d89a63f2e64091fdc3cc56d46894841fca78b0b0d8884c88c58f03f598` (match)
  - `37/37` distinct pins (`badPins: 0`), `6/6` inactive templates (`badTemplates: 0`), `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent.
  - R1 report (`160d7de757520a1f092de431f92846e9f9698465d3c0ecbf40925f3dfcb80c39`) & R1 evidence (`fee157c1e092576c87bd512ae5d7a451c826f31bb8a525e8705901f1a7970f6b`) unchanged.
- **Historical preservation:**
  - `13/13` archives (`358` files, `0` bad)
  - `599/599` protected files (`0` bad)
  - External qualified V6 DLL: `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (read-only hash match)
  - `21/21` V9 follow-up pins (`0` bad), `912` retained follow-up records, `empirical-analysis.json` (`267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d`), `attempt.slot-3.json` absent
  - `verify-design.mjs`: `27/27` checks pass, `45/45` invalid designs rejected (`design.json` `a242cc97...`)

---

## Single Next Action

Authorize an independent read-only review of the isolated P13 candidate (`service-variability-confirmatory-r1-p13/`) and R2 evidence, followed separately by owner approval to wire and qualify the **live `enginePredict` producer adapter** (plus live parent observer, Windows `FILE_SHARE_READ` pin provider, and fresh inactive P13 execution packet). Do not activate P12 or run predictions without separate authorization.
