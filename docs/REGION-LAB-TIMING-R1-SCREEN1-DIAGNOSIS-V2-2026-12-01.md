# Stage 8 Corrected Diagnosis V2: Consumed `timing-r1-20261201-screen1` (`COMMON_MONITOR_OVERLAP`)

- **Date:** 2026-12-01
- **Owner / Author:** Antigravity (sole Stage 8 implementation owner)
- **Addresses Codex review:** `docs/CODEX-SCREEN1-DIAGNOSIS-REVIEW-2026-12-01.md` (`396fe1b0...`) — findings R1, R2, and R3
- **Preserved prior diagnosis (untouched):** `docs/REGION-LAB-TIMING-R1-SCREEN1-DIAGNOSIS-2026-12-01.md` (`5256d25d...`), `analyze-screen1.mjs` (`69ea7ff0...`), `diagnosis-evidence.json` (`43b9af77...`), `HANDOFF.md` (`513bc47c...`)
- **Consumed run (read-only, 13/13 manifest files verified):** `calibration/region-lab/timing-feasibility-runs/timing-r1-20261201-screen1` (`report.json` `076ab7ea...`; consumption ledger `timing-feasibility-r1-attempt-consumed.json` `09f2c813...`)
- **Versioned v2 analyzer & evidence:**
  - `docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-v2-20261201/analyze-screen1-v2.mjs`
  - `docs/audit/stage8-antigravity-takeover/checkpoint3-diagnosis-v2-20261201/diagnosis-v2-evidence.json`
- **Status:** **Stage 8 remains INCOMPLETE.** No code edits, compilation, native execution, preflight, measurement, receipt activation, ledger reset, threshold relaxation, commit, or push occurred. Historical simulator accuracy (`29 passed, 9 failed, 4 inconclusive of 42`) remains unchanged and separate.

---

## 1. Corrections Applied from Codex Review (R1, R2, R3)

1. **R1 — Duration labels & invalid lower bound corrected:**
   - The `888.67–989.77 ms` durations (`callEnd - callStart` in `calibration/region-lab/lib/timing-r1-native-v3.mjs:812-828`) measure the **complete host-sampler lifecycle** (memory capture + contained launch/registration + child execution/output + exit verification + cleanup), **not** isolated cold PowerShell startup or PowerShell API execution time.
   - The v1 label `minInFlightDurationAtOverlapMs = 1013.5146 ms` and the claim that Tick `4000` took `>= 1013.51 ms` (or `> 1000 ms`) were **mathematically invalid**. Actual Tick `4000` start was never recorded in `commonResources`. Because any deadline-respecting start satisfies `actualStart >= plannedTarget` (`7420.5753 ms`), `skipped.atWorker - plannedTarget = 8434.0899 - 7420.5753 = 1013.5146 ms` is an **upper bound** on elapsed time since actual Tick `4000` start (`elapsedSincePlannedTick4000TargetMs`), **not** a lower bound.
   - **Synthetic assertion verified in `analyze-screen1-v2.mjs`:** For logical counterexample `hypotheticalStart = 7420.5753 + 20 = 7440.5753 ms` (not a reconstructed actual start), elapsed time at `8434.0899 ms` is `993.5146 ms < 1000 ms` even though `8434.0899 - 7420.5753 = 1013.5146 ms > 1000 ms`. Treating `1013.5146 ms` as a lower bound fails an explicit `assert.AssertionError`.
   - `sampleInFlight` (`calibration/region-lab/lib/timing-r1-workers-v3.mjs:67-87`) spans the entire sampling promise and `.finally()` settlement. `broker.shutdown.reply.reqId = 19` is consistent with a broker query lifecycle across pre-anchor + ticks `1000..4000` + cleanup, but is **not** a per-command timestamped trace proving exact child execution state at `8434.0899 ms`.
