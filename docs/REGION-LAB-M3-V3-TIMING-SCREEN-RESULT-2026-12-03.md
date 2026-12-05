# Region-Lab Stage 8 M3 — V3 Physical Timing Screen Result (`timing_screen_passed_on_this_host_once`)

**Date:** 2026-12-03  
**Run ID:** `timing-r2-m3-20261203-v3-pacer-screen1` (single authorized attempt **CONSUMED**; do NOT rerun)  
**Classification:** **`timing_screen_passed_on_this_host_once`** (`9/9` operationally valid, **`9/9` timing PASS**, `acceptance: false`, `productionCalibrated: false`, `stage8Complete: false`)  
**Milestone Status:** `S8-M3` **ACTIVE** (9-cell V3 timing screen PASSED and offline-verified; awaiting independent read-only evidence acceptance review, then bounded 18-cell resource/PostgreSQL diagnostic), `S8-M4` **WAITING**, Stage 8 **INCOMPLETE**.  
**Current Simulator Accuracy:** `29 passed, 9 failed, 4 inconclusive of 42` (unchanged).

---

## 1. Official Offline Verification & Provenance

- **Offline Verifier (`timing-feasibility-r2-m3-v3.mjs --verify-run`):** `exitCode: 0`, `verified: true`, `files: 23`, `testOnly: false`, `nativeExecuted: false`, `stage8Complete: false`.
- **Forensic Audit:** `docs/audit/region-lab-calibration-2026-11-28/m3-v3-screen-result-20261203/verified-result.json` (SHA-256 `dcaf5416...`)
- **Run Manifest:** `calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-v3-pacer-screen1/manifest.json` (`77864e10...`, `23` files)
- **One-Build-and-Freeze Pacer Binary:** `calibration/region-lab/native/timing-r2-win32-highres-pacer-v1.exe`
  - SHA-256: `c6919ec72e0d9d98b3edda9773c42f7e349e91bcf3c8a8cd8056be292faa8a93` (`12,288` bytes)
  - PE Header: `peMachine: 34404` (`0x8664` x64), `peSubsystem: 2` (`IMAGE_SUBSYSTEM_WINDOWS_GUI`, `/target:winexe`)
  - Compiler: pinned Framework64 `csc.exe` (`eca02e6b...`), `exitCode: 0`, empty `stdout`/`stderr`, `noGlobalTimerMutation: true`
- **Preflight:** `valid: true`, AC `Online`, `12` CPUs, `3,629.16 MiB` free RAM, broker exit `0`, `0` unresolved containers.
- **Post-Run Process Check:** `0` matching `timing-r2*` processes running.
- **Preservation:** `11/11` frozen V2/V8/consumed-V2-ledger (`163682f6...`)/activated-V2-receipt/Screen-1 pins confirmed intact.

---

## 2. Per-Cell Results (V2 vs V3 Comparison — Unchanged R2 Gates)

All gates unchanged: observation p99 `<= 5.0 ms`, full-cell max `<= 50.0 ms`, initial RAM `>= 2,048 MiB`, during-run RAM `>= 1,536 MiB`, AC `Online`, shared cleanup `<= 5,000 ms`, seed `9209`.

| Pos | Cell | V2 obs p99 (FAIL) | **V3 obs p99 (`<= 5 ms`)** | **V3 full max (`<= 50 ms`)** | Dispatch Rearms | ELU % | Min RAM (MiB) | Cleanup (ms) | `NtQueryTimerResolution` (before → after) | Pacer / Broker Exit |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---|---:|
| 1 | `baseline-40` | 15.937 ms | **2.930 ms** | **6.075 ms** | 0 | 1.41% | 3,603.30 | 20.45 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 2 | `monitoring-80` | 15.912 ms | **2.968 ms** | **4.613 ms** | 0 | 2.48% | 3,730.78 | 18.77 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 3 | `messaging-220` | 15.029 ms | **2.795 ms** | **5.427 ms** | 0 | 15.37% | 3,732.82 | 25.92 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 4 | `baseline-80` | 15.813 ms | **3.019 ms** | **4.574 ms** | 0 | 1.96% | 3,695.26 | 20.29 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 5 | `monitoring-220` | 15.805 ms | **2.791 ms** | **5.251 ms** | 0 | 4.54% | 3,698.24 | 23.22 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 6 | `messaging-40` | 15.639 ms | **2.956 ms** | **5.401 ms** | 0 | 5.71% | 3,686.75 | 21.23 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 7 | `baseline-220` | 15.931 ms | **2.814 ms** | **5.290 ms** | 0 | 3.91% | 3,702.45 | 21.70 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 8 | `monitoring-40` | 15.925 ms | **2.798 ms** | **5.403 ms** | 0 | 1.33% | 3,689.75 | 20.88 | `156250 -> 156250` (unchanged) | 0 / 0 |
| 9 | `messaging-80` | 15.534 ms | **2.833 ms** | **3.280 ms** | 0 | 9.02% | 3,659.27 | 20.22 | `156250 -> 156250` (unchanged) | 0 / 0 |

### Aggregate Highlights
- **Observation p99 range:** **`2.791–3.019 ms`** (vs `<= 5.0 ms` gate; ~5.3× reduction from V2's `15.029–15.937 ms`).
- **Full-cell max range:** **`3.280–6.075 ms`** (vs `<= 50.0 ms` gate; ~8.2× margin).
- **Early-fire dispatch rearms:** **`0`** across all `13,350` roots (down from `1,030` rearms across `1,000` roots in V2).
- **Global OS timer state:** `NtQueryTimerResolution` remained `156250` (`15.625 ms`) before and after every single cell (`9/9` `globalTimerResUnchanged: true`).
- **Cleanup & ownership:** `18.77–25.92 ms` total cleanup per cell (vs `5,000 ms` budget), `9/9` `cleanupProofV2.valid === true`, `9/9` `cleanupProofV3.valid === true`, `0` unresolved containers, `0` remaining helper active timers, `0` lingering OS processes.

---

## 3. Next Steps
1. **Independent read-only evidence acceptance review** of `timing-r2-m3-20261203-v3-pacer-screen1` to formally accept the 9-cell timing-feasibility screen item under `S8-M3`.
2. **Source-only preparation of the bounded 18-cell resource/PostgreSQL diagnostic packet** against the accepted M3 V3 high-res pacer runtime (remaining items 4–5 of `S8-M3`) before any separate owner execution authorization or `S8-M4` start.
