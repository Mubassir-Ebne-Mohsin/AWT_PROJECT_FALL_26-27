# Region-Lab Stage 8 M3 — Non-Executable Physical Packet V3 (High-Res Pipe Pacer)

**Date:** 2026-12-03  
**Milestone:** `S8-M3` (ACTIVE — source-only V3 correction prepared; `S8-M4` WAITING; Stage 8 INCOMPLETE)  
**Authorization Status:** **NOT EXECUTABLE / NOT AUTHORIZED** (`executable: false`, `nativeExecutionAuthorized: false`, `attemptsAuthorized: 0`, `noGlobalTimerMutation: true`).  
**Current Simulator Accuracy:** `29 passed, 9 failed, 4 inconclusive of 42` (unchanged).

---

## 1. Motivation & Evidence Chain

1. **M3 V2 Screen 1 (`timing-r2-m3-20261203-cleanup2-screen1`, consumed):** `timing_not_demonstrated` — all `9/9` cells were operationally valid and passed detailed cleanup proof, but `0/9` met the unchanged `<= 5 ms` observation p99 gate (observed p99 `15.029–15.937 ms`, max `24.159 ms <= 50 ms`).
2. **Source-Only Diagnosis (`docs/REGION-LAB-M3-V2-TIMING-DIAGNOSIS-2026-12-03.md`):** `99.6%` of send lateness occurred pre-callback on a `~16.01–16.04 ms` quantized idle `setTimeout` lattice, plus `7.49%` early-fire rearms jumping another `~16 ms` quantum. CPU/ELU, broker/resource sampling, RAM, warmup skew, and callback work were refuted as primary causes.
3. **Micro-Diagnostic `m3-timer-diag-1` (`HIGH_RES_PIPE_PACER_VIABLE`, consumed):**
   - `NtQueryTimerResolution` (`156250` = `15.625 ms`) and `GetSystemTimeAdjustment` (`156250`) were unchanged before and after all native arms (`unchanged: true`, zero global Windows timer mutation).
   - Stock Node `setTimeout` (Arm A) reproduced `15.927 ms` p99.
   - Process-scoped `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION` pipe pacer (Arm C) delivered **p99 `0.832 ms`** (anchor-adjusted `~1.07 ms`, **~4.7× below the `<= 5.0 ms` R2 gate**), **max `2.365 ms`**, **ELU `3.058%`**.

---

## 2. Additive M3 V3 Architecture (Zero Edits to Frozen V1/V2/V8/LP1 Files)

- **Process-scoped high-res waitable-timer pacer (`calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.cs`):**
  - Strict C# 5 (`/target:winexe /platform:x64 /optimize+ /warnaserror+ /debug-`, pinned Framework64 `csc.exe` `eca02e6b...`, NO `/deterministic`).
  - Uses direct `kernel32.dll!GetStdHandle`/`ReadFile`/`WriteFile` with zero `System.Console` and `/target:winexe` (zero `conhost.exe`).
  - Uses process-scoped `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION` + `WaitForMultipleObjects` + binary min-heap (`MAX_ACTIVE_TIMERS=8192`, `MAX_TOTAL_ARMS=65536`, `MAX_TARGET_OFFSET_MS=300000`) + `PING`/`PONG` midpoint clock anchor sync.
  - Strictly forbids global Windows timer/power mutations (`timeBeginPeriod`, `NtSetTimerResolution`, `powercfg`, `SetThreadExecutionState`, `Process.Start` statically banned and runtime-verified via `NtQueryTimerResolution` before/after).
  - Cleanly exits `0` on `Q` or stdin EOF (fail-safe anti-orphan self-exit).
- **Node pipe adapter (`calibration/region-lab/lib/timing-r2-m3-highres-timer-v3.mjs`):**
  - Injects `{ setTimer, clearTimer }` directly into unmodified frozen `collectTimingCellV3` (zero edits to `timing-r2-m3-collector.mjs` or `timing-r1-timers.mjs`).
  - Microtask-coalesced pipe writes (`D,<id>,<offsetMs>`) with midpoint `PING`/`PONG` anchor sync eliminate both batching lag and early-fire `+16 ms` rearm jumps.
  - Fail-closed: never silently falls back to `setTimeout`; enforces binary SHA-256 verification and x64 GUI PE subsystem check.
