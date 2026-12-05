# Stage B V7 Native Run Failure Diagnosis (SOURCE-ONLY)

- **Date:** 2026-12-02
- **Role:** Implementation Owner (`Antigravity`), returned for `Codex` review
- **Review Basis:** [docs/CODEX-R2-STAGE-B-V7-NATIVE-RESULT-REVIEW-2026-12-02.md](CODEX-R2-STAGE-B-V7-NATIVE-RESULT-REVIEW-2026-12-02.md) (`137fed40a32bcc59067179713b5bd63499f5f4396ed7e8697f1c54eba278be2d`)
- **Status:** **SOURCE-ONLY DIAGNOSIS COMPLETE — ZERO PINNED FILES MODIFIED — NO NATIVE EXECUTION / RETRY / REBUILD / RECEIPT RESET / COMMIT / PUSH**
- **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Executive Summary

During the authorized Stage B V7 build-and-validation run (`timing-feasibility-r2-stage-b-v7.proposed.json` `e0818ca6...`, activated receipt `eecf342e...`), both native Win32 binaries compiled cleanly (`exitCode: 0`, empty stdout/stderr) and froze to disk:
- `calibration/region-lab/native/timing-r2-win32-power-status.exe` (`f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94`)
- `calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe` (`2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207`)

Phase 1 ran 5 of 30 sequential samples (`sampleIndex: 0..4`). Samples `0..3` completed cleanly and were valid. Sample `4` (5th sample) completed its Win32 power-status query cleanly (`acPower: true`, `resumeAckToCompleteMs: 34.2246ms`), entered owned cleanup with `force === false`, failed initial exit verification (`reqId=16`), escalated to forced Job Object termination (`reqId=17`), passed post-terminate verification (`reqId=18`) within `2.4536ms` total cleanup time, and aborted Phase 1 with `SAMPLE_INVALID:OWNED_QUERY_TERMINATED` (`unresolvedContainers: 0`, `faults: []`, `brokerShutdown.exitCode: 0`, `brokerShutdown.reply.reqId: 20`). Phases 2 and 3 did not execute.

**Core Forensic Result:**
1. **What is 100% Confirmed:** Sample 4's child process completed normally and returned valid `"Online\n"` (`exitCode: 0`, empty stderr) before cleanup. By exact RPC sequence accounting (`brokerShutdown.reply.reqId === 20`), Sample 4 executed **initial `verify` (`reqId=16`) -> forced `terminate` (`reqId=17`) -> post-terminate `verify` (`reqId=18`)**. However, `OwnedHostSamplerR2.cleanupScope` and `toSampleRecord` do **not** persist the raw initial `verify` reply (`reqId=16`), creating a confirmed observability gap.
2. **Primary Strongly Supported Hypothesis (`H1`, not yet directly logged in `reqId=16`):** **Win32 Job Object process-list rundown lag (`JobObjectBasicProcessIdList`) against Broker V4's zero-wait one-shot `HandleVerify`.** `StartJobMonitor` emits `"job-exited"` immediately upon `WaitForSingleObject(procHandle, INFINITE)` + pipe EOF without checking `QueryJobPids`, and `HandleVerify` performs a single zero-wait `QueryInformationJobObject(JobObjectBasicProcessIdList)` call — in direct contrast to `EmergencyCleanupAllJobs`, which already uses a bounded `10ms` drain polling loop. On Windows NT, a dying CLR process (`timing-r2-win32-power-status.exe`, which contains zero child-spawning APIs) can remain briefly listed in `JobObjectBasicProcessIdList` (`assignedCount == 1, remainingPids == [job.Pid]`) for sub-millisecond to low-millisecond kernel teardown *after* its process handle is signaled.
3. **Unexcluded Alternative Hypotheses (Due Solely to Unpersisted `reqId=16` Payload):**
   - `H2` (Secondary): A transient non-root process (`pid != job.Pid`) assigned to the Job Object during CLR teardown, terminated by `reqId=17`.
   - `H3` (Tertiary): A transient `QueryInformationJobObject` failure (`reason: "JOB_QUERY_FAILED"`) on `reqId=16` that succeeded ~1.6ms later on `reqId=18`.
4. **Deterministic Synthetic Reproduction (`5/5` passed against unmodified live V7 modules):** Reproduces `H1`, `H2`, and `H3` identically (`completedCount: 5`, `4` valid, `acPower: true`, `reasons: ["OWNED_QUERY_TERMINATED"]`, `brokerShutdown.reply.reqId === 20`, `unresolvedContainers: 0`) and rules out pre-cleanup failures (`reqId === 19`, `>= 2` reasons) and malformed `verify` schemas (`TIMING_R2_EXIT_PROOF`, `cleanupComplete: false`).
5. **Smallest Correction & Reviewable Options:** Preserves `OWNED_QUERY_TERMINATED` and every existing gate completely. Proposes **(Option 1)** a bounded telemetry-only diagnostic observation contract if Codex requires empirical `reqId=16` payload capture first, OR **(Option 2)** a narrow Stage B V8 source-only revision combining always-on cleanup transition telemetry with a **strictly root-only, non-terminating, bounded rundown drain (`<= 50ms`)** inside versioned `Broker V5` `HandleVerify` (triggering *only* when `rootExited == true && assignedCount == 1 && pids.Count == 1 && pids[0] == job.Pid`).

