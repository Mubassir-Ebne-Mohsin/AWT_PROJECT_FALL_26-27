# Stage 8 Checkpoint Handoff: Timing-Feasibility-R1 Complete Harness Engineering (Synthetic Only)

- **Date:** 2026-11-30
- **Owner/Implementer:** Antigravity (Codex reviewer only)
- **Exact Approved Packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)
- **Authorization Status:** `approval.timing-feasibility-r1.json` — `engineering: true`, `measurementExecution: "deferred_pending_separate_authorization"`, `attemptsAuthorized: 0`, `attemptConsumed: false`.
- **Stage 8 Status:** Incomplete; physical timing screen NOT executed; separate owner authorization required before any physical timing run.
- **Stable Files:** All files listed below are frozen/stable for Codex review; active claim released in `docs/PROJECT-STATE.md`.

## 1. Scope Completed vs. Still Pending

### Completed (Sequence A of `docs/ANTIGRAVITY-STAGE8-TAKEOVER.md`)
- **Native owned-tree containment backend & explicit source allowlist (`calibration/region-lab/lib/timing-r1-native.mjs`):**
  - `TIMING_SOURCE_ALLOWLIST`: explicit 13-file static manifest (never globbed at runtime), pinning all timing-r1 modules, packet, CLI, `protocol.mjs`, and `pg-stability-native.mjs` (`readHost` comparison reference).
  - `scrubEnv`: keeps only `TEMP`, `TMP`, `SystemRoot`.
  - `createOwnedChildScope`: validates exact fixed `powerQuerySpec` (`powershell.exe -NoProfile -NonInteractive -Command <POWER_COMMAND>`, `shell: false`, `windowsHide: true`, scrubbed env), owns the spawned `ChildProcess` handle and PID, executes owned-PID tree termination (`taskkill.exe /PID <ownedPid> /T /F` strictly on the tracked open handle; never global process-name kill or arbitrary PID), and verifies exit/descendant proof.
  - `GuardedHostSampler`: preserves reviewed `OwnedHostSampler` untouched in `'synthetic'` mode; in `'physical'` mode enforces `authorization(receipt, { physical: true })` before any OS memory read, timer, or child spawn.
- **Resource & echo workers + typed RPC (`timing-r1-workers.mjs`, `timing-r1-resource-worker.mjs`, `timing-r1-echo-worker.mjs`):**
  - Pure testable RPC handler factories (`createResourceWorkerHandler`, `createEchoWorkerHandler`) enforcing fixed 64-byte `Uint8Array` echo payload, generation match, separate worker time origins, unknown/post-close message rejection, and clean close.
  - `NodeWorkerEndpoint` enforces `authorization(receipt, { physical: true })` before `new Worker(...)`, scrubbed env, `execArgv: []`, and exact `resourceLimits` (`192/16/1 MiB`).
  - `SyntheticWorkerEndpoint` provides deterministic in-process testing without spawning OS threads.
- **Whole-cell collector & complete validator (`calibration/region-lab/lib/timing-r1-collector.mjs`):**
  - `collectTimingCell`: enforces physical authorization before side effects; starts both workers in all 3 modes; runs pre-anchor common resource sample + fixed ticks `0, 1000, ..., 14000 ms` (tick `0` recorded as satisfied by pre-anchor sample); adds parent host sampler + `worker-memory` RPC in `monitoring`/`messaging`; sends fixed 64-byte echoes in `messaging` with immutable 1000 ms deadlines (armed before send, cancelled on settlement); uses `DeadlineTimers` + `TraceLedger` with 128-rearm cap and monotonic `anchor + 15000 ms` end; records `eventLoopUtilization` identically in all modes; aborts immediately on `> 50 ms` dispatch, duplicate/foreign/malformed echoes, monitor overlap, or watchdogs; enforces final whole-cell `64 MiB` / `400000` record caps and clean 5000 ms teardown.
  - `validateTimingCell`: wraps `summarizeDispatch` and independently verifies whole-cell bytes/records, lifecycle, cleanup, late post-close messages, unresolved RPCs, common/parent resource freshness (`<= 2000 ms`), sample gaps (`<= 2000 ms`), AC power rules (`false` invalidates; readable `true -> null` invalidates; all-`null` flagged `powerUnverified`), ELU presence, rearm caps, and `sourceStable`, outputting exact `classifyCells` inputs.