2. **R2 — Causal claims bounded strictly to observations:**
   - `eluDelta.utilization = 0.00922` (`0.92%`) measures parent Node event-loop activity only, **not** host/system or process CPU utilization; `12` logical CPUs is capacity count only, not proof of zero OS scheduling pressure.
   - Completed samples met all recorded RAM (`2122.53–2562.74 MiB`) and AC (`true`) gates, with **zero recorded resource/power gate failures in completed samples**. Because the unfinished Tick `4000` sample and host CPU/contention were not recorded, RAM, CPU, AC, and transient host contention are **not** causally ruled out.
   - Partial pre-abort dispatch observations (`211` sent roots, `p99 = 15.7271 ms`, invalid early-aborted prefix) now report the **full unfiltered distribution of all `156` inter-burst spacings** (`nearest-rank p50 = 30.8513 ms`, exact median `30.9175 ms`, range `14.4520–160.1945 ms`) alongside the `14–17.5 ms` cluster subset (`75/156`, conditional median `15.8896 ms`). Windows timer granularity is labeled strictly as an **unverified hypothesis**, baseline still includes common resource-worker monitoring, no prediction is made that a fresh full screen must fail, and the `<= 5 ms` p99 / `<= 50 ms` max gates remain unchanged.
3. **R3 — Prospective native-helper option framed strictly as an unmeasured candidate:**
   - All `10–30 ms` latency claims and "zero contention risk" guarantees from v1 are withdrawn. A lightweight native Win32 `GetSystemPowerStatus` query is strictly an **unmeasured prospective R2 engineering candidate** preserving the `1000 ms` cadence and unchanged gates, requiring exact architecture specification, owner approval, and later isolated controlled native validation.

---

## 2. Observed Facts (Verified Directly from 13 Saved Run Files)

### 2.1 Preservation & Run Metadata
- All `13/13` files in `timing-r1-20261201-screen1/manifest.json` pass byte-for-byte SHA-256 verification via `verifySavedTimingRunV3`.
- Consumption ledger `timing-feasibility-r1-attempt-consumed.json` (`09f2c813...`) records `runId: "timing-r1-20261201-screen1"`, `consumedAt: "2026-12-01T13:27:27.391Z"`, `proposalSha256: "d8f0cd26..."`.
- `report.json` (`076ab7ea...`): `classification: "inconclusive"`, `abortReason: "INVALID_CELL"`, `sourceStable: true`. Cell 1 (`timer-r1-baseline-40-seed9103`) aborted at `5014.54 ms` after anchor (`endParent = 8435.4727 ms`, `anchorParent = 3420.9328 ms`); Cells 2–9 are recorded `notExecuted: true`.
- Clock origin skew between parent, resource worker, and echo worker: `0 ms`.

### 2.2 Complete Host-Sampler Lifecycle Durations (`callEnd - callStart`)
In `calibration/region-lab/lib/timing-r1-native-v3.mjs:812-828`, `callStart` is recorded before `readMem()` and `callEnd` is recorded after `cleanupScope()` completes exit verification. Across the 5 completed host-sampler lifecycles (1 registration preflight + 4 Cell 1 ticks `0, 1000, 2000, 3000`):

| Sample | Planned Target (worker ms) | `callStart` (ms) | `callEnd` (ms) | Complete Lifecycle `callEnd - callStart` (ms) | Start Delay After Target (ms) | Headroom Before Next 1000 ms Target (ms) | Available RAM (MiB) | AC Power | Valid / Cleanup |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|
| Registration preflight | — | `196.2310` | `1159.3993` | `963.1683` | — | — | `2562.7422` | `true` | `true` / `true` |
| Cell 1 Tick `0` (pre-anchor) | pre-anchor | `2429.8431` | `3419.6084` | `989.7653` | — | — | `2245.8789` | `true` | `true` / `true` |
| Cell 1 Tick `1000` | `4420.5753` | `4421.7494` | `5352.8668` | `931.1174` | `+1.1741` | `67.7085` | `2195.1250` | `true` | `true` / `true` |
| Cell 1 Tick `2000` | `5420.5753` | `5420.8441` | `6309.5096` | `888.6655` | `+0.2688` | `111.0657` | `2161.1016` | `true` | `true` / `true` |
| Cell 1 Tick `3000` | `6420.5753` | `6424.7122` | `7408.8076` | `984.0954` | `+4.1369` | `11.7677` | `2122.5313` | `true` | `true` / `true` |