---

## 2. Confirmed Forensic Evidence (Saved V7 Artifacts + Pinned Code)

All confirmed metrics below come verbatim from `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/phase1-sequential-real-helper.json` (`a4aac1787dc6f6a262ed96f8ba5e61933814719ddf27a7e018dd693bef46a517`), `stage-b-validation-summary.json` (`1a91b623...`), and `docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v7-native-result-review-20261202/verified-result.json` (`f0c866fbf46402d6d1656a5e3467227d77684e3bef43e1264827bca5016e681d`).

### 2.1 Phase 1 Sample-by-Sample Timeline

| Sample | Class | `availableMiB` | `acPower` | `launchToResumeAckMs` | `resumeAckToCompleteMs` | `completeToCleanupMs` | `completeLifecycleMs` | `valid` | `cleanupComplete` | `reasons` |
|---:|---|---:|---|---:|---:|---:|---:|---|---|---|
| 0 | `session_first` | `2105.51` | `true` | `60.6090` | `37.1295` | `3.6333` | `101.7722` | `true` | `true` | `[]` |
| 1 | `session_subsequent` | `2085.41` | `true` | `3.6422` | `34.5725` | `1.5076` | `40.0103` | `true` | `true` | `[]` |
| 2 | `session_subsequent` | `2082.88` | `true` | `3.6437` | `34.9608` | `0.8434` | `39.7428` | `true` | `true` | `[]` |
| 3 | `session_subsequent` | `2071.88` | `true` | `3.4936` | `33.0764` | `0.7925` | `37.6384` | `true` | `true` | `[]` |
| **4** | `session_subsequent` | **`2070.48`** | **`true`** | **`3.9001`** | **`34.2246`** | **`2.4536`** | **`41.0172`** | **`false`** | **`true`** | **`["OWNED_QUERY_TERMINATED"]`** |

Key confirmed facts from the 5-sample record:
- Sample 4's execution phase (`resumeAckToCompleteMs = 34.2246ms`) was indistinguishable from valid warm samples 1–3 (`33.08ms`–`34.96ms`).
- Sample 4's `acPower === true` proves `parsePowerStatusOutputV2` (`timing-r2-host-sampler.mjs:847-855`) succeeded with `exitCode === 0`, `stdout === "Online\n"`, `stderr === ""`, and `outputBudgetExceeded === false`.
- Sample 4's `completeToCleanupMs` (`2.4536ms`) was **`~1.61ms`–`1.66ms` longer** than warm samples 2–3 (`0.8434ms` and `0.7925ms`) — matching the exact cost of two additional local pipe RPC round trips (`terminate` + second `verify`).
- `monotonicSubPhases === true`, `overlaps === 0`, `unresolvedContainers === 0`, `samplerClose.faults === []`, `brokerShutdown.protocolFault === null`, `brokerShutdown.exitCode === 0`, `brokerShutdown.reply.unresolvedCount === 0`, and `brokerShutdown.reply.allVerifiedEmpty === true`.

### 2.2 Mathematical Proof of the Exact Wire RPC Sequence (`reqId === 20`)

`Win32JobBrokerClientV3.sendRpc` increments a strictly monotonic `this.reqSeq` starting at `1` for every outbound JSON-line RPC request. In `phase1-sequential-real-helper.json`, `brokerShutdown.reply.reqId === 20`. Accounting for every single RPC in `runStageBPhase1SequentialR2`:

