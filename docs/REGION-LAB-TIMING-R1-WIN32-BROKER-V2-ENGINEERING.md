# Region-Lab Timing-R1 Win32 Job-Object Broker V2 Engineering (Protocol V4)

## Purpose & Authorization Scope

This engineering checkpoint records the owner-approved single compilation, binary SHA-256 freeze, and isolated controlled native containment verification of the corrective Win32 Job-Object broker V2 (`timing-r1-win32-job-broker-v2.exe`) implementing exact V4 containment addendum `calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json` (`SHA-256: 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`).

- **Recorded receipt:** `calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json` (`SHA-256: c5a8cb1605a04fa6f682b17c99e9d21f32b66776caeb29ae6111f7cebaf24777`)
- **Frozen binary:** `calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe` (`42,496` bytes, `SHA-256: 3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f`) compiled ONCE cleanly (`exitCode: 0`, `0` warnings) from unchanged reviewed C# 5 source `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs` (`SHA-256: 145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8`) with pinned Framework `csc.exe 4.8.9221.0` (`46809206...`).
- **Build provenance:** `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json` (`SHA-256: ae5ab963ab49461b35532913b132df9cf7899208ed1a7fde44e242b38b0f91c0`).
- **Verification audit:** `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-native-checks.json` (`SHA-256: f650c91951fc9f3e927fc7da1babeb2488d06004618d153a34d2a789f111cc97`): `18/18` synthetic tests + `8/8` isolated controlled native V2 containment tests pass, `7/7` assertion-based adapter fault checks caught, `node --check` + scoped ESLint `0/0`, `0` lingering broker/test PowerShell processes, and full byte-for-byte preservation including all 10 frozen V3 broker files (`04bee4e0...`) and prior V2 audits (`987f947d...`, `b782a51f...`).
- **NOT authorized / NOT executed:** Harness V4 integration, the 9-cell physical timing feasibility screen (`approval.timing-feasibility-r1.json` remains `deferred_pending_separate_authorization`, `attemptsAuthorized: 0`, `attemptConsumed: false`), PostgreSQL measurements, or Stage 8 completion.
- **Detailed handoff:** `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/HANDOFF-NATIVE.md`.
