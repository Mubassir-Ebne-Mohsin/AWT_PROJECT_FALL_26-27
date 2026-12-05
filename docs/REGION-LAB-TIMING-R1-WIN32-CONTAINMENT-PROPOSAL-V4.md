# Region-Lab Timing-R1 Win32 Job-Object Containment Addendum Proposal (V4)

## Status & Governance

- **Status:** `proposed-not-approved-not-executable`
- **Scope requested for owner approval:** Compilation of `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs` into frozen `timing-r1-win32-job-broker-v2.exe` (via pinned Framework `csc.exe 4.8.9221.0`) and isolated controlled native containment verification **only**.
- **NOT requested / NOT authorized:** Physical 9-cell timing campaign (`approval.timing-feasibility-r1.json` remains `deferred_pending_separate_authorization`, `attemptsAuthorized: 0`, `attemptConsumed: false`), V4 harness activation, PostgreSQL measurements, or Stage 8 completion.
- **Preservation:** Preserves V1 (`7126a0ad...`), V2 (`8da2c6c9...`), and V3 (`8eac28cc...`) proposals AND the frozen V3 broker source (`5e3a98fd...`), frozen V3 binary (`04bee4e0...`), V3 build provenance (`5fe83fa7...`), and V3 native audit (`6d4e1eed...`) byte-for-byte.

## Why V4 Protocol Delta Is Required (Codex Review Findings 1–4)

Codex's review (`docs/ANTIGRAVITY-WIN32-BROKER-NATIVE-REVIEW.md`) identified four defects in the V3 broker/adapter checkpoint:

1. **[P1] True Pre-Resume Parent Ownership Protocol (`launch` + explicit `resume`):**
   - Under V3's 6-command protocol, `HandleLaunch` called `ResumeThread` before replying to the parent adapter, so `onPreResume` ran after child execution had already started.
   - **V4 Delta:** Expands `allowedControlCommands` from 6 to 7 by adding `"resume"`. `launch` creates the Job Object, spawns `CREATE_SUSPENDED`, calls `AssignProcessToJobObject`, keeps `pi.hThread` suspended, and returns `{ ok: true, state: "suspended", jobId, scopeId, pid, identityToken, preExecutionBound: true, survivesWorkerTermination: true }`. Zero child code executes until the parent coordinator registers ownership in `onPreResume`, rechecks the shared cleanup cutoff, and sends `{ type: "resume", jobId }`. Only then does the broker call `ResumeThread` and return `{ ok: true, state: "running", jobId, pid }`. Rejected registration or pre-resume expiry rolls back the suspended job via `terminate` + `verify` without ever calling `ResumeThread`.

2. **[P1] Verified Rollback Fail-Closed (Never Fabricate `rolledBack: true`):**
   - V3 adapter discarded termination/verification errors and results and unconditionally emitted `rolledBack: true`.
   - **V4 Delta:** Rollback reports `rolledBack: true, verified: true` **only** when `terminate` succeeds, `verify` returns a positive handle-bound `isVerifiedExitProof` (`exited: true, verified: true, descendantsChecked: true, rootExited: true, remainingPids: []`), and completion occurs strictly before the shared cleanup cutoff. Any failed termination, missing/negative proof, thrown RPC, or expired cutoff reports `rolledBack: false, verified: false` and explicitly preserves unresolved ownership.

3. **[P1] Strict Remaining Shared Cleanup Budget Clamping:**
   - V3 native `HandleTerminate` and `HandleShutdown` used fixed `2000 ms` `WaitForSingleObject` waits without clamping to remaining ticks before `_cutoffTicks` or rechecking per loop iteration; V3 adapter `shutdown` waited up to `timeoutMs` for the RPC and then a second `timeoutMs` for process exit.
   - **V4 Delta:** Both native broker and parent adapter clamp every wait and every RPC to the single remaining absolute cleanup budget, recheck expiry before every subsequent job/operation and before accepting proof, and invalidate late proofs (`lateAfterCutoff: true, exited: false, verified: false`). Emergency handle-close cleanup (`KILL_ON_JOB_CLOSE`) still runs on expiry without claiming `inBudgetVerified` or `allVerifiedEmpty`. Adds hardcoded `--mode=controlled-self-test` profile `test_slow_exit_for_cutoff` (forbidden in `--mode=power-query`) for controlled near-cutoff/multi-job/slow-exit native verification.

4. **[P2] Symmetric Immediate 4096-Byte Control Framing:**
   - V3 adapter buffered stdout as an unbounded JS string without validating 4096-byte frame bounds; V3 broker stdin reader delayed oversize rejection until `\n`/EOF.
   - **V4 Delta:**
     - **Broker stdin:** Counts exact raw UTF-8 bytes; the instant byte 4097 arrives without `\n` (never waiting for newline/EOF), immediately emits `{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}`, executes emergency cleanup of all active jobs, and exits fail-closed.
     - **Adapter stdout:** Buffers raw UTF-8 `Buffer` bytes (handling fragmentation and split multi-byte UTF-8 accurately), enforces `<= 4096` UTF-8 bytes before `JSON.parse`, and immediately fails closed on oversized unterminated streams, oversized complete frames, invalid UTF-8, or malformed JSON — clearing `rxBuf` to 0 bytes, settling all pending RPCs/waiters safely, invoking owned-job fault cleanup, and destroying broker stdin (`KILL_ON_JOB_CLOSE`).

## Unchanged Invariants

- Built-in Framework `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`4.8.9221.0`, SHA-256 `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`), C# 5, `/nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`, single-build binary freeze, honest `deterministicBinaryRebuilds: false`.
- Unchanged parent timing/resource limits (`<= 5 ms` p99 / `<= 50 ms` max, `2048/1536 MiB`, `4` CPUs, `128` rearm limit, `5000 ms` cleanup/host deadline, `1024 B` child output cap, `MaxConcurrentJobs = 2`, `64 MiB` / `400,000` records).
- Zero arbitrary-command escape hatch; `--mode=power-query` accepts ONLY `power_query_exact`.