| `reqId` Range | Count | Operation | Source Path |
|---|---:|---|---|
| `1` | 1 | `hello` (`sessionId: "stageb-p1-session"`) | `timing-r2-stage-b-runner.mjs:883` -> `broker-client-v4.mjs:143` |
| `2..4` | 3 | Sample 0: `launch`, `resume`, `verify` (initial `verify` succeeded -> no `terminate`) | `broker-client-v3.mjs:578,654,499` |
| `5..7` | 3 | Sample 1: `launch`, `resume`, `verify` (initial `verify` succeeded -> no `terminate`) | `broker-client-v3.mjs:578,654,499` |
| `8..10` | 3 | Sample 2: `launch`, `resume`, `verify` (initial `verify` succeeded -> no `terminate`) | `broker-client-v3.mjs:578,654,499` |
| `11..13` | 3 | Sample 3: `launch`, `resume`, `verify` (initial `verify` succeeded -> no `terminate`) | `broker-client-v3.mjs:578,654,499` |
| `14` | 1 | Sample 4: `launch` (`job-5`, suspended, Job-bound) | `broker-client-v3.mjs:578` |
| `15` | 1 | Sample 4: `resume` (`job-5`) -> emits `"job-exited"` (`exitCode: 0, stdout: "Online\n"`) | `broker-client-v3.mjs:654` -> `broker-v4.cs:1667` |
| **`16`** | **1** | **Sample 4: Initial `verify` (`job-5`) — shape-valid, in-budget, NON-AFFIRMATIVE** | `timing-r2-host-sampler.mjs:548` -> `broker-v4.cs:1814` |
| **`17`** | **1** | **Sample 4: Forced `terminate` (`job-5`) triggered by line 557–561** | `timing-r2-host-sampler.mjs:560-561` -> `broker-v4.cs:1722` |
| **`18`** | **1** | **Sample 4: Post-terminate `verify` (`job-5`) — AFFIRMATIVE EMPTY TREE** | `timing-r2-host-sampler.mjs:563` -> `broker-v4.cs:1814` |
| `19` | 1 | `broker.shutdown()` -> `set-cleanup-cutoff` | `broker-client-v3.mjs:703` -> `broker-client-v4.mjs:178` |
| **`20`** | **1** | **`broker.shutdown()` -> `shutdown`** (`reply.reqId === 20`) | `broker-client-v3.mjs:708` -> `broker-v4.cs:1882` |

**Total:** `1 + 4×3 + 5 + 2 = 20` **EXACTLY**.

This proves beyond doubt:
1. Sample 4 entered `OwnedHostSamplerR2.cleanupScope(scope, false, ...)` with **`force === false`** (had `force` been `true`, `cleanupScope` would have skipped initial `verify`, executing `terminate=16`, `verify=17`, `set-cleanup-cutoff=18`, `shutdown=19` — verified in Synthetic Case 4!).
2. Sample 4 executed **initial `verify` (`reqId=16`)**, which passed `proofShapeValid(proof)` (`timing-r2-host-sampler.mjs:526-533,556`) and did NOT trigger `STALE_EXIT_PROOF` or timeout, yet returned **`!isVerifiedExitProofR2(proof, proofOpts())`** at line 557.
3. That single branch (`timing-r2-host-sampler.mjs:557-563`) set **`forced = true`**, sent `terminate` (`reqId=17`), and sent a second `verify` (`reqId=18`), which returned an affirmative empty-tree proof (`assignedCount: 0, remainingPids: [], rootExited: true, exited: true, verified: true, descendantsChecked: true, reason: null`), closing the Job handle cleanly in Broker V4.
4. Back in `OwnedHostSamplerR2.perform` (`timing-r2-host-sampler.mjs:866-868`), `cleanup.forced === true` appended `'OWNED_QUERY_TERMINATED'` to `sample.reasons`, setting `sample.valid = false`, and `runStageBPhase1SequentialR2` (`timing-r2-stage-b-runner.mjs:914-919`) aborted Phase 1 with `SAMPLE_INVALID:OWNED_QUERY_TERMINATED`.

### 2.3 Confirmed Observability Gap

Neither `OwnedHostSamplerR2.cleanupScope` (`timing-r2-host-sampler.mjs:635-644`), `toSampleRecord` (`timing-r2-stage-b-runner.mjs:348-384`), nor `HandleVerify` (`timing-r2-win32-job-broker-v4.cs:1839-1878`) persists:
- The raw initial `verify` reply (`reqId=16`: `ok`, `exited`, `verified`, `descendantsChecked`, `rootExited`, `assignedCount`, `remainingPids`, `reason`),
- The `terminate` reply (`reqId=17`) or post-terminate `verify` reply (`reqId=18`), or
- `Marshal.GetLastWin32Error()` when `QueryJobPids` fails (`reason: "JOB_QUERY_FAILED"`).

Consequently, the exact wire payload of `reqId=16` is absent from the saved V7 JSON artifacts.

---

## 3. End-to-End Code Path Trace (Normal Child Completion -> Initial Verify -> Forced Cleanup)

1. **Helper Execution (`calibration/region-lab/native/timing-r2-win32-power-status.cs:41-85`):**
   - Calls `kernel32.dll!GetSystemPowerStatus(out status)`, writes exact `"Online\n"` (7 UTF-8 bytes) to stdout, flushes/disposes stdout, and returns `0` from `Main()`.
   - Contains **zero** child-spawning APIs (`Process.Start`, `CreateProcess`, PowerShell, `System.Windows.Forms`, filesystem writes, or network calls).
