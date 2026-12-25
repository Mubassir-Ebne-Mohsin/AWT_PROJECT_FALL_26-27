# Region Lab Calibration Pilot R3-v5 `screen5` Physical Engineering Qualification Result (2026-12-25)

## Verdict

- **Overall Status:** **PASS — `engineeringValid: true` across ALL 4/4 cases (`failures: []`)** under **unchanged** R1/R2/R3 rules and gates.
- **Run ID:** `screen5-20261225T083225Z` (`RL_SV_ENG_SCREEN5_RESULT_1`, `2m 26.4s`, `exitCode: 0`, `stderrBytes: 0`).
- **Attempt consumed:** **Yes (`attemptConsumed: true`)**, `automaticRetry: false`.
- **Separate status flags (preserved honestly):**
  - `engineeringValid`: **`true`** (4/4 cases passed unchanged `collectEngCase` with `allowedMode: 'PHYSICAL'`)
  - `numericalAccepted`: **`false`** (20-cell numerical campaign not run)
  - `releaseAccepted`: **`false`**
  - `productionCalibrated`: **`false`**

## Per-Case Real Physical Results (`collectEngCase`, `allowedMode: 'PHYSICAL'`)

| Case | Offered | Success / DL / QF | `p50Ms` | `p95Ms` | `timerP99Ms` (≤5) | `timerMaxMs` (≤50) | `maxGapMs` (≤1000) | `rttUs` (≤50000) | Peak Commit | `failures` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `eng/C/low` | 155 | 155 / 0 / 0 | **`25.04`** | `43.24` | **`2.70`** | **`4.49`** | `620` | `1867.7` | `3.52 MiB` | `[]` (**PASS**) |
| `eng/V/low` | 158 | 158 / 0 / 0 | **`22.07`** | `57.78` | **`1.22`** | **`1.39`** | `606` | `80.1` | `3.52 MiB` | `[]` (**PASS**) |
| `eng/V/stress` | 1009 | 1009 / 0 / 0 | **`72.29`** | `195.88` | **`1.17`** | **`8.02`** | `600` | `83.7` | `3.53 MiB` | `[]` (**PASS**) |
| `eng/V/deadline` | 887 | 524 / 239 / 124 | **`1927.08`** | `1994.28` | **`1.03`** | **`5.00`** | `595` | `77.4` | `3.52 MiB` | `[]` (**PASS**) |

### Before vs. After Hybrid 18 ms Monotonic Wait (`screen4` vs `screen5`, Zero Gate Changes)

| Case | `screen4` `p50Ms` (default `setTimeout`) | `screen5` `p50Ms` (hybrid 18 ms wait) | `screen4` `timerP99Ms` | `screen5` `timerP99Ms` |
| --- | --- | --- | --- | --- |
| `eng/C/low` (nominal `20+5=25 ms`) | `50.13 ms` | **`25.04 ms`** | `19.67 ms` | **`2.70 ms`** |
| `eng/V/low` | `49.53 ms` | **`22.07 ms`** | `19.56 ms` | **`1.22 ms`** |
| `eng/V/stress` | `1955.82 ms` (505 DL) | **`72.29 ms` (0 DL)** | `19.00 ms` | **`1.17 ms`** |
| `eng/V/deadline` | `1983.52 ms` (651 DL) | **`1927.08 ms` (239 DL)** | `19.81 ms` | **`1.03 ms`** |

## Host, Containment & Cleanup Telemetry

- `prelaunchAvailableMiB`: `2788.355` (`>= 2048` PASS)
- `minDuringAvailableMiB`: `2656.945` (`>= 1536` PASS)
- `logicalCpus`: `12` (`>= 4` PASS), `acStatus`: `Online` (PASS)
- `limitsFlags`: `"0x2308"` on all 4 cases (`256 MiB` Job/process commit, `ActiveProcessLimit=2`)
- `activeAfter`: `0`, `pidsAfter`: `0`, `maxActiveObserved`: `2` (root + conhost/runtime helper accounted correctly; zero leaks), `earlyWakeups`: `0`, `remainingBusy`: `false`, `remainingQueued`: `0`, `unresolved`: `0`
- `totalDurationMs`: `146379.743` (`<= 300000` PASS)
- `tempRemoved`: `true` (all 4 cases), `tempDirectoryRemoved`: `true`, `tempDirAbsent`: `true`

## Evidence Paths

- [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/packet.json) (`c182036bf7b18cbe0f3906824763ae68a9ace1e1e72adb75b9f9b838c3f0f9ac`, untouched)
- [approval.engineering.inactive.archive.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/approval.engineering.inactive.archive.json)
- [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/approval.engineering.json)
- [attempt.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/attempt.engineering.json)
- [run-result.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/runs/screen5-20261225T083225Z/run-result.json)
- Per-case captures (`stdout.ndjson`, `stderr.txt`, `monitor.ndjson`, `case-meta.json`) under `docs/audit/region-lab-service-variability-r3-eng-v5/runs/screen5-20261225T083225Z/{eng_C_low,eng_V_low,eng_V_stress,eng_V_deadline}/`.

## Preservation Verification

Verified read-only post-run:

- `screen5PacketMatch`: `true` (`c182036b...`)
- Protected files: **224 / 224** (`0` failures)
- V5 DLL (`5c7402ea...`): **INTACT (`v5Intact: true`)**
- V6 DLL (`dc936f93...`): **INTACT (`v6Intact: true`)**
- `calibration/region-lab/native/stressforge-owned-host-v6.dll`: **ABSENT (`v6CopiedToNative: false`)**
- Temp working directory: **REMOVED (`tempDirAbsent: true`)**
- `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Next Step

This laptop is now **engineering-qualified (`screen5` 4/4 PASS)** to collect trustworthy sub-5 ms timing observations under real Win32 Job containment (V6).

Note that `numericalAccepted`, `releaseAccepted`, and `productionCalibrated` remain **`false`**. Possible next steps:
1. Commit/push a clean checkpoint of the completed V6 + `screen5` engineering qualification milestone.
2. Separately plan and authorize the bounded **20-cell numerical calibration campaign** (reusing the qualified V6 host + hybrid 18 ms monotonic wait).
