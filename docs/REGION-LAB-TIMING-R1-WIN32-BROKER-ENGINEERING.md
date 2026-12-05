# Region-Lab Timing-R1 Win32 Job-Object Broker Engineering

## Purpose & Authorization Scope

This engineering checkpoint implements the owner-approved Win32 Job-Object containment broker and isolated controlled native containment verification authorized under exact V3 containment addendum packet `calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json` (`SHA-256: 8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3`).

- **Recorded receipt:** `calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json` (`SHA-256: 8c605b4eba484e826a1a75ccd34110f871789316d72184aefd81c559e32384b2`)
- **Authorized:** Broker source implementation, single pinned compilation + binary SHA-256 freeze, Node parent adapter (`Win32JobBrokerClient` + `Win32JobContainmentBackend`), and isolated controlled native containment tests.
- **NOT authorized / NOT executed:** The 9-cell physical timing feasibility campaign (`calibration/region-lab/approval.timing-feasibility-r1.json` remains `deferred_pending_separate_authorization`, `attemptsAuthorized: 0`, `attemptConsumed: false`), V4 harness activation, PostgreSQL measurements, or Stage 8 completion.

## Architecture Summary

1. **Parent-owned compiled broker (`calibration/region-lab/native/timing-r1-win32-job-broker.cs` -> `timing-r1-win32-job-broker.exe`):**
   - Written in strict C# 5 and compiled once with pinned built-in Framework `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`4.8.9221.0`, SHA-256 `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`) using `/nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`.
   - Creates per-job Win32 Job Objects with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` ONLY (omitting `JOB_OBJECT_LIMIT_BREAKAWAY_OK` and `JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK`).
   - Isolates inherited handles via `STARTUPINFOEX` + `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` restricted strictly to per-query `NUL` stdin + stdout/stderr write pipes so children cannot inherit broker stdin/stdout control pipes.
   - Launches children with `CREATE_SUSPENDED | CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT`, assigns them to the Job Object BEFORE `ResumeThread`, and atomically terminates + closes handles if assignment fails.
   - Enforces closed 6-command JSON-line protocol (`hello`, `set-cleanup-cutoff`, `launch`, `terminate`, `verify`, `shutdown`), 4096-byte control line cap, 1024-byte combined stdout/stderr cap, `MaxConcurrentJobs = 2`, strict `--mode=power-query` vs `--mode=controlled-self-test` isolation, stdin EOF emergency cleanup (`KILL_ON_JOB_CLOSE`), and write-once immutable conservative `Stopwatch` monotonic cutoff mapping anchored to `brokerHelloTick`.
   - `verify` inspects `QueryInformationJobObject(JobObjectBasicProcessIdList)` and `WaitForSingleObject`; missing proof or post-cutoff calls fail closed (`exited: false`).

2. **Node parent broker adapter (`calibration/region-lab/lib/timing-r1-win32-broker-adapter.mjs`):**
   - Verifies both the approval receipt (`proposalSha256`, `brokerEngineeringApproved`, and `isolatedControlledNativeContainmentTestsApproved` for self-test mode) and the exact frozen source + binary SHA-256 hashes before spawning the broker.
   - Implements `Win32JobBrokerClient` and `Win32JobContainmentBackend` compatible with `ParentContainmentCoordinatorV3`'s atomic pre-execution `launchContained` / `terminate` / `verify` contract.

3. **Verification & Provenance (`docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/`):**
   - `build-win32-broker.cjs`: Single-build compiler wrapper enforcing compiler SHA-256 verification and refusing silent rebuilds if the frozen binary or provenance file exists.
   - `broker-build-provenance.json` (`SHA-256: 5fe83fa7ece4f0b0b21bda511589236d71fa866860da3424b4c9c6cf16509dec`): Pins source `5e3a98fd...` and frozen binary `04bee4e0...` (`39,424` bytes).
   - `broker-build-provenance-attempt1-failed-test5.json`: Preserved provenance from initial build attempt 1 before fixing the `BTest.PI.dwProcessId` -> `pi2.pid` typo caught by real native Test 5.
   - `run-win32-broker-native-checks.cjs` -> `win32-broker-native-checks.json` (`SHA-256: 6d4e1eed0c576e2a882905a61e07bb4386264ef72d1d5011631964117c1e004d`): `8/8` real isolated controlled native containment tests pass, `5/5` assertion-based adapter fault checks caught, `node --check` + scoped ESLint clean (`0` errors / `0` warnings), all prior V1/V2/V3/proposal/diagnostic/PG files preserved byte-for-byte.
   - `HANDOFF.md`: Detailed checkpoint handoff with all hashes, initial failures, cleanup evidence, and boundaries for Codex review.