2. **Broker Process Monitor (`calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs:1629-1678`):**
   - `StartJobMonitor` spawns two pipe-drain threads (`tOut`, `tErr`) calling `ReadFile` until EOF.
   - Calls `NativeMethods.WaitForSingleObject(procHandle, 0xFFFFFFFFu)` (line `1648`) and `NativeMethods.GetExitCodeProcess(procHandle, out exitCode)` (line `1649`).
   - Joins `tOut` and `tErr` (`lines 1652-1653`), then **immediately** emits `{"type":"job-exited",...}` to stdout (`lines 1667-1674`) **without calling `QueryJobPids`**.
3. **Broker Client Event Delivery (`calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs:659-679`):**
   - Receives `"job-exited"` and resolves `scope.completion` with `{ exitCode: 0, outputBytes: 7, outputBudgetExceeded: false, protocolFault: false }`.
4. **Sampler Parsing & Cleanup Entry (`calibration/region-lab/lib/timing-r2-host-sampler.mjs:835-868`):**
   - `parsePowerStatusOutputV2` (`lines 847-855`) succeeds (`sample.acPower = true`, `sample.reasons` remains `[]`).
   - Calls `this.cleanupScope(scope, sample.reasons.length > 0, ...)` (`line 860`) -> **`force === false`**.
5. **Initial Exit Verification (`timing-r2-host-sampler.mjs:545-556` -> `broker-client-v3.mjs:475-556` -> `broker-v4.cs:1814-1880`):**
   - Because `forced === false`, `cleanupScope` skips line 546 (`terminateOwnedTree`) and calls `await scope.verifyExited(callOpts())` (`line 548`), sending `{"type":"verify","jobId":"job-5","reqId":16}`.
   - Inside `HandleVerify` (`broker-v4.cs:1822-1879`):
     - Checks `IsCutoffExpiredLocked()` (`line 1824`) and `ActiveJobs.TryGetValue` (`line 1830`).
     - Calls **`QueryJobPids(job.JobHandle, out assignedCount, out pids)` ONCE, zero-wait** (`line 1838`), which calls `QueryInformationJobObject(jobHandle, JobObjectBasicProcessIdList, ...)` (`lines 1778-1783`).
       - If `!queried`: emits `ok: true, exited: false, verified: false, descendantsChecked: false, rootExited: false, remainingPids: [job.Pid], reason: "JOB_QUERY_FAILED"` (`line 1843`).
     - Calls `bool rootExited = NativeMethods.WaitForSingleObject(job.ProcessHandle, 0) == WAIT_OBJECT_0` (`line 1847`).
     - Evaluates `bool exited = assignedCount == 0 && pids.Count == 0 && rootExited` (`line 1860`).
     - If `!exited`, leaves handles open in `ActiveJobs` and emits `ok: true, exited: false, verified: true, descendantsChecked: true, rootExited, assignedCount, remainingPids, reason: "OWNED_TREE_REMAINS"` (`lines 1871-1878`).
   - Contrast with `EmergencyCleanupAllJobs` (`broker-v4.cs:2051-2117`): emergency shutdown ALREADY loops on `QueryJobPids` with `EmergencyPollSliceMs = 10` (`Thread.Sleep((int)remSleep)`) until `assignedCount == 0 && remainingPids.Count == 0 && rootExited` or cutoff expiry, whereas normal `HandleVerify` performs a single one-shot instant snapshot with zero rundown tolerance.
6. **Forced Escalation & Sample Invalidation (`timing-r2-host-sampler.mjs:557-574, 866-868` -> `timing-r2-stage-b-runner.mjs:914-920`):**
   - `Win32JobBrokerClientV3.verifyJob` (`lines 522-555`) maps any non-empty/non-zero/`JOB_QUERY_FAILED` reply to `{ ok: false, exited: false, verified: false, remainingPids: [...], ... }` (which STILL passes `proofShapeValid` at `host-sampler.mjs:526-533` because `remainingPids` is a valid non-empty array of positive safe integers!).
   - `!isVerifiedExitProofR2(proof, proofOpts())` (`line 557`) is `true` and `!forced` (`line 558`) is `true`.
   - Sets **`forced = true`** (`line 560`), invokes `terminateOwnedTree` (`reqId=17`, `TerminateJobObject` + `WaitForSingleObject`), and invokes `verifyExited` (`reqId=18`), which returns `assignedCount: 0, remainingPids: [], exited: true` and closes the Job handles.
   - `cleanupScope` returns `{ exited: true, forced: true, failure: null }` (`line 644`).
   - `perform` records `sample.cleanupComplete = true` and `if (cleanup.forced) fail('OWNED_QUERY_TERMINATED')` (`line 868`), setting `sample.valid = false` (`line 918`).
   - `runStageBPhase1SequentialR2` (`lines 914-919`) increments `operationalFailures`, returns `abortReason: "SAMPLE_INVALID:OWNED_QUERY_TERMINATED"`, closes the sampler and shuts down the broker cleanly (`reqId=19, 20`).

