# Diagnostic Report: Consumed Timing Screen `timing-r1-20261201-screen1` (`COMMON_MONITOR_OVERLAP`)

- **Date:** 2026-12-01
- **Author:** Antigravity (sole Stage 8 implementation owner)
- **Reviewer:** Codex (diagnostic checkpoint review required **before** any implementation edits)
- **Repository HEAD:** `f22701d` (strictly read-only diagnosis; zero canonical code/test/receipt/ledger/evidence edits; zero new preflight or measurements)
- **Consumed Run Inspected:** `calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1` (13/13 manifest files byte-verified via `verifySavedTimingRunV3`; authoritative ledger `timing-feasibility-r1-attempt-consumed.json` intact and unreset)
- **Reproducible Analyzer & Evidence:**
  - `docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-20261201/analyze-screen1.mjs` (`SHA-256: 69ea7ff0a2c19c21761a9c1559097b6522e90368198c700ce16749bfbd7d9e23`)
  - `docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-20261201/diagnosis-evidence.json` (`SHA-256: 43b9af7700f66081e18f17fe52149248f262b32bd631cfdcfffd464156350c7f`)
- **Stage 8 Status:** **Incomplete** (latest full reported simulator accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**; this inconclusive timing screen does not supersede it).
- *(Note: External console log folder `C:\Users\mubas\.codex\...` is outside workspace sandbox access; all evidence below is recomputed directly from the 13 byte-verified saved run artifacts and the consumption ledger.)*

---

## 1. Executive Root-Cause Summary

1. **Initiating failure (`COMMON_MONITOR_OVERLAP`):** Every periodic monitoring tick spawns a cold Windows PowerShell process (`powershell.exe -NoProfile -NonInteractive -Command "Add-Type -AssemblyName System.Windows.Forms; ..."`, `timing-r1-host-sampler.mjs:4-5` and `timing-r1-win32-job-broker-v2.cs:545,1231`). Across all 5 completed physical queries in this run, each cold PowerShell invocation took **`888.67–989.77 ms` (mean `951.36 ms`)** — leaving only **`11.77–111.07 ms`** of headroom inside the fixed **`1000 ms`** periodic tick interval (`timing-r1-workers-v3.mjs:8`). On Cell 1 (`timer-r1-baseline-40-seed9103`), Tick `4000` (`target = 7420.5753 ms`) was still running its PowerShell child when Tick `5000` fired at `atWorker = 8434.0899 ms` (`>= 1013.5 ms` after Tick `4000` target), causing `createResourceWorkerHandlerV3` (`timing-r1-workers-v3.mjs:72-75`) to emit `resource-skipped-tick` and `collectTimingCellV3` (`timing-r1-collector-v3.mjs:186-189`) to immediately invoke `abort('COMMON_MONITOR_OVERLAP')`.
2. **Ruled out by direct measurement:**
   - **NOT RAM:** Registration preflight observed `2562.74 MiB` (`>= 2048 MiB`); Cell 1 completed samples observed `2122.53–2245.88 MiB` (`>= 1536 MiB` during-run gate).
   - **NOT CPU / parent event loop saturation:** `12` logical CPUs; parent `eluDelta.utilization = 0.00922` (**0.92%** active CPU).
   - **NOT AC power:** `acPower = true` on preflight and all 4 completed Cell 1 samples.
   - **NOT clock origin skew or IPC lag:** `parentTimeOrigin === resourceWorkerTimeOrigin === echoWorkerTimeOrigin === 1796131646080.596` (`0 ms` skew); `beginRoundTripMs = 0.5695 ms`; worker-to-parent sample delivery latency `0.043–0.196 ms` (`skippedTicks` IPC latency `0.150 ms`).
   - **NOT Win32 broker or cleanup failure:** `cleanupComplete = true`, total cleanup `26.63 ms` (`<= 5000 ms` cutoff), broker exited cleanly (`exitCode: 0`, `inBudgetVerified: true`, `allVerifiedEmpty: true`, `unresolvedCount: 0`), `sourceStable = true`.
