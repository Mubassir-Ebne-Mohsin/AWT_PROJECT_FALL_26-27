# Region Lab Confirmatory Runner & Inactive Packet Review R1 (`BLOCKED`)

**Date:** 2026-12-26  
**Packet ID:** `rl-sv-confirmatory-r1-blocked-p1`  
**Packet Status:** **`BLOCKED` (`BLOCKED_STORAGE_FEASIBILITY_UNRESOLVED`)** — unregistered, strictly inactive, **zero execution authority**  
**Flags:** `authorized: false` · `attemptsAuthorized: 0` · `authorizedPhysicalCaptures: 0` · `authorizedProbes: 0` · `authorizedOfflinePredictions: 0` · `runsDirExists: false` · `releaseAccepted: false` · `productionCalibrated: false`

> No live execution, predictions, simulations, physical captures, probes, native compilation/loading, receipt activation, commits, or pushes were performed. **Execution commands are intentionally omitted.**

---

## 1. Why This Packet Is `BLOCKED` (Worst-Case 64-MiB Storage Feasibility)

Using exact measured `campaign-r2` sizes and the unchanged registered `64 MiB` (`67,108,864`-byte) cumulative cap (`assessConfirmatoryStorageFeasibility()` in `storage-store.mjs`):

| Scenario (`26` captures = `~85,458` roots + `252` offline records + `1 MiB` overhead) | Total Bytes | vs `64 MiB` (`67,108,864 B`) |
| --- | ---: | --- |
| Registered worst case (`RULES.maxRowBytes = 2048 B`, dual `collection.json` + `stdout.ndjson`) | `351,255,460 B` (`~335.0 MiB`) | **EXCEEDS** |
| Tight IEEE-754 row upper bound (`384 B/row`, dual copy + `plan` + offline + overhead) | `78,600,692 B` (`~75.0 MiB`) | **EXCEEDS** |
| Tight IEEE-754 single-copy bound (`384 B/row`, no duplicate `stdout.ndjson`) | `45,784,812 B` (`~43.7 MiB`) | Fits (requires policy decision) |
| Typical compact JSON extrapolation **with** `stdout.ndjson` (not a worst-case guarantee) | `60,160,473 B` (`~57.4 MiB`) | Typical estimate only |
| Typical compact JSON extrapolation **without** `stdout.ndjson` | `36,091,916 B` (`~34.4 MiB`) | Typical estimate only |

**Owner review options to resolve the blocker (none applied):**
- **Option A:** Drop duplicate `stdout.ndjson` persistence after verified compact `collection.json` write (brings tight IEEE-754 bound to `~43.7 MiB`, typical `~34.4 MiB`; still requires separate amendment regarding `RULES.maxRowBytes = 2048`).
- **Option B:** Approve an explicit cumulative storage-cap amendment above `64 MiB` for dual-copy retention with worst-case headroom.
- **Option C:** Define a tighter verified `maxRowBytes` + `maxRoots` bound derived from fixed plans so worst-case admission fits inside `64 MiB`.

---

## 2. Runner Architecture & Acceptance Logic

New isolated namespace: `calibration/region-lab/pilots/service-variability-confirmatory-r1/`