---

## 4. Explicitly Ruled-Out Causes vs. Ranked Unexcluded Hypotheses

### 4.1 Explicitly Ruled-Out Causes (Refuted by Saved V7 Evidence)

| Candidate Cause | Why It Is Ruled Out |
|---|---|
| Host RAM / CPU / AC power gate failure | Sample 4 recorded `availableMiB: 2070.48` (`>= 1536` during and `>= 2048`), `logicalCpus: 12`, `acPower: true`, and zero `memory`/`cpu`/`power` reasons. |
| Timeout / watchdog / overlap / clock / freshness fault | `completeLifecycleMs: 41.02ms << 5000ms`, `overlaps: 0`, `monotonicSubPhases: true`, `samplerClose.faults: []`. |
| Helper non-zero exit, bad stdout, stderr, or >1024B output | `sample.acPower === true` proves `parsePowerStatusOutputV2` passed (`exitCode === 0`, `"Online\n"`, empty stderr, `<= 1024 B`). |
| Any pre-cleanup failure triggering `force === true` | Would append an earlier reason (`sample.reasons.length >= 2`), skip initial `verify`, and end with **`brokerShutdown.reply.reqId === 19`**, contradicting real `reqId === 20` and single reason `["OWNED_QUERY_TERMINATED"]` (proven in Synthetic Case 4). |
| Malformed `verify` wire schema / `UNKNOWN_OR_CLOSED_JOB` / `STALE_EXIT_PROOF` / `protocolFault` | Non-array `remainingPids` throws `TIMING_R2_EXIT_PROOF` before line 560 (`forced = true`) leaving `cleanupComplete: false` (Synthetic Case 5); `UNKNOWN_OR_CLOSED_JOB` would also prevent `reqId=18` from verifying the job; `STALE_EXIT_PROOF` or framing errors would populate `samplerClose.faults` or `brokerShutdown.protocolFault` (both are empty/`null`). |
| `rootExited === false` on a successful `QueryJobPids` | `StartJobMonitor` (`broker-v4.cs:1648-1649`) already completed `WaitForSingleObject(procHandle, INFINITE)` and read `exitCode === 0` before emitting `"job-exited"`. A signaled Win32 process object never transitions back to unsignaled. |

### 4.2 Ranked Unexcluded Hypotheses for `reqId=16` Returning Non-Affirmative Proof

Because `reqId=16`'s exact JSON fields were not persisted, exactly three mechanisms inside `HandleVerify` (`broker-v4.cs:1836-1878`) remain structurally possible:

1. **`H1` — Primary (Strongly Supported by Code & Timing, Not Yet Directly Logged in `reqId=16`): Win32 Job Object Process-List Rundown Lag Against Zero-Wait One-Shot `HandleVerify`**
   - **Mechanism:** When a .NET Framework CLR child process exits on Windows NT, kernel process termination signals the process object (`WaitForSingleObject(procHandle)` returns `WAIT_OBJECT_0` and `GetExitCodeProcess` returns `0`) and closes stdout/stderr pipes **before** final Job Object accounting removes the exiting `EPROCESS` from the Job's process list (`PspExitProcess` -> `PspProcessDelete` / Job rundown). Because `StartJobMonitor` emits `"job-exited"` immediately and `HandleVerify` runs a **zero-wait single-shot** `QueryInformationJobObject(JobObjectBasicProcessIdList)` (~`0.8ms` after `"job-exited"`), `reqId=16` can observe `rootExited: true, assignedCount: 1, remainingPids: [job.Pid], reason: "OWNED_TREE_REMAINS"`. By the time `reqId=17` (`terminate`) and `reqId=18` (`verify`) run ~`1.6ms` later, kernel rundown has completed (`assignedCount: 0, remainingPids: []`).
   - **Why Strongly Supported:** (a) Matches exact `reqId=20` sequence and `completeToCleanupMs = 2.4536ms` (`+1.6ms` over warm samples 2–3); (b) matches stochastic 1-in-5 scheduling race rate; (c) `timing-r2-win32-power-status.cs` has zero child-spawning APIs; (d) `EmergencyCleanupAllJobs` (`broker-v4.cs:2051-2117`) ALREADY requires a drain polling loop for the exact same `QueryJobPids` empty check!
2. **`H2` — Secondary (Unexcluded Without Raw `reqId=16` `remainingPids`): Transient Non-Root Process Assigned to the Job Object**
   - **Mechanism:** An external OS/EDR/CLR helper process (`pid != job.Pid`) was transiently attached to the Job Object during helper execution/teardown, observed by `reqId=16` (`assignedCount >= 1, remainingPids: [otherPid]`), terminated by `TerminateJobObject` (`reqId=17`), and confirmed absent by `reqId=18`.
   - **Status:** Less likely given `CREATE_NO_WINDOW`, `exitCode: 0`, and zero child-spawning code in `timing-r2-win32-power-status.cs`, but **cannot be excluded** without raw `reqId=16` `remainingPids`. Crucially, if `H2` ever occurred, `OWNED_QUERY_TERMINATED` **must** still fire and invalidate the sample!
