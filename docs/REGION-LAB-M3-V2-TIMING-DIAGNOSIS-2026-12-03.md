# M3 V2 Timing-Screen Source-Only Diagnosis — 2026-12-03

**Status:** Bounded source-only diagnosis complete (`nativeExecuted: false`, `sourceChanges: false`, `rerun: false`).  
**Run analyzed:** `timing-r2-m3-20261203-cleanup2-screen1` (`classification: "timing_not_demonstrated"`, single authorized attempt **CONSUMED**; preserved untouched).  
**Milestone state:** `S8-M0`–`S8-M2` COMPLETE; **`S8-M3` ACTIVE**; `S8-M4` WAITING; **Stage 8 INCOMPLETE** (latest full simulator accuracy unchanged: `29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Executive Summary (Evidence vs Hypotheses)

Direct forensic analysis of all **9 raw cell traces (`13,350` roots, `14,380` dispatch timer callbacks)** in `calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1/` (reproducible script: `docs/audit/region-lab-calibration-2026-11-28/m3-v2-timing-diagnosis-20261203/analyze-timing-traces.mjs`; exclusive audit JSON: `diagnosis-analysis.json`, SHA-256 `8c5d478940af2f534a85bef8184a38d18ec2770ccafdf9405a57359a197df0b4`) establishes:

1. **Directly proven — 99.6% of send lateness occurs BEFORE JavaScript callback entry (at timer wakeup), not in dispatch work:**
   - Across all `13,350` roots: `sendLateness` p50 = **`7.379 ms`**, p99 = **`15.852 ms`**, max = **`24.159 ms`**.
   - `wakeupLateness` (`finalDispatchCallbackParent - scheduledParent`): p50 = **`7.358 ms`**, p99 = **`15.812 ms`**, max = **`24.138 ms`**.
   - `callbackToSendMs` (`sentParent - finalDispatchCallbackParent`): p50 = **`0.013 ms`**, p99 = **`0.106 ms`**, max = **`1.800 ms`** (only 1 root of 13,350 exceeded `1.4 ms`).
2. **Directly proven — idle `setTimeout` wakeups are quantized onto a discrete `~16.0 ms` lattice across all 9 cells:**
   - In `baseline-220` and `monitoring-220`, `2,856` independent Poisson arrivals collapsed into only **`813` and `834` wakeup bursts** over `15,000 ms`, with **`78.4%` (`637/812`)** and **`79.0%` (`658/833`)** of consecutive inter-cluster gaps falling in **`[15.5, 16.5) ms`** (and a secondary peak at `2×` = `[31.5, 32.5) ms`).
   - Across all 9 cells, circular phase-lock (Rayleigh mean resultant length $R$) peaks sharply at **`16.008–16.044 ms`** with **$R = 0.558–0.806$** (versus $R \le 0.07$ at `15.0 ms` or `15.625 ms`).
   - Poisson arrivals landing uniformly between `~16 ms` wakeups produce a near-uniform lateness distribution on `[0, 16 ms]`: `p50 ≈ 7.3–8.0 ms`, `p75 ≈ 11.6–12.4 ms`, `p90 ≈ 14.1–14.7 ms`, `p95 ≈ 15.0–15.4 ms`, `p99 ≈ 15.0–15.9 ms`.
   - **Crucial consequence:** Even restricting strictly to **non-rearmed roots (`rearmCount === 0`)**, `p99` is already **`14.42–15.79 ms`** (`~3×` above the unchanged `<= 5 ms` gate). Fixing rearm rounding alone cannot pass the `<= 5 ms` target.
3. **Directly proven — `DeadlineTimers` early-fire rearms amplify the tail (`7.49%` of roots = `1,000 / 13,350`):**
   - `DeadlineTimers.schedule` (`calibration/region-lab/lib/timing-r1-timers.mjs:14`) passes floating-point `Math.max(0, remaining)` on first arm to Node's integer-millisecond `setTimeout`. `1,030` callbacks fired **`0.001–1.81 ms` early** (median `0.38–0.63 ms` before `scheduledParent`), triggering `Math.max(1, Math.ceil(remaining))` (`1–2 ms`) rearms.
   - Each `1–2 ms` rearm then waited another `~16 ms` wakeup quantum, shifting `rearm1+` median send lateness from `~7.4 ms` to **`15.28–15.46 ms`** in `baseline`/`monitoring` (`11.93–12.07 ms` in `messaging`). **`14 / 22` outliers `> 16.5 ms`** were `rearm === 1` roots.
4. **Directly refuted by the saved traces — CPU/ELU overload, resource/broker sampling contention, memory/GC pressure, warmup skew, and callback work are NOT the primary cause:**
   - **Highest-load mode had the LOWEST lateness:** `messaging-220` had the highest parent event-loop utilization (`15.58%` ELU vs `1.12–2.52%` in `baseline`/`monitoring`) yet achieved the **lowest** observation p50 (`6.358 ms`) and **lowest** observation p99 (`15.029 ms`).
   - **Resource query windows had LOWER lateness than non-query windows in 9/9 cells:** Median lateness during `commonResources`/`parentResources` query windows was **`2.37–6.87 ms`** vs **`6.57–8.27 ms`** outside query windows, and **`0 / 22` outliers `> 16.5 ms`** fell inside a resource query window.
   - **Why IPC activity lowered lateness:** Incoming IPC wakeups (MessagePort `echo-reply` frames in `messaging`, producing `1,407` short `0.5–1.5 ms` follow-on wakeup clusters in `messaging-220`; or Broker V5 pipe frames during resource queries) wake libuv's poll loop mid-quantum, allowing due timers to drain immediately without waiting for the next `~16 ms` timer tick.
5. **What remains UNCERTAIN (cannot be proven from saved traces alone):**
   - Exact low-level split between Windows system timer resolution (`NtQueryTimerResolution` / `GetSystemTimeAdjustment`), Windows 11 timer coalescing, and Node/libuv `GetQueuedCompletionStatusEx` integer-ms timeout behavior (explaining why the observed lattice period is `~16.01–16.04 ms` rather than exact `15.625 ms`).
   - OS-level cause of the **7 non-rearm outliers `> 16.5 ms`** (including the `24.159 ms` max in `baseline-40` root `328` after a `105.75 ms` idle gap and `monitoring-80` roots `321–322` at `18.95 / 18.84 ms` after a `35.95 ms` gap); no ETW / OS preemption or V8 GC trace is recorded.
   - Whether any candidate scheduler correction (e.g., process-scoped Windows `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION` or hybrid pacing) meets `<= 5 ms` p99 on this host without distorting CPU/ELU or measurement isolation.

---

## 2. Per-Cell Trace Metrics (All 9 Cells, `13,350` Roots)

| Pos | Cell | Mode / RPS | ELU % | Warmup p50 / p99 (ms) | Obs p50 / p99 (ms) | Full Max (ms) | `cbToSend` Max (ms) | Rearmed % (`n`) | `rearm0` p99 (ms) | `rearm1+` p50 (ms) | Clusters | Best Grid Period (ms) / $R$ | `inRes` vs `outRes` p50 (ms) |
|---:|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | `baseline-40` | baseline / 40 | 1.12 | 8.87 / 16.15 | 7.44 / 15.94 | 24.16 | 0.321 | 6.23 (33) | 15.79 | 15.42 | 382 | 16.032 / 0.737 | 3.48 vs 7.95 |
| 2 | `monitoring-80` | monitoring / 80 | 1.73 | 8.48 / 16.39 | 7.98 / 15.91 | 18.95 | 1.800 | 5.92 (63) | 15.26 | 15.46 | 601 | 16.022 / 0.803 | 4.04 vs 8.27 |
| 3 | `messaging-220` | messaging / 220 | 15.58 | 6.58 / 15.41 | 6.36 / 15.03 | 17.71 | 0.363 | 9.94 (284) | 14.42 | 12.07 | 2,320 | 16.032 / 0.806 | 2.76 vs 6.57 |
| 4 | `baseline-80` | baseline / 80 | 1.29 | 8.56 / 15.84 | 7.89 / 15.81 | 16.54 | 0.424 | 6.11 (65) | 15.23 | 15.39 | 596 | 16.044 / 0.645 | 6.87 vs 8.11 |
| 5 | `monitoring-220` | monitoring / 220 | 2.52 | 7.87 / 16.01 | 7.74 / 15.80 | 17.40 | 1.393 | 6.65 (190) | 15.16 | 15.28 | 834 | 16.008 / 0.664 | 2.37 vs 7.91 |
| 6 | `messaging-40` | messaging / 40 | 5.34 | 6.29 / 15.92 | 7.29 / 15.64 | 16.15 | 0.472 | 7.55 (40) | 15.04 | 12.02 | 523 | 16.044 / 0.769 | 3.77 vs 7.15 |
| 7 | `baseline-220` | baseline / 220 | 2.05 | 7.70 / 15.68 | 7.67 / 15.93 | 16.60 | 0.241 | 5.64 (161) | 15.10 | 15.35 | 813 | 16.018 / 0.786 | 4.79 vs 7.77 |
| 8 | `monitoring-40` | monitoring / 40 | 1.18 | 7.84 / 15.94 | 7.55 / 15.92 | 17.05 | 0.361 | 7.36 (39) | 15.49 | 15.39 | 393 | 16.034 / 0.783 | 3.29 vs 7.71 |
| 9 | `messaging-80` | messaging / 80 | 8.55 | 7.11 / 15.71 | 6.48 / 15.53 | 17.55 | 0.219 | 11.75 (125) | 14.98 | 11.93 | 1,022 | 16.024 / 0.558 | 4.40 vs 6.72 |

### Additional Quantitative Observations
- **Warmup vs observation:** Virtually identical across all 9 cells (no cold-start-only failure; observation p99 `15.03–15.94 ms`, warmup p99 `15.41–16.39 ms`).
- **Arm-loop duration:** Synchronous upfront arming of all roots at `anchor` (`timing-r2-m3-collector.mjs:368`) took `1.13–2.75 ms` at 40–80 RPS and `6.08–7.13 ms` at 220 RPS; `beginRoundTripMs` was `0.334–0.504 ms` across all 9 cells.
- **Host resources & memory:** `availableMiB` remained `2,275–2,411 MiB` across all 9 cells (well above `>= 1,536 MiB`), `parentProcessRssMiB` grew smoothly from `108` to `189 MiB` across the 9 cells, `AC Power` was `Online` throughout, and all cleanup checks passed with zero unresolved containers/RPCs.
- **Outliers `> 16.5 ms` (`22 / 13,350` roots = `0.16%`):**
  - `14 / 22` had `rearmCount === 1` (`16.50–17.71 ms`, including `monitoring-80` root `227` where `wakeupLateness = 15.77 ms` + `callbackToSendMs = 1.80 ms` = `17.57 ms`).
  - `8 / 22` had `rearmCount === 0` (`16.53–24.16 ms`): the top 3 were `baseline-40` root `328` (`24.159 ms`, `cb = 0.021 ms`, `prevGap = 105.75 ms`, `354 ms` away from any resource query) and `monitoring-80` roots `321` & `322` (`18.947 / 18.835 ms`, same cluster, `prevGap = 35.95 ms`). All `22 / 22` were outside resource query windows (`resInWin: false`).

---

## 3. Preservation & Offline Verification Confirmed

- `node calibration/region-lab/timing-feasibility-r2-m3-v2.mjs --verify-run calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1`: **`exitCode: 0`, `verified: true`, `files: 22`, `classification: "timing_not_demonstrated"`, `nativeExecuted: false`**.
- All required frozen/preserved identities verified untouched byte-for-byte by `analyze-timing-traces.mjs`:
  - V2 engineering manifest: `5eb7ba611787f4a3b631eed4f64557885cc7f99766a2e77d87a4ee9b7216f401`
  - V2 physical packet: `0e9ed1c8cfefca6472d92187bdb031d84cb81e94d74f1892182b7fe1333aef4c` (60-entry inventory `26f29d2427297a377fee60796837ca4182ecd637f15b4e7e975fc8c121ea4858`)
  - Frozen Helper V2: `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`
  - Frozen Broker V5: `4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83`
  - Run `manifest.json`: `1a5222885af046efe4b521af32ab54476343495c29193ab7290ea8ab6f5fc1ab` (`22/22` artifact hashes intact)
  - Global consumed ledger (`timing-feasibility-r2-attempt-consumed.json`) & activated V2 receipt (`approval.timing-r2-m3-v2.json`): preserved unmodified.

---

## 4. Smallest Justified Next Step (No Speculative Timing Edits)

Because `rearm === 0` roots alone already exhibit `14.42–15.79 ms` p99 lateness due to idle `setTimeout` wakeups quantizing onto a `~16.0 ms` lattice, **neither relaxing thresholds nor patching `DeadlineTimers` rearm rounding alone is justified**.

**Proposed bounded next step (source-only design first, then separately authorized micro-diagnostic):**
1. **Prepare a tiny, bounded, read-only Windows timer-resolution & wakeup micro-diagnostic proposal (source-only, independent review + separate owner authorization before any run; zero R2 workload, zero global Windows timer/power setting edits, zero R2 ledger changes):**
   - Query `NtQueryTimerResolution` / `GetSystemTimeAdjustment` (read-only) to determine whether the host's active timer interrupt interval is default `15.625 ms` vs coalesced `~16 ms`.
   - Measure actual wakeup error of: (a) stock Node `setTimeout`, vs (b) a process-scoped, non-global Windows high-resolution waitable timer (`CreateWaitableTimerExW(..., CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, ...)`, which does **not** alter global system timer/power settings like `timeBeginPeriod`), and measure CPU/ELU overhead.
2. **Only after that micro-diagnostic establishes a sub-`2 ms` p99 wakeup mechanism with bounded overhead on this Windows 11 host:** design an additive versioned scheduler correction (fixing both coarse idle wakeup quantization and `DeadlineTimers` early-fire fractional-ms rearms), run full unit/mutation/synthetic verification + independent review, freeze a fresh M3 packet, and request separate explicit owner authorization for a new physical screen.
