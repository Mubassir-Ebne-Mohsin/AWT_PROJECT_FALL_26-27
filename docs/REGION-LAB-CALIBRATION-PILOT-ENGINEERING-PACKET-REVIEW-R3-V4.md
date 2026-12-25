# Region Lab Calibration Pilot R3-v4 Engineering Packet Review (`screen4`, INACTIVE)

## Summary

- **Status:** **`SCREEN4_PACKET_REVIEWED_INACTIVE`** — supersedes consumed `screen3` (`572126d6...`, PS5.1 UTF-8 BOM defect). **Authorization remains INACTIVE** (`authorized: false`, `physicalExecutionAuthorized: false`, `attemptsAuthorized: 0`).
- **Packet ID:** `rl-sv-p1-r3-eng-screen4` (`RL_SV_ENG_PACKET_R3_V4`, adapter `RL-SV-P1-R3-ENG-4`)
- **Packet:** [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/packet.json)
- **Exact `packetSha256`:** `f656d4a6feb150a69cbe7208ec620c2e5de24711455784f2c2f6998ef8030ec5`
- **Inactive receipt:** [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/approval.engineering.json) (`3d3afe5089e3829015f018bc6aca71e6388089273e06884502b2e5a719c32dc0`)
- **Harness (AST-checked only; NOT executed):** [Run-EngineeringQualification-v4.ps1](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/Run-EngineeringQualification-v4.ps1) (`d5b7a78fb19b923479ef2a462f0147d5f6e18961a3a3709b9471468c4e18389e`)
- **Unique absent temp directory:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-r3-screen4-a65639530897a97d6925bbe115ae772c`

## Exact Fixes Over Consumed `screen3` (`572126d6...`)

1. **No-BOM UTF-8 everywhere in PS5.1:** `Run-EngineeringQualification-v4.ps1` uses `$utf8NoBom = New-Object System.Text.UTF8Encoding($false)` for every write (`input.json`, `attempt.engineering.json`, `monitor.ndjson`, `case-meta.json`, `run-result.json`). Zero `[System.Text.Encoding]::UTF8` calls remain (enforced by test & deliberate fault `V4_F03`).
2. **Defense-in-depth BOM stripping in worker:** `v4-worker-entry.mjs` parses via `parseWorkerInputText(text)` (strips optional leading `\uFEFF` before `JSON.parse`), keeping the verified due-event priority ordering (`0=deadline`, `1=completion`, `3=arrival`).
3. **Improved monitor & handshake telemetry:** Immediate `running` monitor sample right after `Resume()`, `WaitForExit(400)` polling for ~500 ms effective cadence, strictly increasing `atMs`, and per-case `case-meta.json` recording `handshakeStartParentNs`, `handshakeEndParentNs`, and V6 peak commit metrics.

## Offline Verification & Preservation

- [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/review.tap) (`v4.test.mjs`): **4/4 PASS** (`619.0624 ms`) — clean + BOM-prefixed JSON parsing, all 4 cases (`eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`) end-to-end offline through V3 adapter + **224/224** protected files, PS1 no-BOM/`WaitForExit(400)`/immediate-`running`/strict-`atMs` checks, and **6/6** behavioral deliberate faults (`V4_F01`–`V4_F06`).
- **PowerShell AST parse:** `2657` tokens, **`0` errors** (harness **never executed**).
- **Syntax checks (`node --check`):** **3/3 PASS**.
- [offline-verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/offline-verification.json): `attemptExists: false`, `runsExists: false`, `tempDirExists: false`, `authorized: false`, `productionCalibrated: false`.
- Frozen `screen1`, `screen2`, `screen3`, R1, R2, V5, V6 build/qual, Stage 8/9, and `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Separate Owner Authorization Statement (Required Before Activation)

To authorize activating [approval.engineering.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-service-variability-r3-eng-v4/approval.engineering.json) and executing **at most one** bounded physical `screen4` engineering qualification run (~2–3 minutes across `eng/C/low`, `eng/V/low`, `eng/V/stress`, `eng/V/deadline`):

> I authorize activating only the R3-v4 `screen4` engineering qualification receipt for `docs/audit/region-lab-service-variability-r3-eng-v4/packet.json` (SHA-256 `f656d4a6feb150a69cbe7208ec620c2e5de24711455784f2c2f6998ef8030ec5`, superseding consumed `screen3` `572126d6d7647061ab2b81f7594bc73c2fb3877b62bcf6fa69a48502b5ad22d7`) and executing `Run-EngineeringQualification-v4.ps1 -Execute` once in 64-bit Windows PowerShell using the qualified V6 Win32 Job host (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`) and frozen power helper (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`) across the 4 bounded engineering cases inside `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-r3-screen4-a65639530897a97d6925bbe115ae772c` under the unchanged 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor, 300000-ms work / 30000-ms cleanup, and 64-MiB artifact gates. No full 20-cell numerical campaign, V5 overwrite, copy to `calibration/region-lab/native/`, automatic retry, commit, or push. I understand failures after the attempt ledger is created consume that single attempt and `productionCalibrated` stays `false`.
