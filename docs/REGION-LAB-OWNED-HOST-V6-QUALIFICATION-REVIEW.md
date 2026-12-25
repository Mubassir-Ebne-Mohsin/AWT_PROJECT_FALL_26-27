# Region Lab Owned Host V6 Native Qualification Packet Review (INACTIVE)

## Summary

- **Status:** **`QUAL_PACKET_REVIEWED_INACTIVE`** — prepared and verified offline; **authorization INACTIVE** (`authorized: false`, `attemptsAuthorized: 0`).
- **Packet:** [packet.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/packet.json)
- **Exact `packetSha256`:** `78821455f3786ed9d38cfc70d68173c8de692de4aa9172dbcae198b0a5e17886`
- **Format / ID:** `RL_SV_V6_NATIVE_QUAL_1` / `rl-sv-owned-host-v6-qual-1`
- **Pinned candidate DLL (never loaded):** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll` (`21504` bytes, SHA-256 `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`)
- **Pinned `node.exe`:** `C:\Program Files\nodejs\node.exe` (`v24.14.1`, `x64`, SHA-256 `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f`)
- **Pinned power helper:** `calibration\region-lab\native\timing-r2-win32-power-status-v2.exe` (`78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91`)
- **Pinned harness (AST-checked only; NOT executed):** [Run-V6NativeQualification.ps1](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/Run-V6NativeQualification.ps1) (`21172c31a9b12988735e2ffc7bb4b70da5a947c50537b89dc112e770a46e989e`)
- **Unique absent temp working dir:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-qual-b757bebe0205c9b9071570389482b765`
- **Native loads / executions:** `0` / `0` (`nativeLoaded: false`, `nativeQualified: false`).

## Qualification Test Matrix (`Q1`–`Q5`)

1. **Q1 — Clean exit & suspended readback:** Launches `node.exe -e "process.stdout.write('V6_Q1_OK\n')"` suspended; verifies before resume that `Id > 0`, `RootExited == false`, `ActiveProcesses == 1`, `ProcessIds` contains `Id`, and `GetLimits()` reads back exact `Flags == 0x2308`, `ActiveProcessLimit == 2`, `JobCommitBytes == 268435456`, `ProcessCommitBytes == 268435456`. Resumes, waits for exit `0`, verifies `ActiveProcesses == 0`, `ProcessIds.Length == 0`, `CloseVerified()`, exact stdout `"V6_Q1_OK\n"`, and empty stderr.
2. **Q2 — Wall-timeout auto-termination (`124`):** Launches sleeping `node.exe` with `workTimeoutMs=400`, `cleanupTimeoutMs=5000`; verifies `TimedOut == true`, `ExitCode == 124`, `TerminationError == 0`, `ActiveProcesses == 0`, `ProcessIds.Length == 0`, `CloseVerified()`.
3. **Q3 — Explicit `TerminateAndVerify` (`125`):** Launches sleeping `node.exe` with `workTimeoutMs=15000`, `cleanupTimeoutMs=5000`; sleeps `150 ms`, calls `TerminateAndVerify(5000)`, verifies `TimedOut == false` and `TerminationError == 0`.
4. **Q4 — `ActiveProcessLimit = 2` & tree kill:** Root `node.exe` spawns 1 sleeping child (2 active allowed), then attempts a 2nd concurrent child (3rd total — blocked by Win32 Job limit; writes `SPAWN3_BLOCKED` / `SPAWN3_EXIT`), checks `activePeak <= 2`, then calls `TerminateAndVerify(5000)` to kill the entire tree cleanly.
5. **Q5 — Negative contract rejections:** Confirms `CreateSuspended` rejects wrong `expectedImageSha256`, non-`node.exe` image, forbidden env var (`EVIL_VAR=1`), and `TEMP` outside `ownedDirectory`.

## Important Architectural Note (Exact Contract)

As implemented in `OwnedHostTreeV6.cs`, V6 uses **exclusive `stdout`/`stderr` files and `NUL` `stdin`** (not interactive stdio pipes), while adding real Win32 Job commitment/active-process limits (`0x2308`, `256 MiB`, max `2` processes), atomic suspended Job assignment, readback verification, and an explicit 4-variable environment (`SystemRoot`, `WINDIR`, `TEMP`, `TMP`). Any future R3-v3 / `screen3` worker protocol must adapt to this file/IPC contract (or explicitly amend it separately).

## Limits & Offline Verification

- **Host & budget gates:** `>= 2048 MiB` prelaunch RAM, `>= 1536 MiB` during-run RAM, `>= 4` logical CPUs, AC `Online`, `60000 ms` total wall budget, `30000 ms` cleanup budget, `64 MiB` artifact cap, `automaticRetry: false`, 64-bit PowerShell required.
- [verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/verification.json) (`verify.mjs --verify-readonly`): **PASS** — `3/3` build-v2 upstream evidence files, `224/224` protected files (incl. V5 DLL `5c7402ea...`, Stage 8/9), DLL/`node.exe`/power-helper/harness raw-byte hashes verified, `workingDirectoryAbsent: true`, `authorizationActive: false`, `attemptLedgerAbsent: true`, `nativeLoaded: false`.
- **PowerShell AST parse:** `PS_AST_TOKENS=3329`, `PS_AST_ERRORS=0` (harness **never executed**).
- [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/review.tap) (`qual.test.mjs`): **4/4 PASS** (`359.2276 ms`), including **8/8** baseline-gated behavioral deliberate faults (`Q_M1`–`Q_M8`).
- **Syntax checks (`node --check`):** **3/3 PASS** (`build-qual-packet.mjs`, `verify.mjs`, `qual.test.mjs`).
- Frozen V5, v1, build v2, Stage 8/9, and `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Separate Owner Authorization Statement (Required Before Activation)

To authorize activating [approval.v6-qual.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/approval.v6-qual.json) and executing **at most one** bounded V6 native qualification run:

> I authorize activating only the V6 native qualification approval receipt for `docs/audit/region-lab-owned-host-v6-qual/packet.json` (SHA-256 `78821455f3786ed9d38cfc70d68173c8de692de4aa9172dbcae198b0a5e17886`) and executing `Run-V6NativeQualification.ps1 -Execute` once in 64-bit Windows PowerShell to load `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll` (SHA-256 `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`) and run bounded cases Q1–Q5 inside `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-qual-b757bebe0205c9b9071570389482b765` under the unchanged 60000-ms wall / 30000-ms cleanup budgets and 2048/1536-MiB RAM, 4-CPU, AC Online, and 64-MiB artifact gates. No V5 overwrite, copy to `calibration/region-lab/native/`, physical calibration workload, automatic retry, commit, or push. I understand failures after the attempt ledger is created consume that single attempt.