| Module | Responsibility |
| --- | --- |
| `contract.mjs` | Pins `CONFIRMATORY_DESIGN_SHA256` (`a242cc97...`), `R2_RULES_SHA256` (`475226cd...`), `QUALIFIED_V6_DLL_SHA256`, `EXPECTED_V6_JOB_LIMITS`, exact registered phase/host/V6/offline/storage limits. |
| `planner.mjs` | Deterministic 26-capture physical plan in exact balanced V2 order (`8` fit + `18` held-out = `5,981,000 ms`) and 252-record unique offline plan (`180` 15-seed panel records **including** the `36` primary 3-seed records + `72` extra `1x/2x` ablation records across `6 × 42` logical batches; zero redispatch or double-counting). |
| `storage-store.mjs` | Compact canonical JSON persistence reusing `assertAncestorChainSafe`, atomic `.tmp` + `fsync` + `rename` with cleanup on error, `wx` single-use attempts with `invocationId`, permanent transcripts reserved for consuming invocation vs `process-evidence/rejected/`, pre-unit worst-case byte reservation, and `assessConfirmatoryStorageFeasibility()`. |
| `pooled-fit.mjs` | Locked `4x` pooled fit (`fit/{C,V}/1..4`) requiring each segment individually `engineeringValid`, `phase === 'fit'`, matching family, and `>= 1,000` eligible samples before pooling; rejects missing/duplicate/cross-family/held-out data; diagnostic `1x/2x` ablation fits. |
| `evaluator.mjs` | Strict primary evaluator (`26/26` engineering-valid, `54/54` Candidate D passes on 3 primary seeds under all 27 unchanged rules, `INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED`, exact `C/M ↔ C/D` parity, distinct `studyComplete` / `confirmatoryNumericalAccepted` / `releaseAccepted: false` / `productionCalibrated: false` / `secondaryDiagnosticsCanOverridePrimary: false`) + non-overriding 252/252 diagnostic & 26-capture `computeTimingResiduals` audit. |
| `runner.mjs` | Preflight validation before attempt consumption, rejected preflight saved under `process-evidence/rejected/`, single-use `wx` attempt consumption, no auto-retry, owner-approved continuation receipts with live synthetic-evidence rejection, `postAckAndExit <= 5,000 ms` + `300 s` wall, host RAM/CPU/AC + V6 `0x2308` / `256 MiB` / `ActiveProcessLimit: 2` / `cleanup <= 30 s` verification, and `estimateStandaloneWorkflow()`. |
| `confirmatory.test.mjs` | Offline `node:test` suite using fake engines, synthetic data, fake clocks, process/FS doubles, and disposable `os.tmpdir()` stores. |

**Standalone 8 GB Windows laptop workflow estimate (`estimateStandaloneWorkflow()`):**
- **Physical captures:** `26` captures grouped into **`5` standalone invocations** (`fit-1`, `fit-2`: ~18.5 min each; `heldout-1`, `heldout-2`, `heldout-3`: ~22.0 min each).
- **Offline predictions:** `252` unique records grouped into **`6` logical batches of `42`**; at the measured `followup-r1` pace (`~310 ms/record`), `~78.1 s` total fits in **`1` nominal standalone invocation** (or **`2` with contingency** if host slowdown exceeds `~2.9×`) vs the `225 s` effective work window (`300 s - 75 s` reserve).
- **Total estimated standalone invocations:** **`6` nominal / `7` with contingency** (clearly distinguishing `26` physical captures, `6` logical offline batches, and `6–7` standalone invocations).

---

## 3. Offline Verification & Retained Initial Failures

- **Phase 1 verifier (`R1-VERIFIER-HARDENING-V3`):** **27 / 27** positive checks PASS (read-only) · **45 / 45** invalid-design regressions REJECTED · **14 / 14** disposable-copy code mutations **`BEHAVIORAL`** (`syntaxOk: true`, `moduleLoaded: true`, `baselinePassed: true`).
- **Phase 2 runner tests (`review.tap`):** **8 / 8 PASS** (`0.62 s`). Retained initial failures:
  - `review-run1.tap`: `sha256File` imported from `service-variability-r2/contract.mjs` instead of `service-variability-followup-r1/contract.mjs`.
  - `review-run2.tap`: `URL.pathname` kept `%20` for spaces on Windows (fixed with `fileURLToPath`).
  - `review-run3.tap`: (a) Test 4 changed 1 `(family, rho, seed)` affecting all 3 replicates (`51/54`, not `53/54`); (b) `assertAncestorChainSafe` called on existing attempt file path instead of its parent directory (fixed in `storage-store.mjs`).
- **Phase 2 runner mutations (`mutations.json`):** `baselinePassed: true`, **10 / 10 `BEHAVIORAL`** detections with exact TAP `detectedBy` lines (`mutations-run1.json` 9/10 retained: `RM_08` was initially masked by `reasons.length === 0`).
- **Launcher (`run-confirmatory-offline.mjs`):** syntax-checked ONLY; **never** executed live; fails closed immediately on `BLOCKED` packet status or inactive receipt.

