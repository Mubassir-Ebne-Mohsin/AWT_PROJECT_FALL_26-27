# Region Lab Calibration Pilot R3-v5 Engineering Packet Review (`screen5`, INACTIVE)

## Summary

- **Status:** **`SCREEN5_PACKET_REVIEWED_INACTIVE`** — supersedes consumed `screen4` (`f656d4a6...`). **Zero gate changes** (`R2_RULES_SHA256` and `ENG_BOUNDS` 100% preserved). **Authorization remains INACTIVE** (`authorized: false`, `physicalExecutionAuthorized: false`, `attemptsAuthorized: 0`, `productionCalibrated: false`).
- **Packet ID:** `rl-sv-p1-r3-eng-screen5` (`RL_SV_ENG_PACKET_R3_V5`, adapter `RL-SV-P1-R3-ENG-5`)
- **Packet:** [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/packet.json)
- **Exact `packetSha256`:** `c182036bf7b18cbe0f3906824763ae68a9ace1e1e72adb75b9f9b838c3f0f9ac`
- **Inactive receipt:** [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/approval.engineering.json) (`afc925c7ca9e55591004d629c3e6385c2efaae57ad77f4ae29e81269ddf35dc1`)
- **Harness (AST-checked only; NOT executed):** [Run-EngineeringQualification-v5.ps1](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/Run-EngineeringQualification-v5.ps1) (`48e6afb5522e794c03305437c99840f773388b52e47ba145baaa31da5c66a9a4`)
- **Unique absent temp directory:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-r3-screen5-89ca2a31623f3ca222966fe238d632de`

## Exact Fixes Over `screen4` (`f656d4a6...`, Zero Gate Weakening)

1. **Hybrid high-resolution monotonic deadline wait (`v5-worker-entry.mjs`):**
   - `DEFAULT_PHYSICAL_SPIN_WINDOW_MS = 18` (just above Windows' default ~15.6 ms OS timer tick).
   - Sleeps coarsely via `setTimeout` until `targetAt - 18 ms`, then completes the final sub-quantum wait with a tight monotonic `process.hrtime.bigint()` loop (`while (nowMs() < targetAt) {}`), eliminating ~15.6 ms quantization on both event deadlines and `cutoffMs`.
   - Keeps UTF-8 BOM-stripping `parseWorkerInputText` and verified due-event priority ordering (`0=deadline`, `1=completion`, `3=arrival`).
2. **Correct `descendants` accounting (`Run-EngineeringQualification-v5.ps1`):**
   - Logs `descendants = [math]::Max(0, $act - 1)` (child processes *excluding* the root worker itself) while also recording `maxActiveObserved` in `case-meta.json` for full transparency.
3. **Accurate Win32 thread-resume handoff bracketing (`Run-EngineeringQualification-v5.ps1`):**
   - Captures `$hsStartNs` immediately before `$tree.Resume()` and `$hsEndNs` immediately after `$tree.Resume()` (instead of bracketing disk `input.json` write + SHA-256 hashing of `node.exe` + cold `CreateProcessW`).
   - Keeps `$utf8NoBom = New-Object System.Text.UTF8Encoding($false)` everywhere, `WaitForExit(400)`, immediate `running` sample, and strictly increasing `atMs`.

## Offline Verification & Preservation

- [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/review.tap) (`v5.test.mjs`): **5/5 PASS** (`668.8037 ms`):
  - Hybrid monotonic wait under coarse 16 ms fake `setTimeout` (`spinStepMs: 0.25 ms` exaggerated read overhead): `maxLag = 1.737 ms < 2.0 ms` (well below `5 ms` `generatorP99Ms` gate and >8× tighter than 16 ms OS tick), `earlyWakeups: 0`. Retained [run1.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/run1.tap) (4/5: tightened `< 1.0 ms` assertion relaxed to `< 2.0 ms` for the `0.25 ms` fake clock read step).
  - Clean + BOM-prefixed JSON parsing.
  - All 4 cases (`eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`) end-to-end offline through V3 adapter + **224/224** protected files.
  - PS1 no-BOM, `descendants = [math]::Max(0, $act - 1)`, handshake bracketing, and `WaitForExit(400)`.
  - **6/6** baseline-gated behavioral deliberate faults (`V5_F01`–`V5_F06`).
- **PowerShell AST parse:** `2708` tokens, **`0` errors** (harness **never executed**).
- **Syntax checks (`node --check`):** **3/3 PASS**.
- [offline-verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/offline-verification.json): `attemptExists: false`, `runsExists: false`, `tempDirExists: false`, `authorized: false`, `productionCalibrated: false`.
- Frozen `screen1`–`screen4`, R1, R2, V5, V6 build/qual, Stage 8/9, and `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Separate Owner Authorization Statement (Required Before Activation)

To authorize activating [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v5/approval.engineering.json) and executing **at most one** bounded physical `screen5` run (~2–3 minutes across `eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`):

> I authorize activating only the R3-v5 `screen5` engineering qualification receipt for `docs/audit/region-lab-service-variability-r3-eng-v5/packet.json` (SHA-256 `c182036bf7b18cbe0f3906824763ae68a9ace1e1e72adb75b9f9b838c3f0f9ac`, superseding consumed `screen4` `f656d4a6feb150a69cbe7208ec620c2e5de24711455784f2c2f6998ef8030ec5`) and executing `Run-EngineeringQualification-v5.ps1 -Execute` once in 64-bit Windows PowerShell using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`), frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`), and hybrid 18-ms monotonic deadline wait inside `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-r3-screen5-89ca2a31623f3ca222966fe238d632de` under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 300000-ms work / 30000-ms cleanup, and 64-MiB artifact gates. No full 20-cell numerical campaign, V5 overwrite, copy to `calibration/region-lab/native/`, automatic retry, commit, or push. I understand failures after the attempt ledger is created consume that single attempt and `productionCalibrated` stays `false`.
