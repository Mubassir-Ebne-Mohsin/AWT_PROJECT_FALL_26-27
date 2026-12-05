# Timing-R1 Win32 Job-Object Broker Engineering & Isolated Native Containment Handoff

- **Date:** 2026-11-30
- **Owner authorization:** Explicit user approval for exact V3 containment packet `calibration/region-lab/timing-feasibility-r1-win32-containment-v3.proposed.json` (`SHA-256: 8eac28cce4f9d980f0ef9f68fa323a813c470b4642be56de9237c2897ae45be3`) — **broker engineering and isolated controlled native containment tests only**.
- **Repository HEAD:** `f22701d` (all work local/uncommitted; no commit/push).
- **Physical 9-cell timing screen:** **NOT EXECUTED / NOT AUTHORIZED** (`approval.timing-feasibility-r1.json` remains `measurementExecution: "deferred_pending_separate_authorization"`, `attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Stage 8 status:** **INCOMPLETE**.

---

## 1. Submitted Files & Exact SHA-256 Hashes

| Artifact | Path | SHA-256 |
|---|---|---|
| Approval receipt (V3 containment engineering + isolated native tests) | `calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v3.json` | `8c605b4eba484e826a1a75ccd34110f871789316d72184aefd81c559e32384b2` |
| C# 5 Win32 Job-Object broker source | `calibration/region-lab/native/timing-r1-win32-job-broker.cs` | `5e3a98fd518ef21a3537329c9e302bd83aa12428da789bddd4891c85e42bbe1c` |
| Frozen compiled x64 broker binary (`39,424` bytes) | `calibration/region-lab/native/timing-r1-win32-job-broker.exe` | `04bee4e0a56baeceb0769cc6f46795d227350fbcbd6d278b8dffae4da0524871` |
| Node parent broker client & `Win32JobContainmentBackend` adapter | `calibration/region-lab/lib/timing-r1-win32-broker-adapter.mjs` | `0afc5b7272d845dd0a85083aa7463cbad9120173fa4f9a2b2a72c89149d2dc79` |
| Isolated controlled native containment test suite (8 tests) | `calibration/region-lab/test/timing-r1-win32-broker-native.test.mjs` | `f5a23da2bf34daf8ffd26084cdfc2c14f5001920709ac528f4b8879f23661bc8` |
| Single-build provenance compiler runner (refuses silent rebuilds) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/build-win32-broker.cjs` | `7d9a996b45fde28743180b886a36373b1da62510bcf651b9676fc4d3de303b3d` |
| Archived initial failed build provenance (attempt 1, failed Test 5) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/broker-build-provenance-attempt1-failed-test5.json` | `d42791b2c2efd26ee5635865007b770d80d550db8a3abe42e44e16bc00150f1c` |
| Final frozen build provenance record | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/broker-build-provenance.json` | `5fe83fa7ece4f0b0b21bda511589236d71fa866860da3424b4c9c6cf16509dec` |
| Exclusive verification runner | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/run-win32-broker-native-checks.cjs` | `f64cd1e04567ab7d126a4ce815fd53df5639c35914cd64348fd6a9acdbc2d07d` |
| Immutable verification audit output (`{ flag: 'wx' }`) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/win32-broker-native-checks.json` | `6d4e1eed0c576e2a882905a61e07bb4386264ef72d1d5011631964117c1e004d` |

---

## 2. Build Provenance (Verified Compiler, Single Frozen Binary)

- **Compiler:** `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe`
- **Version:** `Microsoft (R) Visual C# Compiler version 4.8.9221.0 for C# 5`
- **Compiler SHA-256:** `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`
- **Exact args:** `["/nologo","/target:exe","/platform:x64","/optimize+","/warnaserror+","/debug-","/out:calibration\\region-lab\\native\\timing-r1-win32-job-broker.exe","calibration\\region-lab\\native\\timing-r1-win32-job-broker.cs"]`
- **Result:** `exitCode: 0`, `stdout: ""`, `stderr: ""`, `39,424` bytes, `deterministicBinaryRebuilds: false`, `reproducibleSourceAndCommandProvenance: true`.
- `build-win32-broker.cjs` refuses to run if the binary or provenance JSON already exists (`FROZEN_BINARY_OR_PROVENANCE_EXISTS: silent rebuild forbidden`).

---

## 3. Isolated Controlled Native Containment Results (`8/8` Pass)

Executed in standard sandbox via `node docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/run-win32-broker-native-checks.cjs` (`exitCode: 0`):

1. **Provenance freeze, receipt guard, and binary/source hash tamper refusal** — PASS.
2. **`--mode=power-query` isolation, 4096 B control framing, arbitrary-command refusal, and real approved `POWER_COMMAND` execution** — PASS (real host AC/Online power status returned under Win32 Job containment; test-only profiles, fault hooks, oversized frames, and arbitrary `executable`/`command`/`args` all refused).
3. **Real `CREATE_SUSPENDED` pre-resume rollback (`simulateAssignFailure: true`)** — PASS (suspended child terminated + job closed before `ResumeThread`; `rolledBackPreExecution: true`; `0` live OS processes; `ParentContainmentCoordinatorV3` quarantines).
4. **Real grandchild survives root exit, `QueryInformationJobObject` observes it, `MaxConcurrentJobs = 2` cap enforced, `TerminateJobObject` kills it** — PASS (live grandchild PID verified alive after root exit, observed in `QueryInformationJobObject(JobObjectBasicProcessIdList)`, 3rd concurrent launch refused with `BROKER_INFLIGHT_JOB_CAP`, `TerminateJobObject` + `verify` confirms `0` live PIDs).
5. **Real Win32 no-breakaway enforcement** — PASS (`CreateProcessW` with `CREATE_BREAKAWAY_FROM_JOB` returns `BREAKAWAY_OK=0;BREAKAWAY_ERR=5` (`ERROR_ACCESS_DENIED`), contained child without breakaway succeeds inside job, `TerminateJobObject` kills it and verifies `0` live PIDs).
6. **Real forced Node `worker.terminate()` survival** — PASS (real Node `worker_threads` worker launches grandchild via `MessageChannel` -> `ParentContainmentCoordinatorV3` -> `Win32JobContainmentBackend`, worker is forcibly terminated via `worker.terminate()`, parent coordinator drains and terminates the orphaned grandchild job within the `5000 ms` cleanup budget and verifies `0` live processes).
7. **Real broker stdin EOF triggers immediate `KILL_ON_JOB_CLOSE` and proves child handle-inheritance isolation** — PASS (`PROC_THREAD_ATTRIBUTE_HANDLE_LIST` isolates child handles to per-query NUL stdin + stdout/stderr pipes; child does NOT hold broker stdin; closing broker stdin immediately terminates broker + kernel kills surviving grandchild via `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` within `< 5s`).
8. **Real compiled broker enforces immutable absolute monotonic deadline, rejects bad/replayed/expired locks, and reports missing proof invalid** — PASS (pre-hello refused, relative fields rejected `RELATIVE_REMAINING_FORBIDDEN`, mismatched session/tick/frequency/RTT/delta and overflow rejected, delayed first lock anchored strictly to `brokerHelloTick` rather than delayed `brokerNowTicks`, replay/extension rejected `CUTOFF_ALREADY_LOCKED` with unchanged ticks, post-cutoff launch/terminate/verify refused `CLEANUP_ALREADY_EXPIRED`, expired first lock fails closed with 0 actions, unknown-job and post-broker-exit `verify()` report `exited: false, verified: false`).

---

## 4. Deliberate Assertion-Based Fault Checks (`5/5` Caught)

All 5 in-memory adapter mutations ran against the real compiled broker tests and failed with `AssertionError [ERR_ASSERTION]` (`status: 1`):
1. `frozen binary hash verification removed` — caught (`Test 1`, missing `TIMING_R1_FROZEN_BROKER_BINARY_HASH_MISMATCH`).
2. `containment approval receipt check removed` — caught (`Test 1`, missing `TIMING_R1_BROKER_ENGINEERING_NOT_APPROVED`).
3. `verify fakes exited:true when broker exited` — caught (`Test 8`, `true !== false`).
4. `setCleanupCutoff injects forbidden remainingMsFromCutoffLock` — caught (`Test 8`, broker rejected with `RELATIVE_REMAINING_FORBIDDEN`).
5. `frozen source hash verification removed` — caught (`Test 1`, missing `TIMING_R1_FROZEN_BROKER_SOURCE_HASH_MISMATCH`).

---

## 5. Retained Initial Failures & Fixes

1. **Initial `csc.exe` path separator failure (`CS1504`):** `csc.exe` parsed `/` in `/out:calibration/region-lab/native/...` as CLI switches. Fixed in `build-win32-broker.cjs` by converting `/` to `\` for `csc.exe` arguments.
2. **Initial native Test 5 failure on build attempt 1 (`source 9101a45a...`, `binary 39b6182e...`, archived in `broker-build-provenance-attempt1-failed-test5.json`):** `TestBreakawayCommand` declared `public struct PI { ... public uint pid,tid; }` but referenced `pi2.dwProcessId`, causing PowerShell `Add-Type` to fail with `exitCode: 1` (which also incidentally confirmed the broker's real `1024`-byte output cap: `outputBytes: 1024, outputBudgetExceeded: true`). Fixed `pi2.dwProcessId` -> `pi2.pid` on line 546 of `timing-r1-win32-job-broker.cs`, archived attempt 1 provenance, compiled cleanly once (`exitCode: 0`, 0 warnings), and froze new binary `04bee4e0...`.
3. **Initial native Test 8 IEEE-754 1-tick conservative floor assertion mismatch (`101827715912` vs `101827715913`):** `(anchor.helloRecvParentMs + 500) - anchor.helloRecvParentMs` rounded 1 ULP below `500` in IEEE-754 double, so the broker's conservative `Math.Floor(delta * freq / 1000)` floored `4999999.999999999` to `4999999` (100 ns earlier, strictly conservative). Kept the frozen broker untouched and updated Test 8 to compute `exactDeltaMs = targetParent - anchor.helloRecvParentMs` while additionally asserting both `<= helloTick + 500ms` and `< brokerNowTicks + 400ms` (proving anchoring to `helloTick` rather than delayed receipt).

---

## 6. Syntax, Scoped Lint, Preservation & Cleanup Evidence

- **Syntax & scoped ESLint:** `node --check` exit `0` and ESLint `0` errors / `0` warnings on `timing-r1-win32-broker-adapter.mjs` and `timing-r1-win32-broker-native.test.mjs`.
- **Preservation (byte-for-byte SHA-256 verified):** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidate files, `9` V1 files, `9` V2 files, `10` V3 harness files, `3` V2 containment proposal files, `3` V3 containment proposal files — ALL unchanged.
- **Process cleanup verification:** Post-run `Get-Process` confirmed `0` lingering `timing-r1-win32-job-broker` processes and `0` leftover PowerShell test child/grandchild processes.

---

## 7. Honest Boundaries & Next Step

- Isolated controlled native containment tests verify **real Win32 Job-Object process-tree containment, no-breakaway enforcement, pre-resume rollback, forced worker termination cleanup, stdin-EOF `KILL_ON_JOB_CLOSE`, handle isolation, and monotonic deadline enforcement**.
- They do **NOT** execute the 9-cell physical timing screen, do **NOT** prove host timer feasibility (`<= 5 ms` p99 / `<= 50 ms` max), and do **NOT** complete Stage 8.
- **Next step:** Codex independent review of the frozen broker source/binary, provenance, adapter, and isolated native containment evidence, followed by owner authorization before any V4 harness integration or separate physical 9-cell timing screen execution.