---

## 4. Exact SHA-256 Values (Verified From Disk)

| Artifact | SHA-256 |
| --- | --- |
| `docs/audit/region-lab-calibration-confirmatory-design-r1/design.json` | `a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac` |
| `docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs` | `75a6d815d027f9abe1e443e7ed74d5597285f2b102e10797a63ec03ff3aeb566` |
| `docs/audit/region-lab-calibration-confirmatory-design-r1/design-checks.json` | `318c4a9ca414eb542e3416bea936abc6cdb71faf8c9d653994aedcf847887e32` |
| `docs/audit/region-lab-calibration-confirmatory-design-r1/mutations.json` | `e8d2c3ce5260c0cf078aa22bccfdff3e2df37c7e5e26eee74e158d9d854274f4` |
| `docs/audit/region-lab-calibration-confirmatory-design-r1/repro-v2-three-verifier-gaps.json` | `54ad575b55730cd157bb44441e9a07baf510a31ec98278b67b845bc6d72bd8f1` |
| `docs/audit/region-lab-calibration-confirmatory-design-r1/archive-r1-v2/manifest.json` | `7c1d9df629175ed7df3cf5185bf05fae2b78384059c785dee121f110cb9e0858` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json` (**23 pinned files**) | `e65f0c915f2ca4cfe3a3f8d40eeac9f1291f9080f2c12239c02bd62dc3029eae` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/approval.confirmatory.json` (INACTIVE) | `c22f04dd15a598f7596a089b6d421d21b2874736afc4c52f661ebbd615c7062b` |
| `continuation.fit-1-to-fit-2.json` (INACTIVE template) | `5a7198a382503c6a6139184f19d51e54191fed1a54e74cf73eb60fa8ec54393a` |
| `continuation.fit-2-to-heldout-1.json` (INACTIVE template) | `03fe8e795f66fa030dbf699a4192b35a6d1bc17ecbb3ab64b4d72f67cdd6d032` |
| `continuation.heldout-1-to-heldout-2.json` (INACTIVE template) | `aeb39086d4abdf073edaf12f8ed674f3384e265e1037a53188b6a1f36f402a90` |
| `continuation.heldout-2-to-heldout-3.json` (INACTIVE template) | `829abfb3a388fbc69acbe106f56506db06dd550ab6d8340bcb2f709dcded98c1` |
| `continuation.heldout-3-to-offline.json` (INACTIVE template) | `819b5b87816e1a64e038a8c7ba560726c42f8fdae2d58fba5c1ea488b1feb192` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/review.tap` | `72c33ec4aa0bf4b5f946fbae204511bc7ccd75adb55fb8cb6d28c5e02772f45f` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations.json` | `25f0f9733c866fe04b0f0c982ac300a88772a4cf869597420e2f370ad24911f9` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/mutations-run1.json` | `ee316aac602a8cfd50a05643c4b3dd07eca1320d7e7b1e6be9dd564238c7473e` |
| `docs/audit/region-lab-calibration-confirmatory-exec-r1/verification.json` | `bdad9e9abe4efb1f5504f0cc234165eef6911a1f7aa83dbb9534bcbdf7b56e47` |

---

## 5. Preservation & Next Review Decision

- **Preservation (`verification.json`):** **599 / 599** protected files · **1 / 1** external qualified V6 DLL · **21 / 21** `v9` packet pins · **6 / 6** Pass 3 helpers · **912** retained records · `empirical-analysis.json` (`267a4f27...`) · `attempt.slot-3.json` absent · confirmatory `runs/` absent.
- **Additional caveat:** `run-confirmatory-offline.mjs` is a fail-closed stub pending resolution of the storage policy decision and separate live-wiring review (physical V6 invocation glue is not wired into the source-only checkpoint).
- **Next review decision:** Owner chooses **Option A**, **B**, or **C** above to resolve worst-case storage feasibility before any live-wiring or packet unblocking can be proposed.
