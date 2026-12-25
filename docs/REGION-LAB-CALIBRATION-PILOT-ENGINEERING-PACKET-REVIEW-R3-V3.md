# Region Lab Calibration Pilot R3-v3 Engineering Packet Review (`screen3`, INACTIVE)

## Summary

- **Status:** **`SCREEN3_PACKET_REVIEWED_INACTIVE`** — `screen2`'s OS Job containment blocker is now **CLOSED** offline using the natively qualified V6 Win32 Job host (`dc936f93...`, `Q1`–`Q5` 5/5 PASS). **Authorization remains INACTIVE** (`authorized: false`, `physicalExecutionAuthorized: false`, `attemptsAuthorized: 0`).
- **Packet ID:** `rl-sv-p1-r3-eng-screen3` (`RL_SV_ENG_PACKET_R3_V3`, adapter `RL-SV-P1-R3-ENG-3`)
- **Packet:** [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/packet.json)
- **Exact `packetSha256`:** `572126d6d7647061ab2b81f7594bc73c2fb3877b62bcf6fa69a48502b5ad22d7`
- **Inactive receipt:** [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/approval.engineering.json) (`cdf878d51edcb14dd4999751912cb15f7bd757658db64eb5840fb706ebafedd8`)
- **Harness (AST-checked only; NOT executed):** [Run-EngineeringQualification-v3.ps1](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/Run-EngineeringQualification-v3.ps1) (`fdd8115bcbee9bab320542c0d8eba6aca447b7793f56e8faeb2db2a98d5562b3`)
- **Unique absent temp directory:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-r3-screen3-da1b20a884a1acb24d0b54936c715c62`
- **Containment flags:** `nodeWorkerOsJobContainmentBound: true`, `physicalRuntimeAdapterBound: true`
- **OS containment scope:** `NODE_WORKER_CONTAINED_IN_QUALIFIED_V6_WIN32_JOB_AND_POWER_VIA_FROZEN_HELPER_V2` (`0x2308`, `256 MiB` Job/process commit, `ActiveProcessLimit=2`, exclusive stdout/stderr files, `NUL` stdin).

## Bugs Caught & Fixed Offline Before Physical Run

1. **PowerShell UTF-8 BOM in `qual-result.json`:** `runtime-adapter.mjs` strips optional leading `\uFEFF` without touching sealed V6 qual evidence.
2. **Handshake RTT spanning entire case:** `v6-host-adapter.mjs` uses `launchResult.handshakeEndParentNs` (or bounded ack offset) instead of reading `clock.nowNs()` after the full 40 s worker case completed.
3. **Real due-event priority ordering bug (`eng/V/deadline`):** In `v3-worker-entry.mjs`, popping strictly by `e.at` when `setTimeout` woke slightly late allowed a `serviceEnd` (`priority 1`) to run *before* a due `deadline` (`priority 0`), triggering `STUB_START_OR_OVERLAP`. Fixed by collecting all events due at `cur` and sorting by `(priority, at, order)` so deadlines always preempt completions and arrivals.

## Offline Verification & Preservation

- [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/review.tap) (`v3.test.mjs`): **5/5 PASS** (`636.6732 ms`):
  - `verifyV3ProtectedBaseline`: **224/224** protected files, V6 qual evidence, DLL `dc936f93...`, `node.exe` `58e74bf0...`, power helper `78a85817...`, and unchanged `R2_RULES_SHA256`.
  - End-to-end offline execution of all 4 engineering cases (`eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`) through `runPhysicalWorkerInProcess` + `createRuntimeAdapterV3` + `collectEngCase` → `engineeringValid: true`, `productionCalibrated: false`.
  - Pre-ledger failures (inactive receipt, consumed attempt, low RAM, AC offline) leave attempt unused.
  - Post-ledger V6 host adapter rejections (`JOB_LIMIT_READBACK_MISMATCH`, `WORKER_EXIT_NONZERO`, `CASE_WALL_TIMEOUT`, `HANDSHAKE_MISSING`, `CAPTURE_MISSING`, `DESCENDANT_LEAK`, `INCOMPLETE_CLEANUP`).
  - **10/10** baseline-gated behavioral deliberate faults (`V3_F01`–`V3_F10`).
- Retained initial failures: `run1.tap`, `run2.tap`, `run3.tap`, `run4.tap`.
- **PowerShell AST parse:** `2413` tokens, **`0` errors** (harness **never executed**).
- **Syntax checks (`node --check`):** **5/5 PASS**.
- [offline-verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/offline-verification.json): `attemptExists: false`, `runsExists: false`, `tempDirExists: false`, `authorized: false`, `productionCalibrated: false`.
- Frozen `screen1`, `screen2`, R1, R2, V5, V6 build/qual, Stage 8/9, and `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Modules Added

- [v3-worker-entry.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng-v3/v3-worker-entry.mjs)
- [v6-host-adapter.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng-v3/v6-host-adapter.mjs)
- [runtime-adapter.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng-v3/runtime-adapter.mjs)
- [v3.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-r3-eng-v3/v3.test.mjs)

## Separate Owner Authorization Statement (Required Before Activation)

To authorize activating [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v3/approval.engineering.json) and executing **at most one** bounded physical `screen3` engineering qualification run (~2–3 minutes across `eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`):

> I authorize activating only the R3-v3 `screen3` engineering qualification receipt for `docs/audit/region-lab-service-variability-r3-eng-v3/packet.json` (SHA-256 `572126d6d7647061ab2b81f7594bc73c2fb3877b62bcf6fa69a48502b5ad22d7`) and executing `Run-EngineeringQualification-v3.ps1 -Execute` once in 64-bit Windows PowerShell using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`) and frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`) across the 4 bounded engineering cases inside `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-r3-screen3-da1b20a884a1acb24d0b54936c715c62` under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 300000-ms work / 30000-ms cleanup, and 64-MiB artifact gates. No full 20-cell numerical campaign, V5 overwrite, copy to `calibration/region-lab/native/`, automatic retry, commit, or push. I understand failures after the attempt ledger is created consume that single attempt and `productionCalibrated` stays `false`.
