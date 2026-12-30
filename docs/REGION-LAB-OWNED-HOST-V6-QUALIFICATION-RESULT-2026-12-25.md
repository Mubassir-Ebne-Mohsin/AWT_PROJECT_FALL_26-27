# Region Lab Owned Host V6 Native Qualification Result (2026-12-25)

## Verdict

- **Status:** **PASS (`RL_SV_V6_NATIVE_QUAL_RESULT_1`)** — **5/5** bounded Win32 containment cases passed on the first attempt.
- **Attempt consumed:** **Yes (`attemptConsumed: true`)**, `automaticRetry: false`.
- **Native loaded / qualified:** `nativeLoaded: true`, `nativeQualified: true`.
- **Candidate DLL:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll` (`21504` bytes, SHA-256 `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`).
- **Boundaries honored:** `v5Overwritten: false`, `copiedToNativeDir: false`, zero physical calibration workload, zero commits or pushes.
- **Cleanup status:** **PASS** (`tempDirectoryRemoved: true`, `qualDirAbsent: true`, zero surviving Job PIDs across all cases).

## Case Results (`Q1`–`Q5`)

| Case | Result | Key Observed Evidence |
| --- | --- | --- |
| **Q1** (Suspended readback + clean exit) | **PASS** | `rootId: 3988`, `flags: 0x2308`, `jobCommitBytes: 268435456`, `processCommitBytes: 268435456`, `activeProcessLimit: 2`, `peakJobCommitBytes: 3698688`, `peakProcessCommitBytes: 3698688`, `exitCode: 0`, `timedOut: false`, `activeAfter: 0`, `pidsAfter: 0`, `stdout: "V6_Q1_OK\n"`, `stderrBytes: 0` |
| **Q2** (Wall-timeout auto-termination) | **PASS** | `exitCode: 124`, `timedOut: true`, `terminationError: 0`, `activeAfter: 0`, `pidsAfter: 0` |
| **Q3** (Explicit `TerminateAndVerify`) | **PASS** | `timedOut: false`, `terminationError: 0` |
| **Q4** (`ActiveProcessLimit=2` & tree kill) | **PASS** | `activePeak: 2`, 3rd concurrent process blocked (`stdout: "SPAWN3_BLOCKED:UNKNOWN"`), `terminationError: 0` |
| **Q5** (Negative contract rejections) | **PASS** | `badImageHashRejected: true`, `nonNodeImageRejected: true`, `forbiddenEnvRejected: true`, `outsideTempRejected: true` |

## Host & Timing Telemetry

Executed at `2026-12-25T08:07:47.1157916Z` – `2026-12-25T08:07:49.2280015Z` (after one sandbox-blocked `Get-CimInstance` pre-ledger failure left attempt unused):

| Metric | Observed | Gate / Budget |
| --- | --- | --- |
| Prelaunch available RAM | `2721.887 MiB` | `>= 2048 MiB` (PASS) |
| Minimum during-run RAM | `2637.828 MiB` | `>= 1536 MiB` (PASS) |
| Logical CPUs | `12` | `>= 4` (PASS) |
| AC power status | `Online` | `Online` required (PASS) |
| Max artifact bytes | `32` | `<= 67108864` (64 MiB) (PASS) |
| Monitor samples | `6` | Recorded in `monitor.ndjson` (PASS) |
| Total duration | `2069.689 ms` | `<= 60000 ms` (PASS) |
| Temp directory cleanup | `true` | Removed (PASS) |

## Evidence Paths

- [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/packet.json) (`78821455f3786ed9d38cfc70d68173c8de692de4aa9172dbcae198b0a5e17886`, untouched)
- [approval.v6-qual.inactive.archive.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/approval.v6-qual.inactive.archive.json)
- [approval.v6-qual.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/approval.v6-qual.json)
- [attempt.v6-qual.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/attempt.v6-qual.json)
- [qual-result.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/qual-result.json)
- [monitor.ndjson](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/monitor.ndjson)
- [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/review.tap) (4/4 offline tests, 8/8 deliberate faults)

## Preservation Verification

Verified read-only post-run:

- `packetShaMatch`: `true` (`78821455...`)
- `dllShaMatch`: `true` (`dc936f93...`)
- Protected files: **224 / 224** (`0` failures)
- Build v2 upstream evidence: **3 / 3** (`0` failures)
- Frozen V5 DLL (`inv03-owned-host-tree-v5.dll`, `5c7402ea...`): **INTACT (`v5Intact: true`)**
- `calibration/region-lab/native/stressforge-owned-host-v6.dll`: **ABSENT (`v6CopiedToNative: false`)**
- Temp working directory: **REMOVED (`qualDirAbsent: true`)**
- `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Next Step

With `stressforge-owned-host-v6.dll` (`dc936f93...`) natively qualified for bounded Win32 Job containment (`Q1`–`Q5`), the next step is **R3-v3 (`screen3`) runtime-adapter wiring** (closing `screen2`'s `nodeWorkerOsJobContainmentBound: false` blocker using V6's file-based stdout/stderr contract), offline testing + deliberate faults, and freezing an inactive `screen3` packet before any physical engineering run. Note: `productionCalibrated` remains `false`.