3. **Downstream consequences:** 8 of the 10 validation failure reasons (`send chronology`, `missing sends`, `insufficient observation roots`, `end deadline`, `cell-end trace: missing due callback`, `cell-end trace: unexpected cancel on due timer`, `common: missing planned tick`, `common: final capture freshness gap`) and the 8 unexecuted cells are **pure downstream consequences** of aborting Cell 1 at `anchor + 5.015 s` instead of `anchor + 15.000 s`.
4. **Independent physical observation prior to abort (distinct from `COMMON_MONITOR_OVERLAP`):** On the **211 clean baseline-40 roots (`id = 0..210`)** dispatched *before* the overlap (with zero parent monitoring, zero echo IPC, `0` early sends, `max callbackToSendMs = 0.157 ms`, `0.92%` parent ELU), dispatch lateness was **`p50 = 7.74 ms`, `p95 = 15.18 ms`, `p99 = 15.73 ms`, `max = 16.23 ms`** (`141/211` roots `> 5 ms`, median single-tick wakeup burst spacing **`15.89 ms`** — matching Windows' default ~15.625 ms timer tick). This did **not** cause `COMMON_MONITOR_OVERLAP`, but must inform the prospective V2 decision.

---

## 2. Exact Quantitative Timeline (`timing-r1-20261201-screen1`)

### A. Completed Power-Query Durations & Headroom Before Next 1000 ms Tick
`resourceWorkerAnchorAt = 3420.5753 ms`, `anchorParent = 3420.9328 ms`, `origin = 1796131646080.596` (`0 ms` skew).

| Event / Planned Tick | Target (Worker ms) | Start (ms) | End (ms) | **Duration (ms)** | IPC Delivery (`parentRecv - sent`) | Headroom to Next 1000 ms Tick | RAM (MiB) | AC |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Host Preflight (`registration.json:24-25`) | — | `196.2310` | `1159.3993` | **`963.17`** | *(parent-local)* | n/a | `2562.74` | `true` |
| Cell 1 Tick `0` (pre-anchor) | pre-anchor | `2429.8431` | `3419.6084` | **`989.77`** | `0.145 ms` (`+0.524 ms` worker send) | n/a | `2245.88` | `true` |
| Cell 1 Tick `1000` | `4420.5753` | `4421.7494` (`+1.17`) | `5352.8668` | **`931.12`** | `0.196 ms` (`+0.301 ms` worker send) | **`67.71 ms`** | `2195.13` | `true` |
| Cell 1 Tick `2000` | `5420.5753` | `5420.8441` (`+0.27`) | `6309.5096` | **`888.67`** | `0.043 ms` (`+0.275 ms` worker send) | **`111.07 ms`** | `2161.10` | `true` |
| Cell 1 Tick `3000` | `6420.5753` | `6424.7122` (`+4.14`) | `7408.8076` | **`984.10`** | `0.047 ms` (`+0.280 ms` worker send) | **`11.77 ms`** | `2122.53` | `true` |
| Cell 1 Tick `4000` *(in flight)* | `7420.5753` | `~7421–7436` | *(terminated during cleanup `8436.54–8453.74`)* | **`> 1000 ms`** *(>= `1013.51 ms` from target at overlap)* | — | **`< 0 ms` (OVERLAP)** | — | — |
| Cell 1 Tick `5000` *(skipped)* | `8420.5753` | **SKIPPED at `8434.0899`** (`+13.51`) | — | — | `0.150 ms` (`atParent 8434.2396`) | triggered `abort('COMMON_MONITOR_OVERLAP')` | — | — |

- **5 completed queries summary:** `min = 888.67 ms`, `mean = 951.36 ms`, `max = 989.77 ms`.
- **Broker `reqId` proof (`raw.broker.shutdown.reply.reqId === 19`):**
  - `reqId 1`: `hello`
  - `reqId 2–4`: Tick `0` (`launch`, `resume`, `verify`)
  - `reqId 5–7`: Tick `1000` (`launch`, `resume`, `verify`)
  - `reqId 8–10`: Tick `2000` (`launch`, `resume`, `verify`)
  - `reqId 11–13`: Tick `3000` (`launch`, `resume`, `verify`)
  - `reqId 14–15`: Tick `4000` (`launch`, `resume` — PowerShell child still executing inside `waitJobExit` when Tick `5000` fired)
  - `reqId 16`: `setCleanupCutoff` (at `8436.54 ms`)
  - `reqId 17–18`: `terminate` + `verify` of Tick `4000`'s live PowerShell child
  - `reqId 19`: `shutdown` (clean exit `0` at `8463.13 ms`, total cleanup `26.63 ms`)

---

## 3. Exact Classification of All 10 Validation Failure Reasons

| Validation Reason | File & Line | Classification | Exact Mechanism |
|---|---|---|---|
| `collector failure: COMMON_MONITOR_OVERLAP` | `calibration/region-lab/lib/timing-r1-workers-v3.mjs:72-75`, `calibration/region-lab/lib/timing-r1-collector-v3.mjs:186-189` | **INITIATING FAILURE** | Tick `4000` PowerShell query (`> 1000 ms`) held `sampleInFlight = true` when Tick `5000` fired at `8434.0899 ms`; worker sent `resource-skipped-tick`; parent called `abort('COMMON_MONITOR_OVERLAP')`. |
| `skipped monitoring tick` | `calibration/region-lab/lib/timing-r1-collector-v3.mjs:744` | **INITIATING (direct reflection)** | Validator sees `raw.skippedTicks.length === 1` (Tick `5000`). |
| `send chronology` | `calibration/region-lab/lib/timing-r1-core.mjs:15` | **DOWNSTREAM** | Abort cancelled roots `211..518` (308 roots) at `8434.43 ms` (`sentParent: null`, `clientOutcome: "not_sent"`), failing `!finite(c.sentParent)`. All 211 sent roots had valid chronology (`0` early sends). |
| `missing sends` | `calibration/region-lab/lib/timing-r1-core.mjs:18` | **DOWNSTREAM** | `211` sent vs `519` planned (308 cancelled by abort). |
| `insufficient observation roots` | `calibration/region-lab/lib/timing-r1-core.mjs:18` | **DOWNSTREAM** | Only `92` observation roots (`[3000, 5005) ms`) elapsed before `5015 ms` abort vs `200` minimum. |
| `end deadline` | `calibration/region-lab/lib/timing-r1-collector-v3.mjs:750` | **DOWNSTREAM** | `endParent (8435.4727) < anchorParent + 15000 (18420.9328)` due to early abort. |
| `cell-end trace: missing due callback` | `calibration/region-lab/lib/timing-r1-collector-v3.mjs:592,709` | **DOWNSTREAM** | `cell-end` timer (`target 18420.9328`) was cancelled at `8435.2768` on abort. |
| `cell-end trace: unexpected cancel on due timer` | `calibration/region-lab/lib/timing-r1-collector-v3.mjs:593,709` | **DOWNSTREAM** | Same cancelled `cell-end` timer evaluated under `expectDue: true`. |
| `common: missing planned tick` | `calibration/region-lab/lib/timing-r1-collector-v3.mjs:636` | **DOWNSTREAM** | Tick `4000` (aborted in flight) and Ticks `5000..14000` (cancelled on abort) never completed. |
| `common: final capture freshness gap` | `calibration/region-lab/lib/timing-r1-collector-v3.mjs:701-703` | **DOWNSTREAM** | Last completed capture was Tick `3000` (`6424.7148 ms`) while `endParent = 8435.4727 ms` -> gap `2010.76 ms > 2000 ms` (`+10.76 ms` over limit because Tick `4000` was terminated before completion). |

Remaining 8 cells (`notExecuted: true`, `INVALID_CELL`) are downstream of unchanged `failPolicy` (`timing-r1-campaign-v3.mjs:188`).

---

## 4. Exact Code Locations Implicated

1. **Cold PowerShell power-query command (~951 ms/call):**
   - `calibration/region-lab/lib/timing-r1-host-sampler.mjs:4-5` (`POWER_COMMAND` / `powerQuerySpec`)
   - `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs:545,1231` (spawns `powershell.exe -NoProfile -NonInteractive -Command "Add-Type -AssemblyName System.Windows.Forms; ..."`)
2. **Fixed 1000 ms non-overlapping periodic tick cadence:**
   - `calibration/region-lab/timing-feasibility-r1.proposed.json:110-112` (specifies both the PowerShell `readHost` workload AND `0, 1000, ..., 14000 ms` non-overlapping schedule with `2000 ms` freshness)
   - `calibration/region-lab/lib/timing-r1-workers-v3.mjs:8,70-76` (`COMMON_PERIODIC_TICKS` every `1000 ms`; `if (sampleInFlight)` emits `resource-skipped-tick`)
   - `calibration/region-lab/lib/timing-r1-collector-v3.mjs:186-189` (`abort('COMMON_MONITOR_OVERLAP')` on `resource-skipped-tick`)

---

## 5. Independent Physical Finding (Pre-Abort Baseline Dispatch Lateness)

Prior to the overlap abort, Cell 1 (`timer-r1-baseline-40-seed9103`, `0` parent monitoring, `0` echo IPC, `0.92%` parent ELU) cleanly dispatched **211 roots (`id = 0..210`)**:
- `earlySends = 0`, `totalDispatchRearms = 13`, `median callbackToSendMs = 0.039 ms`, `max callbackToSendMs = 0.157 ms`.
- **Full dispatched (`211`):** `min = 0.10 ms`, `p50 = 7.74 ms`, `p95 = 15.18 ms`, **`p99 = 15.73 ms`**, `max = 16.23 ms` (`141/211` roots `> 5 ms`).
- **Warmup (`119`):** `p50 = 7.60 ms`, `p99 = 15.69 ms`, `max = 16.23 ms`.
- **Observation (`92`):** `p50 = 7.74 ms`, `p99 = 15.74 ms`, `max = 15.74 ms`.
- **Wakeup quantization:** The 211 callbacks grouped into distinct timer bursts with **median single-tick burst spacing = `15.89 ms`** (matching Windows' default `15.625 ms` / 64 Hz system timer tick).
- **Significance:** This did **not** cause `COMMON_MONITOR_OVERLAP`, and Cell 1 was operationally `inconclusive`. However, it strongly indicates that even after `COMMON_MONITOR_OVERLAP` is eliminated so all 9 cells complete cleanly, unmodified Node `setTimeout` on Windows 11 (`10.0.26300`) exhibits `~15.6 ms` p99 dispatch quantization in idle `baseline-40`.

---

## 6. Narrowly Scoped Prospective Correction Proposal (For Codex Review Before Any Edit)

Because `timing-feasibility-r1.proposed.json` freezes **both** the `powershell.exe` `readHost` workload (line 110) **and** the `1000 ms` non-overlapping cadence (line 111), fixing `COMMON_MONITOR_OVERLAP` is a **prospective protocol delta (`timing-feasibility-r2.proposed.json`)** requiring Codex review and explicit Owner approval before implementation and before any fresh measured attempt. All existing thresholds (`>= 2048/1536 MiB` RAM, `>= 4` CPUs, `<= 5 ms` p99, `<= 50 ms` max, `0` early sends, `5000 ms` cleanup) remain **unchanged**.

### Recommended Option A (Cleanest & Lowest Overlap Risk): Native Win32 `GetSystemPowerStatus` Child Helper (`timing-feasibility-r2`)
- **What changes:** Replace the `powershell.exe + Add-Type System.Windows.Forms` child command (~951 ms/call) with a tiny, single-build frozen x64 Win32/C# 5 executable (or dedicated `--mode=power-status` child) that calls `kernel32.dll!GetSystemPowerStatus` directly (`Online`/`Offline`/`Unknown`, ~10–30 ms cold start vs ~951 ms for PowerShell + WinForms) while **keeping 100% of the Job Object pre-execution containment, broker IPC, `1000 ms` tick cadence (`0..14000 ms`), `2000 ms` freshness gate, and all `<= 5 ms` p99 / `<= 50 ms` max timing gates unchanged**.
- **Why recommended over a cadence-only change:** Even with **1** PowerShell query at a time in `baseline` mode, startup hit `989.77 ms` (`> 1000 ms` on Tick 4000). In `monitoring` and `messaging` modes, **2** simultaneous PowerShell processes (common resource worker + parent sampler) contend on every tick, creating high risk of exceeding even `1500 ms` or the `2000 ms` per-sample freshness limit (`callEnd - memoryCapturedAt <= 2000 ms`). A native `GetSystemPowerStatus` query eliminates the ~951 ms PowerShell/WinForms bottleneck across all 3 modes cleanly.
- **Scope:** Prospective `timing-feasibility-r2.proposed.json` + V5 containment addendum (adding the frozen native power-status child/mode, reusing the exact frozen broker architecture with fresh single-build provenance), zero changes to `timing-r1` frozen history or consumed `screen1` evidence.

### Alternative Option B (Zero Binary Changes, Higher Contention Risk): Staggered `1500 ms` Cadence Keeping `powershell.exe`
- **What changes:** Change periodic ticks from `1000 ms` to `1500 ms` (`0, 1500, 3000, ..., 13500 ms`, keeping `<= 2000 ms` inter-sample spacing and final-capture freshness unchanged, and optionally staggering parent ticks by `+750 ms` in `monitoring`/`messaging` modes so only 1 PowerShell process starts at a time).
- **Trade-off:** Zero C# recompilation, smallest JS-only prospective delta (`timing-feasibility-r2.proposed.json` + V5 worker/collector schedule constants), **but** retains `~951 ms` PowerShell calls that still carry non-trivial overlap/freshness risk under 80–220 rps load spikes.

### Strategic Question for Codex & Owner Before Implementing R2
Given the independent pre-abort `baseline-40` observation (`p99 = 15.73 ms`, `median burst spacing = 15.89 ms` at `0.92%` parent ELU):
1. Do Codex and the Owner prefer **Option A** (native `GetSystemPowerStatus` helper preserving `1000 ms` cadence) or **Option B** (`1500 ms` cadence preserving `powershell.exe`) to produce an operationally valid 9-cell timing screen (`timing-feasibility-r2`)?
2. Should `timing-feasibility-r2` run purely to obtain a formally valid 9-cell host timing classification under unchanged `<= 5 ms` p99 / `<= 50 ms` max gates (accepting `timing_not_demonstrated` if unmodified Windows `setTimeout` stays at ~15.6 ms), which then cleanly informs the next Stage 8 method decision for PostgreSQL/acceptance scheduling?

*(No code changes, broker rebuilds, receipt edits, ledger resets, preflight, or measurements have been performed. Awaiting Codex diagnostic checkpoint review.)*