- **Bounded campaign orchestrator & guarded CLI (`timing-r1-campaign.mjs`, `timing-feasibility.mjs`):**
  - `runTimingCampaign`: refuses unauthorized physical runs before side effects; refuses failed preflight (`< 2048 MiB`, `< 4` CPUs, AC offline) without creating directories or consuming attempts; writes exclusive `plans/`, `registration.json`, and (in physical mode) exclusive `timing-feasibility-r1-attempt-consumed.json` before worker startup; runs fixed 9-cell matrix with pre/post-cell source-drift checks, `300 s` campaign watchdog, and exact packet `failPolicy` (operational failure/source drift stops later cells with `notExecuted: true`; valid p99-only miss continues matrix -> `timing_not_demonstrated`); verifies `<= 2 MiB` summary/report limits; writes `summaries.json`, `report.json`, `manifest.json` exclusively; `verifySavedTimingRun` verifies manifest allowlist and SHA-256 hashes.
  - `timing-feasibility.mjs`: enforces `--max-old-space-size=192` + scrubbed env; `--preflight` and `--measure` refuse deferred `approval.timing-feasibility-r1.json` with exit code `2` before any side effects.

### Still Pending (Subsequent Stage 8 Sequences)
- **OS-level containment verification & Sequence B:** Synthetic process/child mocks do NOT establish OS-level Windows containment or host timing feasibility. Physical execution of the 9-cell timing screen requires Codex review of this checkpoint and a **separate explicit owner measurement authorization** (1 attempt) under unchanged `2048/1536 MiB` RAM, `4` CPU, AC power, `5 ms` p99, and `50 ms` max gates.
- **Sequences C–G:** Corrected PostgreSQL 18-cell diagnostic integration/authorization, occupied-CPU physical integration/method decisions, cache/routing/overload/saturation methodology, fresh full acceptance protocol/run, and final Stage 8 dossier.