3. **`H3` — Tertiary (Unexcluded Without Raw `reqId=16` `reason` / `win32Error`): Transient `QueryInformationJobObject` Failure (`JOB_QUERY_FAILED`)**
   - **Mechanism:** `QueryJobPids` (`broker-v4.cs:1766-1812`) returned `false` on `reqId=16` (emitting `ok: true, exited: false, verified: false, remainingPids: [job.Pid], reason: "JOB_QUERY_FAILED"` at line `1843`), which still passes `proofShapeValid`, triggering `forced = true` -> `terminate` (`reqId=17`) -> `verify` (`reqId=18`), which succeeded.
   - **Status:** Unlikely on an open Job handle that succeeded 1.6ms later, but **cannot be excluded** without raw `reqId=16` `reason` and `Marshal.GetLastWin32Error()`.

---

## 5. Deterministic Synthetic Reproduction & V7 Preservation Verification

Implemented in standalone read-only script [reproduce-v7-sample5-diagnosis.mjs](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diagnosis-20261202/reproduce-v7-sample5-diagnosis.mjs) (`699207393334e5f1efa80687a5f08d34b8cf91bf99437aff8618ecb291cfe3f9`) importing **unmodified live V7** `runStageBPhase1SequentialR2` and `Win32JobBrokerClientV4` with a C#-exact raw-Buffer Broker V4 wire emulator and virtual clock (zero native execution, zero edits to any V7 file).

Exclusive verification output: [v7-diagnosis-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diagnosis-20261202/v7-diagnosis-verification.json) (`be24765c72399c13d0ce160235be5cd6334d81aedf18f3fe98f593684b9cb97c`).

| Case | Scenario | Result | What It Proves |
|---|---|---|---|
| **Case 1 (`H1`)** | Sample 4 `reqId=16` returns `rootExited: true, assignedCount: 1, remainingPids: [rootPid], reason: "OWNED_TREE_REMAINS"`; `reqId=18` empty | **PASS** | Exact outward projection match with real V7 Phase 1 (`completedCount: 5`, `4` valid, `acPower: true`, `reasons: ["OWNED_QUERY_TERMINATED"]`, `reqId: 20`, `unresolved: 0`, `faults: []`) + confirms raw `reqId=16` payload is omitted from `samples[4]`. |
| **Case 2 (`H3`)** | Sample 4 `reqId=16` returns `JOB_QUERY_FAILED` (`verified: false, remainingPids: [rootPid]`); `reqId=18` empty | **PASS** | Identical outward Phase 1 projection (`reqId: 20`, single `OWNED_QUERY_TERMINATED`, `0` faults) — proves mathematically why `H3` cannot be ruled out without persisting `reqId=16`. |
| **Case 3 (`H2` / Negative Control)** | Sample 4 `reqId=16` returns live non-root PID `remainingPids: [99999]`; `reqId=17` terminates; `reqId=18` empty | **PASS** | Identical outward Phase 1 projection (`reqId: 20`) AND proves why `OWNED_QUERY_TERMINATED` **must** remain enforced for non-root PIDs (and why any drain loop must be strictly root-only). |
| **Case 4 (Counterfactual)** | Sample 4 helper exits non-zero (`exitCode: 1`) before `cleanupScope` | **PASS** | Produces `acPower: null`, `>= 2` reasons, and **`brokerShutdown.reply.reqId === 19`** (skipping initial `verify`) — rules out pre-cleanup failure in real V7. |
| **Case 5 (Counterfactual)** | Sample 4 `reqId=16` returns malformed `remainingPids: null` | **PASS** | Fails `ensureR2(proofShapeValid)` with `TIMING_R2_EXIT_PROOF` + `CLEANUP_INCOMPLETE`, `cleanupComplete: false`, without `OWNED_QUERY_TERMINATED` — rules out schema failure in real V7. |

**Read-Only Existing R2 Suite Check (Untouched Live Tree):**
- Executed all 10 existing R2 test files read-only (`node --test`): **`58/60` passed**; the only 2 failures are the two pre-existing tests (`timing-r2-core-and-parser.test.mjs:47` and `timing-r2-stage-b-runner.test.mjs:264`) that read the live on-disk `calibration/region-lab/approval.timing-feasibility-r2.json` expecting the pre-execution deferred receipt (`stageBCompilationAndNativeAuthorized: false`), which the owner intentionally activated (`eecf342e...`) for the V7 run and which remains strictly preserved untouched.

