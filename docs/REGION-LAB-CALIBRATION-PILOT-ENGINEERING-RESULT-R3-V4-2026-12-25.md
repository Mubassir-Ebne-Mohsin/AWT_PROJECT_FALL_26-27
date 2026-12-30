# Region Lab Calibration Pilot R3-v4 `screen4` Physical Result (2026-12-25)

## Verdict (Honest Two-Layer Summary)

- **Harness execution status:** **PASS (`RL_SV_ENG_SCREEN4_RESULT_1`)** — all **4/4** real physical cases ran to clean `exitCode: 0`, `stderrBytes: 0`, zero crashes, zero leaked PIDs, rock-steady RAM, and full temp cleanup (`2m 26.5s`, run ID `screen4-20261225T082414Z`).
- **Independent authoritative `collectEngCase` verdict:** **FAIL (`engineeringValid: false`, `attemptConsumed: true`, `automaticRetry: false`, `numericalAccepted: false`, `releaseAccepted: false`, `productionCalibrated: false`)** — the screen **succeeded scientifically** by detecting **real Windows timer coarseness (`GENERATOR_LAG`)** plus two harness-accounting mismatches *before* running any 20-cell numerical campaign.
- **Do NOT retry `screen4` (`f656d4a6...`)** and **do NOT start the 20-cell campaign** without addressing the Windows timer-resolution finding.

## What Passed Physically

- **V6 Win32 Job containment:** `limitsFlags: "0x2308"` (`256 MiB` Job/process commit, `ActiveProcessLimit=2`) verified on all 4 cases; peak Job commit only **`3.69 MiB`** (`3694592–3698688` bytes); `activeAfter: 0`, `pidsAfter: 0`, `tempRemoved: true`, `tempDirectoryRemoved: true`, `tempDirAbsent: true`.
- **Host & monitoring stability:** `prelaunchAvailableMiB: 2747.859`, `minDuringAvailableMiB: 2633.043` (`>= 1536` PASS), `logicalCpus: 12`, `acStatus: Online`, `maxMonitorGapMs: 601–612 ms` (`<= 1000 ms` PASS), `monitorSamples: 49–85` per case, `totalDurationMs: 146465.806`.
- **Semantic FIFO & accounting integrity across all 2,536 real root requests:** Zero `stderr` bytes, zero `remainingBusy`, zero `remainingQueued`, zero `unresolved`, zero `earlyWakeups`, and **zero** semantic violations of slot conservation, app/stub separation, FIFO ordering, or terminal accounting.

## Per-Case Real Physical Measurements

| Case | Roots | Outcomes | `p50Ms` | `p95Ms` | `timerP99Ms` | `timerMaxMs` | `maxGapMs` | Peak Commit | `collectEngCase` Failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `eng/C/low` | 179 | 179 `SUCCESS` | `50.13` | `87.24` | `19.67` | `19.93` | `609` | `3698688` | `rttNs`, `DESCENDANT_LEAK`*, `GENERATOR_LAG` |
| `eng/V/low` | 178 | 178 `SUCCESS` | `49.53` | `91.17` | `19.56` | `20.54` | `609` | `3694592` | `rttNs`, `DESCENDANT_LEAK`*, `GENERATOR_LAG` |
| `eng/V/stress` | 1179 | 674 `SUCCESS`, 505 `DEADLINE` | `1955.82` | `1996.61` | `19.00` | `24.26` | `612` | `3694592` | `rttNs`, `DESCENDANT_LEAK`*, `GENERATOR_LAG` |
| `eng/V/deadline` | 1000 | 188 `SUCCESS`, 651 `DEADLINE`, 161 `QUEUE_FULL` | `1983.52` | `1998.92` | `19.81` | `26.38` | `601` | `3694592` | `rttNs`, `DESCENDANT_LEAK`*, `GENERATOR_LAG` |

*\*Actual leaked descendants = `0` (`activeAfter: 0`, `pidsAfter: 0` on every case).*

## Exact Three Findings Caught by `collectEngCase`

