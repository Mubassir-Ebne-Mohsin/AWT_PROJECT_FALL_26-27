# Region Lab Confirmatory R1.2.2 Watchdog & Physical Clock Hardening (Source-Only)

- **Date:** 2026-12-28
- **Namespace:** [`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/)
- **Audit directory:** [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/)
- **Overall verdict:** **`PASS — R1.2.2 SOURCE-ONLY CORRECTIONS VERIFIED UNDER ORIGINAL TIMEOUTS`**
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `realEngineInvoked: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · frozen P12 inactive (`authorized: false`, `attemptsAuthorized: 0`, `runs/` and `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Summary

R1.2.2 is an isolated, source-only remediation over the read-only R1.2.1 baseline ([`service-variability-confirmatory-r1-p13-r1.2.1/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/)). Three candidate files changed vs R1.2.1 (`changedFilesVsR121: ["confirmatory.test.mjs", "runner.mjs", "storage-store.mjs"]`); the other seven candidate files are byte-for-byte identical. In addition, `fault-matrix.mjs` was copied and retargeted from R1.2 into the R1.2.2 audit directory so module isolation passes (`checkedFiles: 15`, `violations: []`).

Both independent R1.2.1 review findings were reproduced pre-fix against untouched R1.2.1 ([repro-r1.2.1-findings.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/repro-r1.2.1-findings.json), SHA-256 `1d8510565fac570124605dcba91a39e0e5a7cc9f1b2d1671a1d6f2fc0513c7e0`, `allReproduced: true`), then corrected and verified under every original timeout.

## 2. Before / After Table (Finding A & Finding B)