---

## 6. Smallest Correction Proposal & Reviewable Bounded Diagnostic Contract

Every gate (`OWNED_QUERY_TERMINATED`, 5000ms deadlines/cutoffs, 1000ms cadence, ownership/identity bindings, `>= 2048/1536 MiB` RAM, AC power, compiler/binary/source pins) remains **100% intact and unweakened** under both options below.

### 6.1 Option 2 (Recommended Smallest Source-Only Correction — Stage B V8 Proposal)

Combines **Part A (always-on forensic telemetry)** with **Part B (strictly root-only, non-terminating bounded rundown drain)** in versioned `Broker V5` (`timing-r2-win32-job-broker-v5.cs`, preserving `Broker V4` and `V7` byte-for-byte):

#### Part A — Always-On Cleanup Transition Telemetry (Zero Gate Changes)
1. **`OwnedHostSamplerR2.cleanupScope` & `toSampleRecord`:** Record a compact, bounded, non-PII `cleanupDiagnostics` object on each sample (`initialForce`, `initialVerify`: `{ ok, exited, verified, descendantsChecked, rootExited, assignedCount, remainingPids, reason, drainAttempts, drainElapsedMs, win32Error }`, `forcedTerminate`: `{ ok, terminated, inBudget, reason } | null`, `postTerminateVerify`: `{ ... } | null`).
2. **Broker V5 `HandleVerify`:** Emit `win32Error` (`Marshal.GetLastWin32Error()`) whenever `QueryJobPids` fails (`JOB_QUERY_FAILED`), plus `initialAssignedCount`, `initialRemainingPids`, `drainAttempts`, and `drainElapsedMs` on every `verify` reply.
   - **Immediate diagnostic value even if `H1` is false:** If `H2` (non-root PID) or `H3` (`JOB_QUERY_FAILED`) ever recurs in a future authorized V8 run, the exact PID(s) / Win32 error code are immediately captured in `phase1-sequential-real-helper.json` on the very first occurrence while still failing closed with `SAMPLE_INVALID:OWNED_QUERY_TERMINATED`.

#### Part B — Strictly Root-Only, Non-Terminating Bounded Rundown Drain in Broker V5 `HandleVerify`
Inside `HandleVerify` (under `StateLock`, **strictly before** emitting the `verify` reply):
- Run the initial `QueryJobPids` + `WaitForSingleObject(job.ProcessHandle, 0)`.
- Enter a bounded non-terminating drain loop **if and ONLY if ALL FOUR conditions hold simultaneously**:
  1. `queried == true` (never masks `JOB_QUERY_FAILED` / `H3`),
  2. `rootExited == true` (the root process handle is ALREADY signaled `WAIT_OBJECT_0` — never waits on a live root process!),
  3. **`assignedCount == 1 && pids.Count == 1 && pids[0] == job.Pid`** (ONLY the already-signaled root PID itself is lingering in kernel Job rundown; **zero** non-root PIDs / `H2`!), and
  4. `!IsCutoffExpiredLocked()` and total drain elapsed `< VerifyRootRundownCapMs` (**`<= 50ms`** hard cap, strictly clamped by `GetRemainingWaitMsLocked(VerifyRootRundownSliceMs)` with tiny **`1ms`–`2ms`** poll slices).
- **Hard invariants:**
  - **NEVER** calls `TerminateJobObject` inside `HandleVerify`.
  - If ANY non-root PID (`p != job.Pid`) appears, or `assignedCount > 1`, or `rootExited == false`, or `QueryJobPids` fails, or the `50ms` cap / shared immutable cutoff expires before `assignedCount == 0 && pids.Count == 0 && rootExited`: break immediately and return `exited: false` -> `OwnedHostSamplerR2.cleanupScope` **STILL** sets `forced = true`, calls `TerminateJobObject`, and invalidates the sample with **`OWNED_QUERY_TERMINATED`**.
  - Phase 3 Check 8 (grandchild containment) is **100% unaffected** because a live grandchild has `p != job.Pid` (and `assignedCount >= 1` with non-root PID), so the root-only condition is `false` on the very first check!
  - Sample wall-clock lifecycle (`callEnd - callStart`) STILL includes the exact drain duration (`<= 50ms`), preserving all Phase 1/2 latency (`<= 250ms` p95, `<= 400ms` max) and cadence gates with zero relaxation.

### 6.2 Option 1 (Alternative: Reviewable Bounded Diagnostic-Only Native Contract)

If Codex prefers direct empirical capture of `reqId=16`'s raw wire payload on this host **before** authorizing the root-only drain loop in Option 2:

