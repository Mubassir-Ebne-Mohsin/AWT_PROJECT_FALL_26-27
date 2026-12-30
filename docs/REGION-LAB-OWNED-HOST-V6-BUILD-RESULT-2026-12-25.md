# Region Lab Owned Host V6 Build-Only Result (2026-12-25)

## Verdict

- **Status:** **FAIL (`COMPILER_EXIT_NONZERO:1` — `error CS1504`)**
- **Single attempt consumed:** **YES (`attemptConsumed: true`)** — `attempt.v6-build.json` and `build-result.json` are recorded; `automaticRetry: false`. **Do NOT retry packet `c97a9f2a...`.**
- **Output DLL / hash:** **None produced** (`outputDll: null`, no DLL written, zero loading/reflection occurred).
- **Native loading / qualification / physical execution:** **None** (`nativeLoaded: false`, `nativeQualified: false`, `physicalExecuted: false`).
- **Cleanup status:** **PASS** (`compilerExited: true`, `cleanupPassed: true`, `compilerDurationMs: 46.996`, `cleanupDurationMs: 0`, `childPid: 28216`).

## Exact Compiler Output & Root Cause

- **`stdout.log` (207 bytes):**
  ```text
  error CS1504: Source file 'c:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-cf9023812dc34787a6d2a93ceee089ce\OwnedHostTreeV6.cs' could not be opened ('The system cannot find the file specified. ')
  ```
- **`stderr.log`:** empty (`0` bytes).
- **Root cause:** The frozen `bound-plan.json` (`c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5`) supplied the 13th argument (the source file path) using POSIX forward slashes (`C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs`) while `workingDirectory` was set to the temporary output directory (`C:/Users/mubas/AppData/Local/Temp/stressforge-rl-v6-build-cf9023812dc34787a6d2a93ceee089ce`). Windows Framework64 `csc.exe` did not treat the forward-slash bare source argument as an absolute Windows path and instead attempted to open `OwnedHostTreeV6.cs` inside `workingDirectory`, failing with `CS1504` before parsing any C# code.
- **Not a C# syntax/code error:** `OwnedHostTreeV6.cs` was never opened or compiled. No edits were made to `OwnedHostTreeV6.cs` or `bound-plan.json`.

## Host, Timing & Monitor Telemetry

Executed standalone in Windows PowerShell 5.1 at `2026-12-25T07:55:52.591Z` – `2026-12-25T07:55:52.640Z`:

| Metric | Observed | Gate / Budget |
| --- | --- | --- |
| Prelaunch available RAM | `3680.473 MiB` | `>= 2048 MiB` (PASS) |
| Logical CPUs | `12` | `>= 4` (PASS) |
| AC power status | `Online` | `Online` required (PASS) |
| Minimum during-run RAM | `3672.398 MiB` | `>= 1536 MiB` (PASS) |
| Max monitor gap | `46.869 ms` | `<= 1000 ms` (PASS) |
| Monitor samples | `2` (`pre_spawn`, `post_exit`) | `500 ms` interval (PASS) |
| Max artifact bytes | `207` | `<= 67108864` (64 MiB) (PASS) |
| Compiler duration | `46.996 ms` | `<= 60000 ms` (PASS) |
| Cleanup duration | `0 ms` | `<= 30000 ms` (PASS) |
| Compiler exit | `exitCode: 1`, `signal: null`, `spawnError: null` | `0` required (**FAIL**) |

## Evidence Paths

- [approval.v6-build.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/approval.v6-build.json) (separate owner authorization; frozen `bound-plan.json` untouched)
- [attempt.v6-build.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/attempt.v6-build.json) (atomic consumed-attempt ledger)
- [build-result.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/build-result.json)
- [stdout.log](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/stdout.log)
- [stderr.log](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/stderr.log)
- [monitor.ndjson](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/monitor.ndjson)
- [supervisor.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/supervisor.mjs) & [supervisor.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/supervisor.test.mjs) & [supervisor-test.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/supervisor-test.tap) (7/7 offline PASS, 6/6 deliberate faults)
- [preflight-blocked.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-exec/preflight-blocked.json) (prior unused prelaunch check)

## Prior Prelaunch-Blocked Check

An earlier agent-side invocation failed closed pre-ledger on `PRELAUNCH_RAM_BELOW_2048:891.19` (`attemptConsumed: false`, zero compiler invocations). That check left the single attempt unused for the owner's subsequent standalone PowerShell run recorded above.

## Preservation Verification

Verified read-only against `docs/audit/region-lab-owned-host-v6-build-binding/bound-plan.json`:

- `bound-plan.json` SHA-256 `c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5`: **MATCH (`planShaMatch: true`)**
- Protected files verified: **224 / 224** (`0` failures — includes frozen V5 DLL `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20`, `OwnedHostTreeV6.cs` `18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db`, and Stage 8/9 evidence)
- Toolchain files verified: **3 / 3** (`0` failures — `csc.exe`, `mscorlib.dll`, `System.dll`)
- `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched; zero commits or pushes.

## Next Step

Because packet `c97a9f2a...` is **consumed**, do not retry it and do not mutate it. To compile `OwnedHostTreeV6.cs`, prepare a **fresh additive V6 build-binding v2 packet** (with a new unique output directory and **Windows backslash `\` paths** for the `csc.exe` arguments — especially the bare source path, `/reference:`, and `/out:` — so Framework64 `csc.exe` opens the pinned source file directly), verify the v2 binding offline, and obtain separate owner build-only authorization before invoking the compiler once. Native loading and qualification remain pending separate authorization.