- **Summary of 5 completed host-sampler lifecycles:** min `888.6655 ms`, mean `951.3624 ms`, max `989.7653 ms`.
- **Observed worker-send & IPC latencies on completed samples:** `workerSendOverheadMs` `0.2754–0.5237 ms`, `ipcDeliveryMs` `0.0428–0.1962 ms`.
- **Recorded resource/power gates on completed samples:** `0` recorded gate failures (`>= 2048 MiB` preflight, `>= 1536 MiB` during cell, `12 >= 4` logical CPUs, `acPower === true` on all 5 completed samples).

### 2.3 Initiating Overlap Trigger vs. Downstream Early-Abort Consequences
- **Initiating trigger (exact code paths):**
  1. `calibration/region-lab/lib/timing-r1-workers-v3.mjs:67-87`: `sampleInFlight` is set `true` before calling `sampler.sample(...)` and cleared only in `.finally()`. When Tick `5000` fired at `atWorker = 8434.0899 ms` (`+13.5146 ms` after planned Tick `5000` target `8420.5753 ms`), `sampleInFlight` was still `true` from the unsettled Tick `4000` sample promise, so lines `72-75` emitted `resource-skipped-tick`.
  2. `calibration/region-lab/lib/timing-r1-collector-v3.mjs:186-189`: On receiving `resource-skipped-tick` at `atParent = 8434.2396 ms` (`0.1497 ms` IPC), the parent recorded `skippedTicks[0]` and called `abort('COMMON_MONITOR_OVERLAP')`.
  3. **Elapsed-time bound at overlap:** Planned Tick `4000` target was `7420.5753 ms`. `elapsedSincePlannedTick4000TargetMs = 8434.0899 - 7420.5753 = 1013.5146 ms`. Because actual Tick `4000` start was not recorded and satisfies `actualStart >= 7420.5753`, `1013.5146 ms` is strictly an **upper bound** on elapsed duration since actual Tick `4000` start, not a lower bound.
  4. **Broker containment & cleanup:** `raw.cleanupComplete = true`, `cleanup.durationMs = 26.6334 ms` (within `5000 ms` cutoff), `broker.shutdown.exitCode = 0`, `inBudgetVerified = true`, `unresolvedContainers = 0`, `broker.shutdown.reply.reqId = 19`.
- **Downstream consequences of the early abort at `5014.54 ms` (of `15000 ms` planned):**
  - `send chronology` & `missing sends`: `211` roots (`id 0..210`) were sent before abort; the remaining `308` roots (`id 211..518`) were cancelled starting at `8434.4319 ms` (`0.19 ms` after abort).
  - `insufficient observation roots`: Only `92` observation-window roots (`[3000, 13000)`) were dispatched before abort (`< 200` minimum).
  - `end deadline`, `cell-end trace: missing due callback`, `cell-end trace: unexpected cancel on due timer`: The `cell-end` timer (`anchor + 15000 ms`) was cancelled at `8435.2768 ms` during abort cleanup.
  - `common: missing planned tick`: Ticks `4000..14000` did not complete after Tick `5000` aborted the cell.
  - `common: final capture freshness gap`: Last completed capture was Tick `3000` at `memoryCapturedAt = 6424.7148 ms`; `endParent = 8435.4727 ms` gave a gap of `2010.7579 ms` (`> 2000 ms` limit) because Tick `4000` never completed before abort.
  - `remainingCellsNotExecuted = 8`: Operational failure stops subsequent cells per protocol `failPolicy`.

