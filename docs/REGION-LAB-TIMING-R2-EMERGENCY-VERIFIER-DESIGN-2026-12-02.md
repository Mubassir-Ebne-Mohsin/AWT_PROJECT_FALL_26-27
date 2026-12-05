# Region-Lab Timing Feasibility R2 — Source-Only Emergency Owned-Tree Exit Verifier Design

> **Status:** `design-proposal-for-codex-review` (source-only design; zero implementation edits, zero native source edits, zero compilation, zero native execution, zero receipt activation, zero measurements).  
> **Trigger:** [docs/CODEX-R2-STAGE-B-V4-REVIEW-2026-12-02.md](CODEX-R2-STAGE-B-V4-REVIEW-2026-12-02.md) (V4 defensive R4 fixes accepted; real CLI `verifyOwnedEmergencyExit` remains `null`, blocking native Stage B Phase 3 Check 10 from passing the unchanged 10/10 gate).  
> **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Problem Statement & Kernel Root Cause

In Stage B Phase 3 Check 10 (`containment_4096b_framing_and_stdin_eof`), two broker sessions launch a slow child (`test_slow_exit_for_cutoff`) and then trigger emergency broker teardown:
- **Check 10a (`CONTROL_LINE_TOO_LARGE`):** Parent writes a raw >4096-byte control line to broker stdin; the broker rejects immediately on byte 4097, runs emergency cleanup, and exits with code `1`.
- **Check 10b (`STDIN_EOF`):** Parent closes broker stdin (`destroyStdinForEof()`); the broker detects EOF, runs emergency cleanup, and exits with code `0`.

In the currently pinned C# broker (`calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs`, SHA-256 `cfbade5b...`, untouched):
- `CreateJobObjectW(IntPtr.Zero, null)` creates an **anonymous** Win32 Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, no breakaway).
- `EmergencyCleanupAllJobs()` (lines 1932–1946) calls `TerminateJobObject(job.JobHandle, 1)`, immediately calls `CloseJobHandles(job)` (closing both `job.JobHandle` and `job.ProcessHandle`), and calls `ActiveJobs.Clear()` **without** waiting on `job.ProcessHandle`, **without** calling `QueryInformationJobObject(JobObjectBasicProcessIdList)`, and **without** emitting any structured proof.
- Once `job.JobHandle` and `job.ProcessHandle` are closed, **no external process can open the anonymous Job Object**, and post-mortem PID-only polling (`OpenProcess(pid)` / `process.kill(pid, 0)` / Toolhelp32 PPID walking) is fundamentally unsound because Windows recycles PIDs once the last process handle closes and PPID chains break when intermediate ancestors exit.

Therefore, authoritative root + descendant exit verification requires a **held kernel Job Object handle + held root process handle** at the moment empty-tree proof is queried, bounded strictly by one immutable 5,000 ms cutoff.

---

## 2. Option Comparison: Parent-Owned Observer vs Versioned Broker V4

### Option A — Durable Parent-Owned Win32 Nested-Job Observer (`timing-r2-win32-emergency-observer.cs`)

**Mechanism:**
- Node.js spawns a durable parent-owned C# observer executable (`timing-r2-win32-emergency-observer.exe`) with a dedicated per-session authenticated local named pipe (`\\.\pipe\sf-r2-obs-<session>-<nonce>`) for observer control RPCs, while relaying raw stdin/stdout/stderr bytes transparently to a child `timing-r2-win32-job-broker-v3.exe`.
- The observer creates an **outer Win32 Job Object (`hOuterJob`)** with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (no breakaway), spawns Broker V3 `CREATE_SUSPENDED`, assigns Broker V3 to `hOuterJob`, and resumes it. On Windows 8+/10/11 nested jobs, Broker V3's inner Job Objects (`hInnerJob`) nest under `hOuterJob`, so every child and descendant launched by Broker V3 automatically belongs to `hOuterJob` as well.
- During `onPreResume` (while the child is still suspended), the parent sends `pin-root { jobId, pid, identityToken }` to the observer; the observer calls `OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, false, pid)` + `GetProcessTimes` to pin a PID-reuse-proof handle (`hRoot`) before execution begins.
- After Check 10a/10b triggers Broker V3 exit (without the observer calling `TerminateJobObject(hOuterJob)`), the observer waits on `hBroker` and `hRoot` and queries `QueryInformationJobObject(hOuterJob, JobObjectBasicProcessIdList, ...)` under the immutable 5,000 ms cutoff to independently verify `assignedCount == 0 && remainingPids == []` even after Broker V3 exits.