## 2. Files Created & SHA-256 Hashes

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/lib/timing-r1-native.mjs` | `3d98ab070a02224a0ea83a44a9e9ddc34fea2e0a66721f2c6a43be210d93628d` |
| `calibration/region-lab/lib/timing-r1-workers.mjs` | `73115114084c74282ba1ad40ccdd5d032d26dd9a62913f9dbcf7ccb28f30ded9` |
| `calibration/region-lab/lib/timing-r1-resource-worker.mjs` | `9b7923cf0423734fd46dc50194884f577afd9c3e04e96b572d1010e71ec24a96` |
| `calibration/region-lab/lib/timing-r1-echo-worker.mjs` | `d97cbc637995afe685b10ec80ab277ee3d0809cc38e5fae25bd82ae949176507` |
| `calibration/region-lab/lib/timing-r1-collector.mjs` | `9f5b3d123478a2306462da551bda9a3ebee6919c55df52c9309b79ac47bfd44a` |
| `calibration/region-lab/lib/timing-r1-campaign.mjs` | `ea7c665177bf2c1886ef5526cc1bab4908093865825e4fdb3a74ba97437cf423` |
| `calibration/region-lab/timing-feasibility.mjs` | `247e693bc5b52b438d93a2d9bba86b7059bce616a93c13039d04ecf13d11946a` |
| `calibration/region-lab/test/timing-r1-harness.test.mjs` | `85ff49c14eba633130a7f266b203deab61bb1fc00e738422269955a052a0595a` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/run-timing-r1-harness-checks.cjs` | `572ce844c6f024468f6a98dd9a42e2fad06720b68f96700f7b0d51750b45f523` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json` | `91decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa` |

## 3. Reproduction Commands & Immutable Audit Path

Immutable audit output: `docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json`.
The runner writes exclusively (`{ flag: 'wx' }`); pass a fresh output path to replay without overwriting saved evidence:

```powershell
node --max-old-space-size=192 docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/run-timing-r1-harness-checks.cjs "C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE" "<new-exclusive-output.json>"
```

## 4. Actual Verification Results

- **Combined synthetic suite:** `52/52` passed (`16` unchanged core + `18` unchanged sampler + `18` new harness), exit `0`, expected total `52` explicitly asserted.
- **Deliberate in-memory fault verification (`7/7` caught with `AssertionError`, exit `1` each, zero disk mutations):**
  1. `native physical guard removed` -> `Missing expected exception` (`/PHYSICAL_NOT_AUTHORIZED/`)
  2. `env scrub disabled` -> `['GROQ_API_KEY', 'PGPASSWORD', 'SystemRoot', 'TEMP', 'TMP']` vs `['SystemRoot', 'TEMP', 'TMP']`
  3. `duplicate echo check removed` -> `actual: null` vs `expected: 'DUPLICATE_ECHO'`
  4. `late echo overwrites immutable timeout` -> `actual: 'success'` vs `expected: 'timeout'`
  5. `whole-cell raw byte budget check removed` -> `actual: true` vs `expected: false`
  6. `campaign operational failure stop removed` -> `actual: null` vs `expected: 'INVALID_CELL'`
  7. `campaign source drift check removed` -> `actual: 'timing_screen_passed_on_this_host_once'` vs `expected: 'inconclusive'`
- **Syntax (`node --check`) & scoped ESLint:** `8/8` new `.mjs` files exit `0` with `0` lint messages.
- **Preservation checks:** `10/10` frozen diagnostic sources, `22/22` saved PG measured artifacts, and `19/19` prior reviewed candidate files (PG v1/v2, timing core, timing sampler, occupied-CPU v2) verified byte-identical.

## 5. Retained Initial Failures & Fixes

1. **Test harness microtask drain (`11/18` initial failures):** Initial `VirtualClock.drive` only flushed 16 `Promise.resolve()` microtasks before advancing virtual time; `OwnedHostSampler` + `DeadlineTimers` + `cleanupScope` exceeded 16 microtask hops, advancing virtual time to the 15 s ready timeout before `ready` delivered. Fixed test clock driver to flush with `setImmediate` before popping the next timer; no production guard relaxed.
2. **Test 11 `subms-early` fixture (`1/18` initial failure):** Initial `subms-early` virtual clock returned `ms - 0.01`, so a 1 ms rearm advanced `0.99 ms` and settled in 1 rearm instead of exceeding `128`. Fixed test fixture so `<= 1 ms` rearms advance `0.005 ms`, reproducing `TIMING_R1_REARM_CAP` cleanly.
3. **Fault #7 defense-in-depth:** Initial fault #7 disabled only the pre-cell source-drift check, and the post-cell check still caught drift (`status: 0`). Updated fault #7 to disable all campaign source-drift comparisons in memory; then caught with intended `AssertionError`.

## 6. Resource/Cleanup Limitations & Next Executable Step

- **Limitations:** Synthetic process scopes and `SyntheticWorkerEndpoint` verify contracts and failure paths deterministically, but do NOT prove Windows OS-level descendant containment (`taskkill /PID /T /F` behavior on live PowerShell children), live `worker_threads` IPC timing, or laptop timer resolution (`<= 5 ms` p99). No real PowerShell process, live Node worker, SQL query, or physical measurement was executed.
- **Next executable step:** Codex review of this stable timing-r1 engineering checkpoint; after review, request separate explicit owner authorization for one measured 9-cell timing screen under unchanged `2048/1536 MiB`, `4` CPU, AC power, and `5 ms` p99 / `50 ms` max gates.