### 2.4 Observed Partial Pre-Abort Dispatch Data (Invalid Early-Aborted Prefix)
- Scope: `211` dispatched roots (`119` warmup, `92` observation) from aborted `timer-r1-baseline-40-seed9103`. **Not a valid full-cell acceptance result.** Note that `baseline` mode still runs common resource-worker monitoring.
- Dispatch lateness (`sentParent - scheduledParent`): `0` early sends, `13` total dispatch rearms, `min = 0.0977 ms`, `p50 = 7.7366 ms`, `p75 = 12.3346 ms`, `p90 = 14.3397 ms`, `p95 = 15.1757 ms`, `p99 = 15.7271 ms`, `max = 16.2260 ms` (`141/211 > 5 ms`, `14/211 > 15 ms`). Callback-to-send overhead: median `0.0386 ms`, max `0.1573 ms`.
- Parent Node event-loop utilization only: `eluDelta.utilization = 0.00922` (`0.92%`); `beginRoundTripMs = 0.5695 ms`.
- Wakeup burst spacings (grouping callback entries separated by `<= 2 ms` yields `157` bursts and `156` inter-burst spacings):
  - **Full unfiltered distribution (`n = 156`):** `min = 14.4520 ms`, `p25 = 15.9099 ms`, **nearest-rank `p50 = 30.8513 ms`** (exact median `30.9175 ms`), `p75 = 32.0855 ms`, `p90 = 63.1781 ms`, `max = 160.1945 ms`.
  - **Conditional `14–17.5 ms` band subset (`n = 75` of `156`, `48.08%`):** conditional median `15.8896 ms`. Preselecting this band cannot independently establish OS timer resolution or prove the cause of dispatch lateness.

---

## 3. Missing Evidence (What `screen1` Did Not Record)

1. **Unrecorded Tick `4000` start time:** `commonResources` only stores completed samples, so Tick `4000`'s actual `callStart` is unknown.
2. **Unpartitioned sampler sub-phases:** `timing-r1-native-v3.mjs:812-828` records `callStart`, `memoryCapturedAt`, and `callEnd`, without per-phase timestamps separating `readMem`, broker `launch`/`resume` IPC, child process startup/CLR/API execution, exit verification, and `cleanupScope`.
3. **No timestamped per-RPC broker trace:** `broker.shutdown.reply.reqId = 19` does not prove which exact broker command or child phase was executing at `8434.0899 ms`.
4. **No host/process CPU utilization or scheduler contention telemetry:** Neither system CPU utilization, process CPU utilization, nor transient OS scheduling pressure during ticks `0..4000` was measured.
5. **No OS timer-resolution probe or monitoring-off baseline control:** OS timer resolution was not queried, and `baseline` still ran common resource-worker monitoring.
6. **No isolated measurement of any R2 replacement helper:** Neither lightweight Win32 `GetSystemPowerStatus` lifecycle latency nor its host contention footprint has been measured yet.

---

## 4. Hypotheses (Strictly Separated from Observed Facts)

- **H1 (Sampler lifecycle overhead dominance — plausible, unpartitioned):** Launching `powershell.exe` and executing `Add-Type -AssemblyName System.Windows.Forms` on each 1000 ms tick may dominate the observed `888.67–989.77 ms` complete host-sampler lifecycle, leaving narrow headroom (`11.77–111.07 ms` on completed ticks `1000–3000`) before the next 1000 ms target. Testing this requires isolated sub-phase or candidate lifecycle measurement.
- **H2 (Windows timer granularity / monitoring interaction on partial prefix — unverified hypothesis):** Default Windows timer granularity and/or concurrent host activity from common resource-worker monitoring may contribute to the observed partial-prefix lateness (`p99 = 15.7271 ms`). This does **not** prove how a full valid screen will behave and does **not** justify relaxing the `<= 5 ms` p99 or `<= 50 ms` max gates.
- **H3 (Prospective R2 lightweight native power-status candidate — unmeasured):** Replacing per-tick `powershell.exe + System.Windows.Forms` with a tiny single-purpose Win32 `GetSystemPowerStatus` executable inside the existing Job Object broker containment model is a prospective R2 engineering candidate that preserves the `1000 ms` cadence and all existing timing, resource, and cleanup gates. **No latency or contention-free guarantee is claimed**; see `calibration/region-lab/timing-feasibility-r2.proposed.json` and `docs/REGION-LAB-TIMING-FEASIBILITY-R2-PROPOSAL.md` for the concrete engineering-only specification and required isolated native validation plan.