**Strengths:**
- Keeps `timing-r2-win32-job-broker-v3.cs` (`cfbade5b...`) unchanged.
- Retains `hOuterJob` and `hRoot` even if Broker V3 suffers an ungraceful crash (e.g., access violation or external `TerminateProcess`).

**Drawbacks & Risks:**
- Adds a **3rd native C# binary**, 3rd Stage B build target, 3rd frozen provenance file, and new named-pipe IPC + security ACL/nonce logic.
- Requires multithreaded raw byte-stream proxying on stdin/stdout/stderr between Node.js and Broker V3, introducing a relay hop directly in the path of Check 10a's byte-4097 framing test and Check 10b's exact stdin EOF trigger.
- Depends on nested Win32 Job Object behavior (`hOuterJob` wrapping `hInnerJob`) not exercised anywhere in prior accepted R1/V4 or R2 Stage A work.
- Leaves Broker V3's own `EmergencyCleanupAllJobs()` unverified in Phases 1–2 and future Stage C (where the observer is absent, or else Stage C would also have to carry a permanent wrapper process in front of every broker).

---

### Option B — Versioned Native Broker V4 (`timing-r2-win32-job-broker-v4.cs`) with Bounded Verified Emergency Cleanup & Parent-Side Corroboration

**Mechanism:**
- Preserve `timing-r2-win32-job-broker-v3.cs` (`cfbade5b...`) and `timing-r2-win32-broker-client-v3.mjs` (`1a6974e5...`) **100% untouched** as historical baselines.
- Introduce a narrowly versioned successor `timing-r2-win32-job-broker-v4.cs` (`brokerVersion: 4`, `protocolVersion: 5`, `emergencyCleanupProofSupported: true` in `hello-ack`) whose **only** behavioral change over V3 is upgrading `EmergencyCleanupAllJobs(string trigger)` to run the **exact same already-reviewed Win32 kernel verification loop as `HandleShutdown`** (lines 1853–1930) before closing handles and exiting:
  1. Lock one immutable 5,000 ms cutoff (`_cutoffTicks`) if not already locked by `set-cleanup-cutoff` (never extending or renewing an existing cutoff).
  2. Snapshot all `ActiveJobs.Values` without prematurely clearing identities.
  3. For each job (rechecking `IsCutoffExpiredLocked()` before every job and before/after proof):
     - Call `TerminateJobObject(job.JobHandle, 1)`.
     - Bounded `WaitForSingleObject(job.ProcessHandle, GetRemainingWaitMsLocked(MaxSingleWaitMs))`.
     - Bounded re-poll (`10 ms` slices up to remaining cutoff) of `QueryJobPids(job.JobHandle, out assignedCount, out pids)` until `assignedCount == 0 && pids.Count == 0` and `WaitForSingleObject(job.ProcessHandle, 0) == WAIT_OBJECT_0` — **while `job.JobHandle` and `job.ProcessHandle` remain open**.
     - Recheck `IsCutoffExpiredLocked()` after proof capture (late proof → `lateAfterCutoff: true, verified: false`).
     - Only then call `CloseJobHandles(job)`.
  4. Emit one bounded (<=4,096 B) structured JSON proof frame on stdout **before** exiting (and on 10a `CONTROL_LINE_TOO_LARGE`, emit `emergency-cleanup-proof` **before** the `fatal:true` frame so the client receives and records it before tripping `protocolFault`), flush `_stdoutStream`, and exit (`1` on fatal framing / invalid UTF-8, `0` on stdin EOF — note that closing broker stdin on Windows leaves the broker's stdout pipe open until the broker exits).
- On the Node.js parent side (`timing-r2-win32-broker-client-v4.mjs`), the client independently:
  - Locks its own parent-side monotonic 5,000 ms cutoff (never trusting the broker's clock alone).
  - Decodes the `emergency-cleanup-proof` frame through the existing strict raw-Buffer 4,096 B UTF-8 decoder + R1a raw `Array.isArray(job.remainingPids)` schema guard.
  - Waits bounded for OS broker exit (`exitPromise`, verifying exact exit code `1` for 10a / `0` for 10b).
  - Cross-checks every tracked handle and `activeJobIds` entry against the proof (`sessionId`, `trigger`, `jobId === containerId`, `pid`, `identityToken`, `assignedCount === 0`, `remainingPids.length === 0`, `exited/verified/rootExited/descendantsChecked === true`, `lateAfterCutoff === false`, `reason === null`, and parent-side `!isCleanupCutoffExpiredR2` before and after receipt).

**Strengths:**
- **Smallest feasible delta:** ~70 lines of C# 5 reusing the exact already-reviewed `HandleShutdown` kernel verification loop.
- **Zero extra native binaries:** Stage B stays at exactly 2 compiled binaries (`power-status` + `job-broker-v4`).
- **Zero pipe proxying / zero nested-job risk:** Direct Node.js <-> Broker stdio pipes preserve exact byte-4097 framing (10a) and exact stdin EOF (10b) semantics.
- **Improves production / Stage C safety too:** Real emergency cleanup on fatal framing or parent stdin EOF becomes kernel-verified everywhere, not just in a Check 10 test wrapper.
- **Fail-closed on ungraceful broker crashes:** If Broker V4 crashes, is hard-killed (`TerminateProcess`), hangs, or drops stdout before emitting a valid proof frame, the parent receives no proof frame and **fails closed honestly**, preserving all tracked job IDs in `unresolvedIds`.

**Honest Residual Limitation of Option B:**
- Option B proves kernel-verified empty-tree cleanup for **controlled emergency exits** (10a fatal framing, 10b stdin EOF, unhandled managed exception catch block). If the broker process itself is externally hard-killed (`TerminateProcess` / OS crash) before flushing stdout, Option B cannot prove post-crash child exit and will fail closed with explicit unresolved debt (only Option A's outer Job Object could still observe children after an ungraceful broker crash).

---

### Side-by-Side Comparison Matrix

| Criterion | Option A (Parent-Owned Nested-Job Observer) | Option B (Versioned Broker V4) |
| --- | --- | --- |
| Authoritative root + descendant kernel proof | Yes (`hOuterJob` + `hRoot`) | Yes (`job.JobHandle` + `job.ProcessHandle` held open until after query) |
| PID-reuse immune | Yes (`hRoot` + `GetProcessTimes` pinned pre-resume) | Yes (`job.ProcessHandle` held open until after `WAIT_OBJECT_0` + `QueryJobPids`) |
| Survives controlled fatal framing (10a) & stdin EOF (10b) | Yes | Yes (stdout remains open on both 10a and 10b until broker flushes & exits) |
| Survives ungraceful broker crash (`TerminateProcess`) | Yes (`hOuterJob` outlives broker) | No — fails closed honestly (`EMERGENCY_PROOF_FRAME_MISSING`, retains debt) |
| Number of native binaries compiled in Stage B | **3** (helper + broker V3 + observer) | **2** (helper + broker V4) |
| New IPC / named pipes / raw stdio proxying | Required (high complexity, alters 10a/10b pipe topology) | None (reuses existing 4,096 B newline-JSON stdio protocol) |
| Windows nested Job Object risk | Yes (new untested surface) | None (identical single-layer Job Object to V2/V3) |
| Improves Stage C real emergency cleanup | No (unless wrapper runs permanently in Stage C) | Yes (built directly into Broker V4) |
| C# implementation surface | ~450–600 new C# 5 lines | ~70 C# 5 lines reusing `HandleShutdown` logic |

### Recommendation

**Recommend Option B (Versioned Broker V4: `timing-r2-win32-job-broker-v4.cs` + `timing-r2-win32-broker-client-v4.mjs`).**  
It is the smallest feasible, lowest-risk, zero-proxy solution that delivers true kernel-authoritative root + descendant exit verification for both Check 10 emergency paths without introducing a 3rd native binary, named-pipe IPC, stdio byte-relaying, or nested Job Object risk, while preserving strict fail-closed debt retention on any ungraceful broker crash. (Option A remains documented as the escalation path ONLY if Codex/owner explicitly requires post-`TerminateProcess` crash observation beyond Check 10a/10b.)

---

## 3. Detailed Design Contract for Recommended Option B

### 3.1 Preserving Authoritative Ownership Identities After Broker Exit

1. **Before emergency trigger:** On every `launchContainedQuery`, `Win32JobBrokerClientV4` and `createCheckTrackerR2` store the full immutable handle identity `{ containerId: jobId, scopeId, pid, identityToken, role, generation }` in `broker.activeJobIds` and `record.launchedHandles`. Neither set is cleared on broker exit (`close` event) or `protocolFault`.
2. **During broker emergency cleanup:** Broker V4 snapshots `ActiveJobs.Values` and constructs one per-job proof entry containing the exact `{ jobId, scopeId, pid, identityToken }` for every owned job **before** calling `CloseJobHandles(job)` or clearing `ActiveJobs`.
3. **Wire proof frame (`emergency-cleanup-proof`, max 4,096 UTF-8 bytes):**
   ```json
   {
     "type": "emergency-cleanup-proof",
     "trigger": "CONTROL_LINE_TOO_LARGE",
     "sessionId": "stageb-p3-c10a-4096b-framing",
     "expiredBeforeOrDuringCleanup": false,
     "inBudgetVerified": true,
     "allVerifiedEmpty": true,
     "unresolvedCount": 0,
     "jobs": [
       {
         "jobId": "job-1",
         "scopeId": "c10a-slow",
         "pid": 12345,
         "identityToken": "stageb-p3-c10a-4096b-framing:job-1:12345",
         "exited": true,
         "verified": true,
         "rootExited": true,
         "descendantsChecked": true,
         "assignedCount": 0,
         "remainingPids": [],
         "lateAfterCutoff": false,
         "reason": null
       }
     ]
   }
   ```
   - **Ordering invariant on 10a (`CONTROL_LINE_TOO_LARGE` / `INVALID_UTF8_CONTROL_FRAME`):** Broker V4 runs `EmergencyCleanupAllJobs(trigger)`, writes and flushes `emergency-cleanup-proof` **first**, then writes and flushes `{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}`, then calls `Environment.Exit(1)`.
   - **Ordering invariant on 10b (`STDIN_EOF`):** Broker V4 runs `EmergencyCleanupAllJobs("STDIN_EOF")`, writes and flushes `emergency-cleanup-proof`, then calls `Environment.Exit(0)`.
   - **Size cap invariant:** Because Stage B caps concurrent jobs at `MaxConcurrentJobs = 2`, a 2-job `emergency-cleanup-proof` payload is ~600 bytes (well under 4,096 B). If serialization ever exceeds 4,096 B, Broker V4 emits a compact fail-closed frame (`{"type":"emergency-cleanup-proof","trigger":...,"inBudgetVerified":false,"allVerifiedEmpty":false,"unresolvedCount":N,"reason":"PROOF_FRAME_TOO_LARGE","jobs":[]}`) — never silently truncating.

### 3.2 Verifying Root & Descendant Exit Under One Immutable 5,000 ms Cutoff

1. **Single write-once cutoff (no renewal across layers):**
   - **Broker side:** If `set-cleanup-cutoff` already locked `_cutoffTicks`, `EmergencyCleanupAllJobs` reuses `_cutoffTicks` unchanged. Otherwise, it locks `_cutoffTicks = Stopwatch.GetTimestamp() + (long)(MaxCleanupMs * _freq)` once at emergency entry.
   - **Parent side:** Before writing the raw >4096 B frame (10a) or calling `destroyStdinForEof()` (10b), `createCheckTrackerR2` locks/clamps `emergencyCutoffEpochMs = Math.min(existingCutoff ?? Infinity, timeOrigin + Math.min(deadlineAt, now() + 5000))`. If already aborted, the existing `originalCleanupDeadlineEpochMs` is strictly reused without renewal.
2. **Kernel root + descendant verification loop (per job in `ActiveJobs`):**
   - Check `IsCutoffExpiredLocked()` before starting work on job `i`.
   - `TerminateJobObject(job.JobHandle, 1)`.
   - `WaitForSingleObject(job.ProcessHandle, GetRemainingWaitMsLocked(MaxSingleWaitMs))`.
   - Poll `QueryJobPids(job.JobHandle, out assignedCount, out pids)` + `WaitForSingleObject(job.ProcessHandle, 0) == WAIT_OBJECT_0` in bounded `10 ms` sleeps while `!IsCutoffExpiredLocked()` until `assignedCount == 0 && pids.Count == 0 && rootExited` (or cutoff expires / `QueryJobPids` fails).
   - Recheck `IsCutoffExpiredLocked()` **after** querying; any proof captured at or past cutoff is marked `lateAfterCutoff: true, verified: false, exited: false, reason: "CLEANUP_ALREADY_EXPIRED"`.
   - Close `job.JobHandle` and `job.ProcessHandle` **only after** capturing the proof record.
3. **Parent-side independent cutoff & OS-exit corroboration:**
   - Parent waits bounded for `broker.exitPromise` (clamped by `emergencyCutoffEpochMs`).
   - Parent checks `!isCleanupCutoffExpiredR2(...)` both before and after receiving the proof + broker exit; if the parent's own monotonic clock crossed `emergencyCutoffEpochMs`, the proof is rejected as `STALE_EMERGENCY_EXIT_PROOF` regardless of the broker's flags.

### 3.3 Fail-Closed Handling of PID Reuse, Missing Evidence, and Observer/Broker Failures

| Failure / Adversarial Case | Behavior (Never Claims Success) |
| --- | --- |
| **PID reuse** | Eliminated structurally: `job.ProcessHandle` and `job.JobHandle` remain open in Broker V4 until after `WaitForSingleObject` + `QueryJobPids` succeed, so the OS kernel cannot recycle `job.Pid` during verification. |
| **Missing descendants / `QueryJobPids` fails / inaccessible handle** | `QueryJobPids` returning `false` emits `descendantsChecked: false, verified: false, exited: false, remainingPids: [job.Pid], reason: "JOB_QUERY_FAILED"`. Any surviving descendant yields `assignedCount > 0` and non-empty `remainingPids`, `reason: "OWNED_TREE_REMAINS"`. |
| **Missing or non-array `remainingPids`** | Rejected on raw wire object via `Object.prototype.hasOwnProperty.call(j, 'remainingPids') && Array.isArray(j.remainingPids)` (preserving R1a); retains `jobId` in `unresolvedIds` with `VERIFY_REMAINING_PIDS_INVALID_SCHEMA`. |
| **Broker crash / hang / stdout closed without proof frame** | `broker.emergencyCleanupProof` is `null` → verifier returns `{ ok: false, verified: false, reason: 'EMERGENCY_PROOF_FRAME_MISSING' }`; all tracked handles and `activeJobIds` remain in `unresolvedIds`. |
| **Proof frame arrives after `fatal:true` or after cutoff** | Client ignores post-`protocolFault` stdout and rejects any receipt at/after `emergencyCutoffEpochMs` (`STALE_EMERGENCY_EXIT_PROOF`). |
| **Identity / session / trigger mismatch or missing job in `jobs[]`** | Mismatched `sessionId`, `trigger`, `jobId`, `pid`, or `identityToken`, or any job in `broker.activeJobIds` / `launchedHandles` absent from `proof.jobs` → fails closed (`EMERGENCY_CLEANUP_PROOF_IDENTITY_MISMATCH`), retaining exact unverified IDs. |
| **Observer / verifier throws or times out** | Bounded cutoff timer catches hangs (`EMERGENCY_CLEANUP_VERIFIER_TIMEOUT`) and exceptions (`EMERGENCY_VERIFIER_THREW`), preserving every unverified job ID in `unresolvedIds`. |

### 3.4 Real CLI Integration (`timing-feasibility-r2-stage-b.mjs`)

- Inside `executeStageBCliR2` (when constructing Phase 3 checks via `buildStageBPhase3NativeChecksR2`), the CLI supplies the **real** non-null default verifier `createBrokerV4EmergencyExitVerifierR2({ now, timeOrigin })` (no synthetic callback, no `null` default in production CLI!).
- When Check 10a or 10b calls `tracker.verifyEmergencyOwnedTreeExit({ record, handle, trigger, deadlineAt, cleanupDeadlineEpochMs })`:
  1. `createBrokerV4EmergencyExitVerifierR2` reads `record.broker.getVerifiedEmergencyJobProof({ jobId: handle.containerId, expectedTrigger: trigger, expectedPid: handle.pid, expectedIdentityToken: handle.identityToken, deadlineAt, cleanupDeadlineEpochMs })`.
  2. `Win32JobBrokerClientV4` returns the strictly schema-validated, parent-clock-checked proof object (or a structured negative proof if missing/late/malformed/mismatched).
  3. Only when `verifyEmergencyOwnedTreeExit` validates `isVerifiedExitProofR2(...)` + exact identity match + `broker.exited === true` + zero extra unverified `activeJobIds` does `finalizeCheckCleanup` clear `handle.containerId` and allow Check 10 to pass.
- **Zero impact on Phases 1–2 and Checks 1–9:** Broker V4 remains 100% wire-compatible with `--mode=power-status-v2`, 2-phase `launch`→`onPreResume`→`resume`, `terminate`, `verify`, `shutdown`, and 4,096 B framing; `hello-ack` reports `brokerVersion: 4` and `emergencyCleanupProofSupported: true`.

---

## 4. Required Files, Contracts, Tests, Mutations, and Packet Changes (Planned — Not Yet Implemented)

### 4.1 Files to Add / Update (Preserving All Pinned V3 & Historical Files Untouched)

| File | Action | Notes |
| --- | --- | --- |
| `calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs` | **New (versioned)** | Copy of V3 (`cfbade5b...`) + bounded verified `EmergencyCleanupAllJobs(trigger)` emitting `emergency-cleanup-proof` before `fatal:true`/exit; `brokerVersion: 4`, `emergencyCleanupProofSupported: true`. Pure C# 5 compatible with `csc.exe 4.8.9221.0`. **V3 `.cs` stays untouched!** |
| `calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs` | **New (versioned)** | Extends/succeeds accepted V3 client (`1a6974e5...`, untouched!) with `brokerVersion: 4` hello check, raw-Buffer `emergency-cleanup-proof` decoding + R1a raw `remainingPids` array validation, and `getVerifiedEmergencyJobProof(...)` + `createBrokerV4EmergencyExitVerifierR2(...)`. |
| `calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs` | **Minimal update** | Preserve all V4 defensive checks (`R4-3`/`R4-4`); ensure Check 10 passes `cleanupDeadlineEpochMs` cleanly into `verifyEmergencyOwnedTreeExit`. |
| `calibration/region-lab/timing-feasibility-r2-stage-b.mjs` | **Minimal update** | Wire real `Win32JobBrokerClientV4` + real default `verifyOwnedEmergencyExit = createBrokerV4EmergencyExitVerifierR2(...)` (no `null` default in real CLI). |
| `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` & `timing-r2-harness.mjs` | **Minimal update** | Reference `BROKER_V4_SOURCE_SHA` / `build_job_broker_v4` target in Stage B allowlist & build provenance (preserving Stage A 22-file allowlist untouched). |
| `calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs` | **New suite** | Source-derived golden wire tests + negative/adversarial proofs (see §4.2). |
| `calibration/region-lab/test/timing-r2-csharp-contract.test.mjs` | **Update** | Add C# 5 syntax & contract checks for `timing-r2-win32-job-broker-v4.cs` (while keeping V3 checks intact). |
| `calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs` | **Update** | Run `R3-1` through the **real** CLI default `createBrokerV4EmergencyExitVerifierR2` (no injected synthetic verifier override!) backed by C#-exact Broker V4 wire emissions; preserve all `R4-3`/`R4-4` negative probes. |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v5.proposed.json` + `docs/REGION-LAB-TIMING-R2-STAGE-B-V5-PROPOSAL.md` | **New (Stage B V5 packet)** | Supersedes V4 (`39ff2bc7...`, preserved untouched); pins `timing-r2-win32-job-broker-v4.cs` → `timing-r2-win32-job-broker-v4.exe` in Build #2, full repinned Stage B source closure, unchanged gates, exclusive output dir `timing-r2-stage-b-v5-run-20261202/`. |

### 4.2 Required Synthetic Tests & Targeted Assertion Mutations

- **Source-derived C# contract & golden wire tests (`timing-r2-broker-v4-emergency-proof.test.mjs`):**
  1. Golden literal match against `timing-r2-win32-job-broker-v4.cs` (`emergency-cleanup-proof` keys, ordering before `fatal:true` on `lineTooLong`, C# 5 zero-C#6-syntax check).
  2. Positive raw-Buffer replays of both Check 10a (`emergency-cleanup-proof` followed by `fatal:true` + exit `1`) and Check 10b (`emergency-cleanup-proof` + exit `0`) through real `Win32JobBrokerClientV4.onStdoutData` + `createBrokerV4EmergencyExitVerifierR2`.
  3. Negative/adversarial replays (every single one must fail closed with `passed: false`, `cleanupComplete: false`, and retained `unresolvedIds`):
     - Broker crashes / exits without emitting `emergency-cleanup-proof` (`EMERGENCY_PROOF_FRAME_MISSING`).
     - `emergency-cleanup-proof` emitted *after* `fatal:true` (dropped by `protocolFault` guard).
     - Missing, `null`, string, or object `remainingPids` inside `proof.jobs[0]` (R1a schema guard).
     - `assignedCount: 1` or `remainingPids: [99999]` or `descendantsChecked: false` or `rootExited: false`.
     - `lateAfterCutoff: true` OR `expiredBeforeOrDuringCleanup: true` OR parent monotonic clock expired before receipt (`STALE_EMERGENCY_EXIT_PROOF`).
     - Mismatched `sessionId`, `trigger`, `jobId`, `pid`, or `identityToken`.
     - Extra unverified job in `broker.activeJobIds` omitted from `proof.jobs`.
  4. Real `executeStageBCliR2` end-to-end test (`R3-1`) using the **CLI's own default** `createBrokerV4EmergencyExitVerifierR2` (zero test-injected verifier callback!) achieving `10/10` Phase 3 checks and `STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN` with C#-exact Broker V4 wire transport.
- **New targeted runtime assertion mutations (added alongside existing 12 runtime + 7 packet mutations):**
  - `R4M13_BROKER_V4_CLIENT_SKIPS_RAW_EMERGENCY_REMAINING_PIDS_ARRAY_GUARD`
  - `R4M14_BROKER_V4_CLIENT_ACCEPTS_MISSING_EMERGENCY_PROOF_ON_BROKER_EXIT`
  - `R4M15_BROKER_V4_CLIENT_SKIPS_PARENT_CUTOFF_CHECK_ON_EMERGENCY_PROOF`
  - `R4M16_BROKER_V4_CLIENT_SKIPS_TRIGGER_OR_SESSION_MATCH`
  - `R4M17_CLI_OMITS_DEFAULT_EMERGENCY_VERIFIER` (proving `R3-1` exercises the real CLI default verifier, not a test hook).

### 4.3 Review & Authorization Gate Sequence

1. **Codex review of this design proposal** (`docs/REGION-LAB-TIMING-R2-EMERGENCY-VERIFIER-DESIGN-2026-12-02.md`) — confirm Option B (Versioned Broker V4) vs Option A.
2. **Source-only implementation of Stage B V5** (only after Codex accepts the design): implement `timing-r2-win32-job-broker-v4.cs`, `timing-r2-win32-broker-client-v4.mjs`, real CLI wiring, tests, mutations, and freshly pinned non-executable `timing-feasibility-r2-stage-b-v5.proposed.json`; return to Codex for review.
3. **Separate explicit owner Stage B authorization** (only after Codex accepts Stage B V5): activate receipt for exact V5 packet SHA-256 and execute one-build-and-freeze + Phases 1–3 isolated native validation.
4. **Stage C physical 9-cell integration & separate Stage C authorization** remain strictly separate future steps.