- **Cleanup proof, binding, runtime, campaign, verifier, CLI & launcher (`*-v3.mjs`, `run-authorized-m3-v3.ps1`):**
  - Reuses frozen Helper V2 (`78a85817...`) and Broker V5 (`4f472660...`) with zero rebuild.
  - One-build-and-freeze compiles ONLY `timing-r2-win32-highres-pacer-v1.exe` once after checking host RAM (`>= 2048 MiB`) and writing the distinct V3 ledger (`timing-feasibility-r2-v3-attempt-consumed.json`), keeping the consumed V2 ledger (`163682f6...`) untouched.
  - `validateTimingCellV3CleanupV3` reconciles `raw.highResPacer` (`exited===true`, `exitCode===0`, `globalTimerResUnchanged===true`, `pendingCount===0`, shared `cutoffEpoch`, `binarySha256`) alongside all V2 cleanup proofs.
  - All R2 gates remain unchanged: `<= 5 ms` observation p99, `<= 50 ms` max, `>= 2048 MiB` initial / `>= 1536 MiB` during RAM, `>= 4` CPUs, AC `Online`, shared `<= 5000 ms` cleanup budget, 9 cells seed `9209`.

---

## 3. Exact Pinned Identities (Source-Only Prep)

| Artifact | Path | SHA-256 |
|---|---|---|
| V3 Engineering Manifest | `calibration/region-lab/timing-r2-m3-engineering.v3.proposed.json` | `b0f99f07095303536a3c86d227575cc5fe1faf5992d5905b53a6abd74ff0a28b` |
| V3 Physical Packet (non-executable) | `calibration/region-lab/timing-r2-m3-measurement.v3.proposed.json` | `386041fff98b434b62751f4aabba359b46932dc3979776a57b3d3d8e19b98cbc` |
| V3 Source Inventory (`69` entries) | *(computed inside packet/manifest)* | `617e5cd01ffcb8b96bddb82d80fe3d514d8ee64db468d51cc543706ebe461028` |
| Inactive Activation Plan Draft | `docs/audit/region-lab-calibration-2026-11-28/m3-v3-pacer-20261203/activation-plan.NOT-ACTIVE.json` | `5c64022662904f849171b7de95ad7b8c43e2d163997f50b2287fe79b8752f776` |
| Proposed Run ID | `timing-r2-m3-20261203-v3-pacer-screen1` | *(not created)* |
| Preserved Frozen Helper V2 | `calibration/region-lab/native/timing-r2-win32-power-status-v2.exe` | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| Preserved Frozen Broker V5 | `calibration/region-lab/native/timing-r2-win32-job-broker-v5.exe` | `4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83` |
| Preserved Consumed V2 R2 Ledger | `calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json` | `163682f68c363d6afb01d83bcb8d14e7877958f87411ab1c20ed7ac9e24994ee` |

---

## 4. Source-Only Verification Summary

Audit directory: `docs/audit/region-lab-calibration-2026-11-28/m3-v3-pacer-20261203/`
- **V3 Test Suite (`timing-r2-m3-v3.test.mjs`):** `12/12` passed (initial virtual-clock close timing catch in `createFakePacerTransport` recorded and fixed via `queueMicrotask` emit; `M3V3-10`–`M3V3-12` added after independent review caught 1 P1 + 3 P2 defects).
- **Assertion/Code Mutations (`mutation-results.json`):** `10/10` caught, `allRestoredExactBytes: true`.
- **Offline Binding & CLI Checks (`offline-verification.json`):** `4/4` positive (`--verify-engineering`, `--verify-packet`, PowerShell `-VerifyEngineering`, `-VerifyPacket`), `11/11` negative proposal/engineering/binding rejections, `2/2` fail-closed `--build-and-measure` checks, `10/10` preserved frozen pins intact, `4/4` forbidden artifacts (`approval.timing-r2-m3-v3.json`, `timing-r2-win32-highres-pacer-v1.exe`, `timing-feasibility-r2-v3-attempt-consumed.json`, V3 run dir) confirmed **ABSENT**.

---

## 5. Prospective Owner Authorization Template (**NOT YET AUTHORIZED**)

> Do **not** execute until independent read-only review returns `ACCEPTED` and the owner explicitly authorizes activation and execution:

```text
I explicitly authorize activating the single-use M3 V3 receipt
calibration/region-lab/approval.timing-r2-m3-v3.json and registration
calibration/region-lab/timing-r2-m3-registration.v3.pending.json from
activation-plan.NOT-ACTIVE.json (5c64022662904f849171b7de95ad7b8c43e2d163997f50b2287fe79b8752f776)
pinned to packet 386041fff98b434b62751f4aabba359b46932dc3979776a57b3d3d8e19b98cbc
(69-file inventory 617e5cd01ffcb8b96bddb82d80fe3d514d8ee64db468d51cc543706ebe461028)
and running one standalone build-and-measure of timing-r2-m3-20261203-v3-pacer-screen1
(one-build-and-freeze of timing-r2-win32-highres-pacer-v1.exe only, unchanged R2 gates,
no global Windows timer/power changes, consumed V2 ledger untouched, no automatic retry,
no commit/push).
```