| Finding | Untouched R1.2.1 (Before) | R1.2.2 (After) | Source Locations |
|---|---|---|---|
| **Finding A — Timeout & Verifier Gate** | `run-r1.2.1-verify.mjs` raised `candRun` timeout to `360,000 ms`, recorded `durationMs: 209,311.07 ms` and `within180s: false`, and still emitted `PASS`. | Restored and strictly enforced `VERIFIER_LIMITS`: `180,000 ms` (`candidate-47`, `watchdog-23`, mutation baseline), `30,000 ms` (syntax), `120,000 ms` (targeted mutant), `256 MiB` old-space, concurrency `1`. `evaluateSuiteResult` checks both `parentElapsedMs` and strict TAP `duration_ms`, rejects timeouts, signals, non-zero exits, skipped/missing/malformed TAP, contradictory timing, and raised policy limits (`360,000 ms`). `candidate-47` ran in **`115,888.18 ms`** parent / **`115,796.56 ms`** TAP (`<= 180,000 ms`); `watchdog-23` ran in **`53,049.64 ms`** parent / **`52,960.75 ms`** TAP (`<= 180,000 ms`). | [`verifier-gate.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/verifier-gate.mjs), [`run-r1.2.2-verify.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/run-r1.2.2-verify.mjs), [`confirmatory.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/confirmatory.test.mjs) (memoized 5 identical `assessConfirmatoryStorageFeasibility(design)` calls on frozen `design`, zero workload/assertion changes) |
| **Finding B — Invalid Physical-Batch Clock Before Dispatch** | After valid `hostProbe()`, all 6 fault cases (`backward_1000`, `negative_-1`, `NaN`, `pos_Infinity`, `neg_Infinity`, `thrown_nowMs`) consumed `attempt.fit-1.json`, left `study.lock.json`, and invoked the sentinel `workerLauncher` **1 time** (`attemptConsumed: true`, `workerCalls: 1`, `status: "FAILED"`). | Hardened `makeMonotonicClock(source)` (finite numeric non-negative non-decreasing `nowMs`, validated `isoNow`, latched `PHYSICAL_CLOCK_INVALID` never cleared, no 300 s offline cap). `runConfirmatoryPhysicalBatch` prepares `receiptSha256` + `startedAt` and calls `clock.nowMs()` before `consumeUnitAttemptAtomic`; `consumeUnitAttemptAtomic` accepts `preCommitCheck` and runs it immediately before `openSync('wx')`; `clock.nowMs()` runs both immediately **before** and **after** every `workerLauncher(unit)`. Pre-consumption faults return `REJECTED_PREFLIGHT`, `attemptConsumed: false`, `workerCalls: 0`, rejected transcript (`wallMs: null`), and release the lock safely. Post-consumption faults preserve the attempt and completed units, block further dispatch, retain `study.lock.json`, and refuse restart/retry. | [`runner.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/runner.mjs#L257-L296), [`runner.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/runner.mjs#L1127-L1354), [`storage-store.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.2/storage-store.mjs#L2050-L2080) |

## 3. Verification Results (Run 3 — Final)

Evidence record: [verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/verification.json) (SHA-256 `58ad38649db262b4d4a027b019ee8abb391e9050b30f2fde9638bb95e8108e12`, `verifiedAt: 2026-12-28T14:08:36.709Z`).

- **Host readiness at start:** `2,064.6 MiB` free / `7,916.1 MiB` total RAM, `12` logical CPUs (`2026-12-28T13:59:30.823Z`).
- **Module isolation:** `ok: true` (`checkedFiles: 15`, `violations: []`).
- **Syntax checks:** **`12/12 PASS`** (all 10 `r1.2.2/*.mjs` files + `verifier-gate.mjs` + `fault-matrix.mjs`, `30,000 ms` timeout).
- **Inherited confirmatory suite (`candidate-r1.2.2.tap`):** **`47/47 PASS`**, `0` fail, `0` cancelled, `0` skipped, `0` todo; `parentElapsedMs: 115,888.184 ms`, `tapDurationMs: 115,796.5583 ms`, `maxTimeoutMs: 180,000 ms`, `policyLimitMs: 180,000 ms`, `withinTimeout: true`, `exitCode: 0`.
- **Watchdog suite (`watchdog-r1.2.2.tap`, `W01`–`W23`):** **`23/23 PASS`**, `0` fail, `0` cancelled, `0` skipped, `0` todo; `parentElapsedMs: 53,049.637 ms`, `tapDurationMs: 52,960.7488 ms`, `maxTimeoutMs: 180,000 ms`, `policyLimitMs: 180,000 ms`, `withinTimeout: true`, `exitCode: 0`.
  - New tests: `W20` (all 6 post-`hostProbe` faults, 3 `isoNow` faults, preflight store fault, `consumeUnitAttemptAtomic` pre-`openSync` fault — all `REJECTED_PREFLIGHT`, `attemptConsumed: false`, `workerCalls: 0`, `wallMs: null`, clean follow-up succeeds), `W21` (pre-first-dispatch, between-unit, inside-worker, one-shot backward latch `5000 -> 1000 -> 9000`, finalization `tx`/`fin`, continuation-grant pre-/post-rename, retry refusal), `W22` (equal timestamps, `1,287,000 ms` physical batch `> 300 s`, non-safe-integer `logicalCpus`), `W23` (fast synthetic verifier-gate tests: `179,999`, `180,000`, `180,001`, R1.2.1 `209,311.07 ms` `47/47` TAP -> `BLOCKED`, parent timeout, `360,000 ms` policy rejection, invalid/contradictory timings, malformed/skipped/incomplete TAP).
- **Behavioral mutation suite (`mutations-run3.json`):** **`39/39 BEHAVIORAL`** (`0` survivors, `0` syntax/timeout/infra failures; baseline `53,131 ms` under `heapMiB: 256`, `concurrency: 1`, `baselineTimeoutMs: 180,000`, `syntaxTimeoutMs: 30,000`, `targetedTimeoutMs: 120,000`).
  - All 31 R1.2.1 mutants + 8 new targeted mutants: `phys-drop-pre-attempt-clock`, `phys-drop-precommit-attempt-clock`, `phys-drop-pre-dispatch-clock`, `phys-drop-post-dispatch-clock`, `phys-accept-invalid-clock-nonfinite`, `phys-clear-clock-fault-latch`, `verifier-bypass-180s-gate`, `verifier-restore-360s-timeout`.

### Preserved Initial Failure Evidence
| Artifact | SHA-256 | Reason Retained |
|---|---|---|
| `watchdog-r1.2.2-run1.tap` | `2a43bdf24b5ee00e4f78246f2c26eb970c1aee43fd18e886c032f3cb3ee34eff` | Run 1: `22/23` (`W20(d)` assigned to frozen `pin.fsOps.mkdirSync`). Fixed by cloning `pin.fsOps`. |
| `verification-run1.json` | `8f2b3a3ffc8eb7405290029a4f9561f3de31d55d65b798b39b598808bcb705f2` | Run 1 verification output (`BLOCKED`, plus `changedFilesVsR121` console-log typo in `run-r1.2.2-verify.mjs`). |
| `mutations.json` | `072128beb929ab8e2bbf2f4dffaf2ccc409bd4263bb2a2068dd67cac9934449c` | Run 1 mutation baseline aborted because `W20(d)` failed. |
| `verification-run2.json` | `a1ce1ffd57e97892b63457321b3e804a6b8925ffedcab019152a30de7379266e` | Run 2: `candidate-47` `47/47` (`121.0 s`), `watchdog-23` `23/23` (`54.8 s`), `mutations-run2.json` `37/39` (`BLOCKED`). |
| `mutations-run2.json` | `e8993757f721c0691fab2ff0c6ee60f4a7a5c18fa1dfe30813849c39fe20acc7` | Run 2: `phys-drop-clock-order` stale needle (`INFRA_OR_WRONG_FAILURE`) + `phys-clear-clock-fault-latch` masked by static `1000` (`SURVIVED`). Fixed via updated needle + one-shot `5000 -> 1000 -> 9000` clock in `W21(d)`. |

## 4. Candidate File Hashes (`service-variability-confirmatory-r1-p13-r1.2.2/`)

| File | SHA-256 | Vs R1.2.1 |
|---|---|---|
| **`confirmatory.test.mjs`** | **`ca4b69aae6102e14109055af9160abc0e42a5ff37f563ae44acb7c1150d7690d`** | **modified** (retargeted `fault-matrix.mjs` + memoized `design` feasibility) |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` | unchanged |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` | unchanged |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | unchanged |
| `parent-watchdog.mjs` | `39003f0505f64115c258c7408468d5602b0ce62df799061ebfd52b563db5ce75` | unchanged |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | unchanged |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | unchanged |
| **`runner.mjs`** | **`601a72c2ece1c0e9a92dfc0fbffa9d5cde017845e86029c15d3325d2aac851ad`** | **modified** (Finding B) |
| **`storage-store.mjs`** | **`7196c994be63f60bf5cdec8cfefd47e9e43482d78854867287fae8b233ccba10`** | **modified** (`preCommitCheck` in `consumeUnitAttemptAtomic`) |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` | unchanged |

## 5. Audit Artifact Hashes (`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.2/`)

| Artifact | SHA-256 |
|---|---|
| `baseline-manifest.json` | `357994cd3a10bba08496ddb8427f9bbb97b13d3f503a64733b612ed27e82e357` |
| `candidate-r1.2.2.tap` | `78ab9e30091208eba6293192c837227c65eeeac3d46796f134bcc4843b5b0eaa` |
| `fault-matrix.mjs` | `2a758bdfb7f70a834964ebecd5eef71f25bba3117d237dc69e34e83c68c2ec48` |
| `fixtures.mjs` | `e9391849512e74eb32c115b3faa36d469a5594a2352039006b8dc47d98f30bed` |
| `mutation-check.mjs` | `9cfbbbed801078693f2d0069fd5377716caddf566a37b7719d4dea477ba648fa` |
| `mutations.json` | `072128beb929ab8e2bbf2f4dffaf2ccc409bd4263bb2a2068dd67cac9934449c` |
| `mutations-run2.json` | `e8993757f721c0691fab2ff0c6ee60f4a7a5c18fa1dfe30813849c39fe20acc7` |
| `mutations-run3.json` | `7660c5f4cf084c0099e734da6e0d6ba4b3245ecc995520cf0d0594814f69ab91` |
| `repro-r1.2.1-findings.json` | `1d8510565fac570124605dcba91a39e0e5a7cc9f1b2d1671a1d6f2fc0513c7e0` |
| `repro-r1.2.1-findings.mjs` | `bc267c8a1a73a062d3395f6dc85f4213eccc42c6c812e4466049b1fd1457b8a4` |
| `run-r1.2.2-verify.mjs` | `5e5113d6f7d619d5303a61384e1f86b250465527d2a253b51bc4c7837a319af6` |
| `verification-run1.json` | `8f2b3a3ffc8eb7405290029a4f9561f3de31d55d65b798b39b598808bcb705f2` |
| `verification-run2.json` | `a1ce1ffd57e97892b63457321b3e804a6b8925ffedcab019152a30de7379266e` |
| `verifier-gate.mjs` | `4b0f2c8d30e60f6ad5db0e57fef23f215b284022df0eec2166ecb0cb18dafdbf` |
| `watchdog-r1.2.2-run1.tap` | `2a43bdf24b5ee00e4f78246f2c26eb970c1aee43fd18e886c032f3cb3ee34eff` |
| `watchdog-r1.2.2.tap` | `81c17350166a78c96171e646c74d9769d2ec8b6e5a6c1e67af9cf59bac912848` |
| `watchdog.test.mjs` | `93539d2db465fa824221e2ff36677529d91320d3049c6f06de837720da753a5f` |
| `verification.json` | `58ad38649db262b4d4a027b019ee8abb391e9050b30f2fde9638bb95e8108e12` |

## 6. Preservation Table (Independently Re-verified vs Inherited)

| Check | Status | Provenance |
|---|---|---|
| R1.2.1 candidate (`10` files) & audit (`11` files) | `r121CandBad: 0`, `r121AudBad: 0` | Independently re-verified before & after |
| R1.2 candidate (`10` files) & verification | `r12Bad: 0`, `r12VerBad: 0` | Independently re-verified before & after |
| R1.1 candidate (`8` files) | `r11Bad: 0` | Independently re-verified before & after |
| Frozen P12 (`a72af3d5...`, `37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent) | `p12Bad: 0`, `badPins: 0`, `badTemplates: 0` | Independently re-verified before & after |
| Archives (`14` archives / `365` files) | `badArchives: 0` | Independently re-verified |
| Protected files (`599`) | `protectedBad: 0` | Independently re-verified |
| External qualified V6 DLL | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (`v6Matches: true`) | Read-only hash check |
| V9 packet pins (`21`) | `v9Bad: 0` | Independently re-verified |
| Follow-up records (`912`) & `attempt.slot-3.json` absent | `912` / `attemptSlot3Absent: true` | Independently re-verified |
| `empirical-analysis.json` | `267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d` (`true`) | Independently re-verified |
| `verify-design.mjs` | `designSha256: a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`, `27/27`, `45/45` | Independently re-executed |
| Earlier historical runs (V6 build/qual, campaign-r2, follow-up screen 912 records) | Inherited | Not re-executed (outside source-only scope) |

## 7. Remaining Limitations & Next Step

- `liveOsEnforcement: UNVERIFIED` — all watchdog, Job Object, and pin tests used synthetic doubles only.
- `liveProducerCompatibility: UNVERIFIED` — no real `simulateRegionalV2` engine call was made.
- Physical execution, native loading, live Windows `OwnedHostTreeV6` port, Windows `CreateFileW` pin provider, receipt activation, and fresh inactive packet generation remain outside this authorization.
- **Next step:** Independent read-only review of R1.2.2 before any separate authorization for live Windows port design or native qualification.
