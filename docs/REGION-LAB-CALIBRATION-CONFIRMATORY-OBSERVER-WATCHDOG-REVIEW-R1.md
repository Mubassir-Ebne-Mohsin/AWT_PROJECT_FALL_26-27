# BLOCKED — REPRODUCIBLE DEADLINE OR CLEANUP DEFECT

**Review:** Region Lab Confirmatory Parent Observer & Watchdog Review (R1 — 45,000 ms Engine Deadline & Non-Returning Synchronous Call Audit)  
**Date:** 2026-12-28  
**Candidate Reviewed (read-only):** [`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/)  
**Frozen P12 Packet (read-only, inactive):** [`docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/packet.json) (`a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`)  
**Evidence Package:** [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/review-evidence.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/review-evidence.json) (`de344098a1829155bd549d690f122ed6be6a7ac6887b2144c00858624aee05af`)  
**Execution Scope:** Offline synthetic test doubles and read-only source/hash inspection only (`realEngineInvoked: false`, `realProcessesSpawned: false`, `jobObjectsCreated: false`). No candidate, production, frozen P12, prior audit, or Stage 8/9 files were edited.

---

## 1. Verdict Summary

| Dimension | Verdict | Basis |
|---|---|---|
| **Clock independence** | **`BLOCKED`** | P13 R1.1 `engine-adapter.mjs` and `runner.mjs` share one in-process clock; `runner.mjs:1687` accepts `NaN`/negative elapsed (D2b); `region-executor.ts:112` uses non-monotonic `Date.now()`. An independent `Stopwatch` timer exists only in unwired `OwnedHostTreeV6.cs:465-484`. |
| **Deadline boundaries** | **`BLOCKED`** | `engine-adapter.mjs:394` enforces exact `45,000` pass / `45,000.001` & `45,001` fail **post-return only**; `runner.mjs` enforces `5,000 ms` post-ack. Fails to interrupt non-returning synchronous engine calls (D1), fails to enforce `300,000 ms` offline invocation wall at finalization (D2a), accepts negative durations/`timedOut: true` in physical V6 validation (D4), `eng-contract.mjs:109` caps `cleanupDurationMs` at `90,000 ms` rather than `30,000 ms` (D4), and `continuation-verifier.mjs:86` omits `spawnSync` timeout (D3). |
| **Termination dispatch** | **`BLOCKED`** | Zero cancellation or termination dispatch exists in P13 R1.1 `engine-adapter.mjs` or `runner.mjs` for synchronous `simulateRegionalV2`. `OwnedHostTreeV6.cs` `TerminateJobObject` is not wired to P13 R1.1 offline slots. |
| **Descendant cleanup** | **`BLOCKED`** | No process-tree containment or descendant cleanup exists for P13 R1.1 offline prediction slots. Historical physical V6 `OwnedHostTreeV6.cs` / `host-model.mjs` / `v6-host-adapter.mjs` enforces `rootExited && active === 0 && pids.length === 0 && tempRemoved`, but `v6-host-adapter.mjs:80-87` omits `cleanupDurationMs <= timeouts.cleanupMs` and `runner.mjs:256-260` accepts negative durations. |
| **Restart & continuation safety** | **`PARTIAL / BLOCKED`** | Positive-only `continuation-grant.json`, `study.lock.json`, single-use `attempt.*.json`, `admitted/<hash>.admitted.json` unresolved markers, and `finalization-conflict.json` fail closed on external interruption or observer/storage failure. **BLOCKED** because Defect D2a allows an offline slot exceeding `300,000 ms` total wall time to publish a valid `continuation-grant.json`. |
| **Live OS enforcement** | **`UNVERIFIED`** | No live OS processes, Job Objects, timers, or engine calls executed. Prior V6 native qualification packet (`78821455...`) covered physical `screen5` / `campaign-r2` only, not P13 R1.1. |

---

## 2. Source Map & Ownership Boundary