| Contract Parameter | Exact Bounded Value |
|---|---|
| **Purpose** | Capture exact raw `reqId=16` (`initialVerify`), `reqId=17` (`terminate`), and `reqId=18` (`postTerminateVerify`) fields (`assignedCount`, `remainingPids`, `rootExited`, `descendantsChecked`, `reason`, `win32Error`) on a single bounded Phase-1-only diagnostic run with **zero drain-loop changes**. |
| **Source Delta** | Telemetry-only instrumentation (Part A only: `cleanupDiagnostics` in `OwnedHostSamplerR2`/`toSampleRecord` + `win32Error` in versioned diagnostic broker or diagnostic-client wire recorder). Zero changes to `HandleVerify` control flow, zero gate relaxation. |
| **Authorization** | Separate explicit owner diagnostic authorization receipt (does NOT reuse V7 receipt `eecf342e...`, does NOT touch absent R2 ledger, does NOT authorize Stage C). |
| **Execution Bound** | Single session, Phase 1 real helper (`--mode=power-status-v2`) ONLY, max `30` sequential samples on anchored `1000ms` cadence (`0..29000ms`), `60s` phase watchdog, `5000ms` immutable cleanup cutoff. |
| **Host / Power Gates** | Unchanged: `availableMiB >= 2048` preflight, `>= 1536` during, `logicalCpus >= 4`, AC `Online`. |
| **Stop Condition** | Stop immediately on the **first** non-affirmative initial `verify` (preserving `SAMPLE_INVALID:OWNED_QUERY_TERMINATED` fail-closed stop), on any host/power/overlap/watchdog fault, or upon completing 30 clean samples. Zero automatic retries. |
| **Output & Preservation** | Write exclusively (`flag: 'wx'`) to a new diagnostic audit directory; preserve all V7 sources, frozen binaries (`f515a59e...`, `2ccd7299...`), receipts, markers, and V7 failure evidence byte-for-byte. |
| **Decision Rule After Diagnostic Run** | If `initialVerify` records `rootExited: true, assignedCount: 1, remainingPids: [rootPid], reason: "OWNED_TREE_REMAINS"` -> `H1` is 100% empirically confirmed -> proceed to Option 2 Part B (`Broker V5` root-only drain). If `remainingPids` contains `pid != rootPid` (`H2`) or `reason === "JOB_QUERY_FAILED"` (`H3`) -> diagnose the specific external PID / Win32 error code before any fix. |

**Recommendation for Codex:** Because Option 2's Part B drain predicate (`queried && rootExited && assignedCount == 1 && pids.Count == 1 && pids[0] == job.Pid`, non-terminating, `<= 50ms` cap, zero relaxation of `OWNED_QUERY_TERMINATED` for `H2`/`H3`/live root) is mathematically safe even if `H2` or `H3` occurred, AND Part A simultaneously records full `cleanupDiagnostics` (including `initialAssignedCount`, `initialRemainingPids`, `drainAttempts`, `drainElapsedMs`, `win32Error`), **Option 2** delivers both exact diagnostic observability and the minimal H1 fix in one clean V8 cycle without an extra native build-and-run cycle. However, **Option 1** is fully specified above should Codex prefer strict diagnostic-first empirical separation.

---

## 7. Full Preservation Verification Summary

Verified programmatically in [v7-diagnosis-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diagnosis-20261202/v7-diagnosis-verification.json) (`be24765c72399c13d0ce160235be5cd6334d81aedf18f3fe98f593684b9cb97c`):
- **33/33** V7 pinned source files match `timing-feasibility-r2-stage-b-v7.proposed.json` (`e0818ca60e7b415c9e7b75f38178bb26c4280d7b5e0216fbed4136627ce2661b`) with `0` missing local imports across `28` closure files.
- **2/2** frozen V7 native binaries intact: `timing-r2-win32-power-status.exe` (`f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94`), `timing-r2-win32-job-broker-v4.exe` (`2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207`).
- **13/13** saved V7 run/launcher files in Codex's `verified-result.json` (`f0c866fbf46402d6d1656a5e3467227d77684e3bef43e1264827bca5016e681d`) intact, including `phase1-sequential-real-helper.json` (`a4aac178...`), `stage-b-validation-summary.json` (`1a91b623...`), `archived-deferred-receipt.json` (`9debada6...`), and `authorized-execution-started.json` (`2b17ff8a...`).
- Live activated Stage B receipt `calibration/region-lab/approval.timing-feasibility-r2.json` intact (`eecf342e3ed029306394613aba7c38395dc0752ec3a94410931e4de9f3821b15`).
- R2 consumption ledger `calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json` remains **absent**.
- Prior frozen Broker V1 (`04bee4e0...`) and Broker V2 (`3981d195...`), **13/13** consumed `screen1` manifest files (`report.json` `076ab7ea...`), R1 ledger (`09f2c813...`), and **44/44** frozen V4 pins (`c857ca48...`) all intact byte-for-byte.