1. **Genuine Physical Finding — `GENERATOR_LAG` (Windows ~15.6 ms Timer Tick):**
   - Default Node.js `setTimeout` on Windows quantizes sleeps to ~15.6 ms, producing `timerP99Ms: 19.00–19.81 ms` and `timerMaxMs: 19.93–26.38 ms` (failing the unchanged generator-lag gate).
   - Effect on nominal timing: in `eng/C/low`, a nominal `20 ms` app + `5 ms` stub (`25 ms` total) actually executed at **`p50Ms: 50.13 ms`** (~2× nominal) because each timer stage waited for the OS tick.
   - **Implication:** Do **not** loosen the generator-lag gate. Any future physical numerical campaign needs either a high-resolution wait mechanism (e.g., busy-spin/hybrid monotonic deadline wait or Windows `timeBeginPeriod(1)`/waitable timer inside the worker) or a separately approved longer nominal target duration well above the OS tick.
2. **Harness Accounting Mismatch — `handshake.rttNs` (`305–346 ms > 50 ms`):**
   - `Run-EngineeringQualification-v4.ps1` bracketed `hsStartNs → hsEndNs` around disk `input.json` write + `node.exe` SHA-256 hashing + cold `CreateProcessW` + `Resume()`, rather than an in-process IPC round-trip (V6 uses file-based stdout/stderr).
3. **Harness Accounting Mismatch — `DESCENDANT_LEAK` (false positive):**
   - `monitor.ndjson` recorded `$tree.ActiveProcesses` (`1` = the root worker process itself), whereas `collectEngCase` defines `descendants` as child processes *excluding* the root (`Math.max(0, ActiveProcesses - 1)`). Actual cleanup verified `activeAfter: 0` and `pidsAfter: 0` on all 4 cases.

## Evidence Paths

- [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/packet.json) (`f656d4a6feb150a69cbe7208ec620c2e5de24711455784f2c2f6998ef8030ec5`, untouched)
- [approval.engineering.inactive.archive.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/approval.engineering.inactive.archive.json)
- [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/approval.engineering.json)
- [attempt.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/attempt.engineering.json)
- [run-result.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/runs/screen4-20261225T082414Z/run-result.json)
- Per-case captures (`stdout.ndjson`, `stderr.txt`, `monitor.ndjson`, `case-meta.json`) under `docs/audit/region-lab-service-variability-r3-eng-v4/runs/screen4-20261225T082414Z/{eng_C_low,eng_V_low,eng_V_stress,eng_V_deadline}/`.

## Preservation Verification

Verified read-only post-run:

- `screen4PacketMatch`: `true` (`f656d4a6...`)
- Protected files: **224 / 224** (`0` failures)
- V5 DLL (`5c7402ea...`): **INTACT (`v5Intact: true`)**
- V6 DLL (`dc936f93...`): **INTACT (`v6Intact: true`)**
- `calibration/region-lab/native/stressforge-owned-host-v6.dll`: **ABSENT (`v6CopiedToNative: false`)**
- Temp working directory: **REMOVED (`tempDirAbsent: true`)**
- `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Next Step (Owner Decision)

`screen4` successfully proved V6 Job containment, host RAM/CPU/AC stability, monitoring cadence (`<= 612 ms`), and clean 2,536-root FIFO execution on this laptop, **while proving default Node `setTimeout` (~15.6 ms tick) fails `GENERATOR_LAG`**.

Recommended options:
- **Option A (Recommended):** Prepare **R3-v5 (`screen5`)** using a **hybrid monotonic deadline timer** (coarse sleep up to `target - 18 ms`, then short `hrtime.bigint()` yield/spin for the final sub-quantum wait) + fix `descendants = Math.max(0, ActiveProcesses - 1)` + document cold-start handshake offset honestly (no gate weakening), verify offline, then run one bounded screen.
- **Option B:** Checkpoint and commit/push the complete V6 + R3 engineering evidence first, then decide whether to pursue Option A.