| Component / Path | Role | Scope Classification | Key Lines |
|---|---|---|---|
| [`engine-adapter.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs) | Calls `engine.simulateRegionalV2(adaptedInput)` synchronously; measures `wallMs = clock.nowMs() - t0` only after return; runs `finally { binding.verify(); }`. | P13 R1.1 candidate | `L391–L417` |
| [`runner.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs) | Physical/offline orchestration; `validateV6OutcomeAndCleanup`; post-finalization `5,000 ms` `completionObserver` (`createSyntheticTestObserver` is test-only); offline loop reserve check. | P13 R1.1 candidate + test-only double | `L250–L260`, `L289–L313`, `L405–L713`, `L1687–L1860` |
| [`storage-store.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/storage-store.mjs) | Exclusive `study.lock.json`, `admitted/` markers, single-use `attempt.*.json`, `observer-ack.json`, positive-only `continuation-grant.json`. | P13 R1.1 candidate | `L1850–L2946` |
| [`contract.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/contract.mjs) | `CONFIRMATORY_LIMITS` (`maxOfflineInvocationWallMs: 300000`, `reserveOfflineWallMs: 75000`, `cleanupMaxMs: 30000`, `supervisorAckAllowanceMs: 5000`) & `RULES.maxEngineWallMs: 45000`. | P13 R1.1 candidate | `L488–L517` |
| [`run-confirmatory-offline.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs) | Live launcher stub — throws `LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT`. | Missing live wiring | `L1–L25` |
| [`regional-engine-v2.ts`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts) & [`engine.ts`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/engine.ts) | Cooperative in-thread `guard()` checking `clock() - startWall > limits.maxWallTimeMs` (`45,000 ms`). Not invoked with `options`/`signal` by `engine-adapter.mjs`. | Production engine source (not live-wired here) | `engine.ts:14–22`, `regional-engine-v2.ts:224–239` |
| [`region-executor.ts`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-executor.ts) & [`region-containment.ts`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-containment.ts) | Backend Linux-oriented child executor (`deadline = Date.now() + wall`, non-monotonic) — separate from P13 R1.1 confirmatory pilot. | Production backend (not wired to P13 R1.1) | `region-executor.ts:112`, `region-containment.ts:14–20` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) & [`host-model.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/host-model.mjs) | Win32 Job Object (`0x2308`, `256 MiB`, `ActiveProcessLimit=2`) with independent `Stopwatch` timer and `TerminateJobObject`. | Physical V6 host (not wired to P13 R1.1 offline slots) | `OwnedHostTreeV6.cs:465–570`, `host-model.mjs:1–58` |
| [`v6-host-adapter.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs) & [`eng-contract.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs) | Validates `cleanupProof` (`activeProcesses === 0`, `jobEmptyVerified`, `tempRemoved`), but `cleanupDurationMs` schema ceiling is `ENG_BOUNDS.caseWallTimeoutMs` (`90,000 ms`) instead of `30,000 ms`. | Physical R3 V3 adapter | `v6-host-adapter.mjs:80–95`, `eng-contract.mjs:102–110` |
| [`continuation-verifier.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs) | Earlier followup parent capture using `spawnSync` with no `timeout` and no Job Object containment. | Earlier followup runner (not wired to P13 R1.1) | `L86–L93` |

---

## 3. Reproduced Defects & Narrow Proposed Corrections (Not Applied)

Full machine-readable reproduction evidence: [`repro-defects.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/repro-defects.json) (`887fe857b627e7361ff7d99d3542964e49b9f52bf3523495efbc82048063d575`, `allReproduced: true`).

### D1 — Uninterruptible Synchronous Engine Call & Missing Live Parent Observer/Watchdog (Primary Blocker)
- **Location:** [`engine-adapter.mjs:391–396`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/engine-adapter.mjs#L391-L396), [`runner.mjs:1706`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs#L1706), [`run-confirmatory-offline.mjs:25`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs#L25).
- **Minimal reproduction:** Inject a synchronous `simulateRegionalV2` double that schedules `setTimeout(() => { timerFiredWhileInEngine = true; }, 0)` and advances the fake clock by `45,001 ms` before returning. Observed: `returnType: "SYNCHRONOUS_VALUE"`, `timerFiredWhileInEngine: false`, `engineArgsPassed: 1` (no `signal` or `options`), returning `{ status: "ERROR", errorCode: "ENGINE_WALL_EXCEEDED" }` **only after return**. If `simulateRegionalV2` truly never returns, no JS timer, callback, or observer in the runner process can ever fire or preempt it. `completionObserver` only runs after a slot completes and governs the `5,000 ms` post-ack window.
- **Narrow proposed correction:** Execute each offline prediction (or slot) in an isolated child process contained inside a qualified Win32 Job Object (`OwnedHostTreeV6`, `45,000 ms` work deadline / `30,000 ms` cleanup deadline) supervised by an outer parent process using an independent monotonic clock that calls `TerminateJobObject` at deadline, verifies `rootExited && active === 0 && pids.length === 0`, retains the `admitted/` marker (or writes a bounded terminal `ERROR` record per policy), and withholds `continuation-grant.json`.

### D2a & D2b — Offline Slot `300,000 ms` Invocation Wall & Clock-Regression Bypass
- **Location:** [`runner.mjs:1687–1692`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs#L1687-L1692), [`runner.mjs:1796–1860`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs#L1796-L1860).
- **Minimal reproduction:**
  - **D2a:** Call 1 advances the slot clock to `224,999 ms` (`remaining = 75,001 >= 75,000`). Call 2 finishes and `writeOfflineRecord` advances the slot clock by `80,000 ms` to **`304,999 ms`** (`> 300,000 ms`). Observed: `status: "VERIFIED_COMPLETED"`, `eligibleForContinuation: true`, `grantFileExistsOnDisk: true`, `stopReason: "INSUFFICIENT_TIME_RESERVE"`.
  - **D2b:** Advance the slot clock backward to `-5,000 ms` and then to `NaN` inside `writeOfflineRecord`. Because `elapsed < 0` and `NaN` both evaluate `remaining < 75000` as `false`, **4** engine calls were dispatched before stopping.
- **Narrow proposed correction:** Enforce finite monotonic clock checks (`Number.isFinite(now) && now >= lastClockMs`) on every clock read in `runner.mjs`, and enforce `clock.nowMs() - startMs <= CONFIRMATORY_LIMITS.maxOfflineInvocationWallMs` before provisional finalization and again in the parent observer before writing `observer-ack.json` / `continuation-grant.json`.

### D3 — Unbounded `spawnSync` in Earlier Followup Parent Capture
- **Location:** [`continuation-verifier.mjs:86–93`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-followup-exec-r1/continuation-verifier.mjs#L86-L93).
- **Minimal reproduction:** Source inspection confirms `spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 16 * 1024 * 1024 })` has `hasTimeout: false` and `hasJobContainment: false`. A non-returning child blocks the parent observer indefinitely.
- **Narrow proposed correction:** Do not reuse `spawnSync` without timeout or containment for confirmatory execution; use async process launch inside a bounded Win32 Job Object (`OwnedHostTreeV6`) with an independent parent monotonic timer.

### D4 — Negative Durations, Missing `timedOut`/`terminationError` Checks, and `90 s` Cleanup Schema Ceiling
- **Location:** [`runner.mjs:256–260`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.1/runner.mjs#L256-L260), [`v6-host-adapter.mjs:80–87`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs#L80-L87), [`eng-contract.mjs:109`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng/eng-contract.mjs#L109).
- **Minimal reproduction:**
  - `runConfirmatoryPhysicalBatch` with `maxMonitorGapMs: -1`, `workDurationMs: -500`, `cleanupDurationMs: -10`, `timedOut: true`, and `terminationError: 5` returned **`VERIFIED_COMPLETED`**, **`eligibleForContinuation: true`**.
  - `runV6ContainedCase` accepted `cleanupProof.cleanupDurationMs: 30001` (`> 30,000 ms` `cleanupTimeoutMs`) because `cleanupProofSchema` checks `.max(ENG_BOUNDS.caseWallTimeoutMs)` (`90,000 ms`) and `v6-host-adapter.mjs` does not check `cleanupDurationMs <= timeouts.cleanupMs`.
- **Narrow proposed correction:** Require finite `>= 0` lower bounds on all durations and gaps in `validateV6OutcomeAndCleanup`, require `outcome.timedOut === false` and `outcome.terminationError === 0`, and check `cleanupProof.cleanupDurationMs <= timeouts.cleanupMs` (and `<= 30,000 ms`) in `v6-host-adapter.mjs`.

---

## 4. Synthetic Review Suite & Mutation Evidence

**Commands run (sequential, `--max-old-space-size=256`, `--test-concurrency=1`, unchanged `180,000 / 30,000 / 120,000 ms` timeouts):**
- `node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/run-observer-watchdog-review.mjs` (`exit 0`, end-to-end)

**Results:**
- **Defect reproductions:** `5/5` reproduced (`allReproduced: true`, [`repro-defects.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/repro-defects.json)).
- **Lifecycle review tests (`T01`–`T10`):** **`10/10 PASS`**, `0` fail, `0` skipped, **`131,579.96 ms`** (`< 180,000 ms`), structured traces in [`lifecycle-traces.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/lifecycle-traces.json). Initial fixture runs retained verbatim: `review-tests-run1.tap` (`4/10`), `review-tests-run2.tap` (`8/10`), `review-tests-run3.tap` (`9/10`). Note: entries tagged `REFERENCE_WATCHDOG_MODEL_ONLY` model missing out-of-process interruption semantics and do **not** prove production enforcement.
- **Disposable behavioral mutations (`OWM_01`–`OWM_18`):** **`18/18 BEHAVIORAL`** (`0` survivors, `0` syntax errors, `0` timeouts, `0` infra errors; `baselineDurationMs: 133,096 ms < 180,000 ms`; `minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 18`; initial `15/18` retained as [`mutations-run1.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/mutations-run1.json) — resolved by lazy template loading for `OWM_18`, `jobEmptyVerified: true` in `T05`, grant pre-commit `5,001 ms` check in `T08` for `OWM_07`, and direct early-return mutant for `OWM_08`).

**Disclosed Unsupported Mutations (Missing Production Targets):**
| ID | Reason |
|---|---|
| `UM_01_REMOVE_OUT_OF_PROCESS_45S_ENGINE_WATCHDOG` | P13 R1.1 has no wired independent out-of-process `45,000 ms` engine watchdog around `simulateRegionalV2` (D1). |
| `UM_02_RESET_45S_ENGINE_TIMER_ON_HEARTBEAT` | No independent `45,000 ms` engine heartbeat/timer loop exists in P13 R1.1 `engine-adapter.mjs` or `runner.mjs` (D1). |
| `UM_03_RELEASE_OFFLINE_JOB_HANDLE_EARLY` | No Win32 Job Object handle is wired into P13 R1.1 offline prediction slots (D1). |
| `UM_04_DISABLE_CONFIRMATORY_OFFLINE_300S_POST_LOOP_GUARD` | `runConfirmatoryOfflineSlot` performs no post-loop `300,000 ms` invocation wall check before grant publication (D2a). |

---

## 5. Artifact Paths & SHA-256 Hashes

All files live under [`docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-review-r1/):

| File | SHA-256 |
|---|---|
| `baseline-manifest.json` | `46f170f2e1bbd851d55c7b45df4eb01df7d15660bbd315b4b73559690060c091` |
| `repro-defects.mjs` | `79f9d8490bf04cb934e138a26817c15befa78a0fa4d623cc4874a85ad50e31df` |
| `repro-defects.json` | `887fe857b627e7361ff7d99d3542964e49b9f52bf3523495efbc82048063d575` |
| `review-harness.mjs` | `6799c5c713403aec3b82af411658bef3791ae649a2aefb830f0313158015c52a` |
| `observer-watchdog-review.test.mjs` | `187fd0b21ddb3f344c3a830dae62ebca2fb24ade48413af701a6eee92571f99b` |
| `review-tests-run1.tap` | `cf2a0b46fd8442b40cc6015be50f490704ab56ce56c3331237e5850eff7b8e77` |
| `review-tests-run2.tap` | `e930da613ecdcc873332a5f8b8d6d16af47014639a55dcb4ef66a414705c03e4` |
| `review-tests-run3.tap` | `a4776e3912b8aedbc483ddb5be79fbcc30b7938c0e739786400654b736df9b9a` |
| `review-tests.tap` | `35ce865f2602ca41dcc8434292d48d5f1febc7f011ba0f5c3cc01358789fd2e0` |
| `lifecycle-traces.json` | `ae68f13149062ed5504b6e3d8debb35afbdd29a666f1b5713918c110eb3702cb` |
| `mutation-check.mjs` | `00e3df23269bbc718a69a2a6fab712abe538082a2dd1a4620c99159a06b21c2c` |
| `mutations-run1.json` | `9d36bcd1373e2eb109a1a53077ad666fb9b4d05863b08df341d972e72c24085f` |
| `mutations.json` | `e27ea41c9f14c0a606533f0026743475396309e2f38fe9cf65d3a0dd8799866a` |
| `run-observer-watchdog-review.mjs` | `33cb95adfbeedb3f2decf489bc817330ad9a1d6cbc413b64877ff5d5f8c0967c` |
| `review-evidence.json` | `de344098a1829155bd549d690f122ed6be6a7ac6887b2144c00858624aee05af` |

---

## 6. Before/After Preservation & Evidence Provenance

| Check | Before | After | Status |
|---|---|---|---|
| P13 R1.1 candidate files (`8`) | `8/8`, `0` bad | `8/8`, `0` bad | PASS |
| Adapter R1.1 audit files (`10`) | `10/10`, `0` bad | `10/10`, `0` bad | PASS |
| Reviewed watchdog/engine sources (`17`) | `17/17`, `0` bad | `17/17`, `0` bad | PASS |
| Frozen P12 (`packet.json`, `approval.confirmatory.json`, `verification.json`) | `0` bad, `37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent | Identical | PASS |
| Archives (`14` archives / `365` files) | — | `0` bad | PASS |
| Protected files (`599`) | — | `0` bad | PASS |
| External qualified V6 DLL | — | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` | PASS |
| Followup v9 pins (`21`), records (`912`), `empirical-analysis.json`, `attempt.slot-3.json` | — | `0` bad, `912` records, `267a4f27...`, slot-3 absent | PASS |
| `verify-design.mjs` | — | `27/27` checks, `45/45` invalid rejected (`a242cc97...`) | PASS |

- **Independently verified in this run:** all items in Section 6, `repro-defects.json`, `review-tests.tap` (`10/10`), `lifecycle-traces.json`, and `mutations.json` (`18/18 BEHAVIORAL`).
- **Inherited (hash-verified only, not re-executed):** Prior Adapter R1.1 `47/47` confirmatory + `7/7` adapter + `20/20` mutations (`5b3af5d7...`); prior V6 native qualification (`78821455...`, covering physical `screen5`/`campaign-r2` only, not P13 R1.1).

---

## 7. Single Next Action

Authorize a **source-only isolated candidate `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2/`** that (1) adds an out-of-process parent-watchdog + Win32 Job-Object (`OwnedHostTreeV6`) containment boundary around offline `simulateRegionalV2` execution enforcing the `45,000 ms` work deadline and separate `30,000 ms` cleanup deadline without `spawnSync`, (2) enforces monotonic clock checks and the post-loop `300,000 ms` invocation wall check before grant publication (fixing D2a/D2b), and (3) tightens `validateV6OutcomeAndCleanup` and `v6-host-adapter.mjs` for non-negative durations, `timedOut === false`, `terminationError === 0`, and `<= 30,000 ms` cleanup duration (fixing D4) — verified offline with synthetic test doubles before any live OS qualification, packet activation, or execution.
