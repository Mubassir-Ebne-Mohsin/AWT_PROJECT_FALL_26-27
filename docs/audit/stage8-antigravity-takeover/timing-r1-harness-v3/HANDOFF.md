# Stage 8 V3 Engineering Checkpoint Handoff — `timing-feasibility-r1` Immutable Cleanup Cutoff, End-to-End Containment Coordinator Wiring & Prospective Win32 Job Proposal (Synthetic Only)

**Date:** 2026-11-30  
**HEAD:** `f22701d` (all changes local/uncommitted; no physical timing probe, live Node worker, real PowerShell process, compiler invocation, SQL, commit, or push executed)  
**Approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)  
**Prospective Win32 Job addendum proposal (NOT approved / NOT executable):** `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`)  
**Authorization receipt:** `calibration/region-lab/approval.timing-feasibility-r1.json` (`engineering: true`, `measurementExecution: "deferred_pending_separate_authorization"`, `attemptsAuthorized: 0`, `attemptConsumed: false`)  
**Immutable audit artifact:** `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json` (`SHA-256: c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab`)

---

## 1. Resolution of Codex V2 Next Engineering Assignment (`docs/ANTIGRAVITY-TIMING-R1-V2-NEXT-ENGINEERING.md`)

Created a **separate versioned V3 candidate** preserving V1, V2, and all prior reviewed sources/tests/evidence byte-for-byte:

### A. Item #2 Solved: Immutable Cleanup Deadline Propagation Across Delayed RPC
- **Collector & Worker Endpoints (`timing-r1-collector-v3.mjs`, `timing-r1-workers-v3.mjs`):**
  - Parent computes ONE immutable cutoff `cleanupDeadlineParent = cleanupStartParent + 5000` and absolute epoch coordinate `cleanupDeadlineEpochMs = parentTimeOrigin + cleanupDeadlineParent` using the declared `timeOrigin + now()` contract already in the approved packet.
  - `NodeWorkerEndpointV3.close` and `SyntheticWorkerEndpointV3.close` transmit `{ type: 'close', rpcId, cleanupDeadlineEpochMs, senderTimeOrigin, senderDeadlineParent }` instead of a mutable `remainingMs` duration.
- **Resource Worker Handler & Sampler (`timing-r1-workers-v3.mjs`, `timing-r1-native-v3.mjs`):**
  - `resolveWorkerCleanupDeadline` maps `cleanupDeadlineEpochMs` onto worker monotonic clock as `Math.min(cleanupDeadlineEpochMs - workerTimeOrigin, workerNow + 5000)` — never adding a fresh duration at receipt and conservatively capping corrupted far-future cutoffs.
  - Rejects Codex's exact delayed-RPC counterexample (`parentCutoff=5000, parentOrigin=50, deliveryAt=2500, workerOrigin=50` -> worker passes exact `deadlineAt = 5000`, NOT `5500`).
  - If cutoff is already expired at receipt (`workerEpochNow >= cleanupDeadlineEpochMs`), refuses to call `sampler.close()` or start any kill/verify action, returning `expiredBeforeReceipt: true, timedOut: true, cleanupComplete: false`.
  - Parent `ParentContainmentCoordinatorV3` and worker `GuardedHostSamplerV3` consult the exact same immutable `cleanupDeadlineEpochMs`.

### B. Item #1 Engineering Complete up to Approved Packet Boundary + Exact Prospective Win32 Proposal
- **Atomic Pre-Execution Containment Contract & Real Cross-Worker Wiring (`timing-r1-native-v3.mjs`, `timing-r1-workers-v3.mjs`, `timing-r1-resource-worker-v3.mjs`, `timing-r1-campaign-v3.mjs`, `timing-feasibility-v3.mjs`):**
  - Replaced V2's post-spawn `bindRoot(child)` with atomic `launchContained(spec, onChunk, { onPreResume, onRollback })` requiring `preExecutionBound: true`, `survivesWorkerTermination: true`, and atomic rollback/quarantine on bind/assign/registration failure with zero leaked processes; post-spawn-only backends are rejected with `TIMING_R1_PRE_EXECUTION_CONTAINMENT_REQUIRED`.
  - Built real parent-side `ParentContainmentCoordinatorV3` wired through `physicalPreflightV3`, cell parent sampler, `runTimingCampaignV3`, `timing-feasibility-v3.mjs`, and `createPhysicalWorkersV3` via a real transferred `MessageChannel` (`containmentPort`).
  - `timing-r1-resource-worker-v3.mjs` no longer hardcodes `containment:null`: it constructs `WorkerContainmentBridgeV3` over `workerData.containmentPort`, registers containers pre-resume over the port (rolling back if cleanup already started), and lets parent coordinator clean up orphaned containers after forced `worker.terminate()` under the exact shared `cleanupDeadlineEpochMs`.
- **Honest Fail-Closed Physical Boundary & Prospective Win32 Job Proposal:**
  - Read-only host check confirmed stock Node.js v24 has no built-in Win32 Job Object / `CREATE_SUSPENDED` API, no C/C++ compiler (`cl.exe`, `gcc.exe`, `clang.exe`) is installed, and Windows built-in 64-bit .NET `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (and `dotnet.exe`) IS present with zero package installation.
  - Because a concrete Win32 Job-Object broker executable adds `+1` bounded parent-owned helper process beyond the current packet's `"No other process except bounded power queries"` rule, `defaultWin32ContainmentBackendV3()` honestly remains fail-closed (`TIMING_R1_NATIVE_CONTAINMENT_UNAVAILABLE`) and an exact prospective addendum is submitted for owner approval BEFORE compilation or activation:
    - `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`)
    - `docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL.md`

---

## 2. Created V3 Files and SHA-256 Hashes

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/lib/timing-r1-native-v3.mjs` | `3747023c659f5b2255afc434aee19fd6be93c156f34d9383ace79213cf1c6c1a` |
| `calibration/region-lab/lib/timing-r1-workers-v3.mjs` | `a2d7729385e217c1566195ede9de8117f2cbec952ec656896146a7fc6a7a2429` |
| `calibration/region-lab/lib/timing-r1-resource-worker-v3.mjs` | `035c8b2bad8d1d6b1adcceb492f97295b830831413060ec1f08d13fb487721d5` |
| `calibration/region-lab/lib/timing-r1-echo-worker-v3.mjs` | `bb3dfce920d779c08509c91ab2bd53d661505149cab77e97fe43cd74510dc48c` |
| `calibration/region-lab/lib/timing-r1-collector-v3.mjs` | `a9937a6046a3949cd2317470ec46a03b6d0fbfa50afd38371b87bf9ced275ff4` |
| `calibration/region-lab/lib/timing-r1-campaign-v3.mjs` | `6b64488bd3a9b3198f757cf30e5525a34906c36f890c9f2f0ab991ae26d656e2` |
| `calibration/region-lab/timing-feasibility-v3.mjs` | `14b731f36f042930fb70634d25b68e2660654e070c1f8e78ab4d5436144917b9` |
| `calibration/region-lab/test/timing-r1-harness-v3.test.mjs` | `64dc1c2ade4fbbbee47e322e50622b4aa0326c2c1b6f5cd13e88e5909e5fd61c` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/run-timing-r1-harness-v3-checks.cjs` | `3fc97949e16dcd81aacf1e57c37df9c40178400bed90f33a2a991b1e16d8cd23` |
| `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` | `7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/timing-r1-harness-v3-checks.json` | `c97f482326be5f0694ca1643b699430e62962115af7be5140e2fa66987e528ab` |

---

## 3. Verification Results, Fault Checks & Retained Initial Failures

- **Reproduction command (fresh exclusive path required):**
  ```powershell
  node docs/audit/stage8-antigravity-takeover/timing-r1-harness-v3/run-timing-r1-harness-v3-checks.cjs . <fresh-nonexistent-output.json>
  ```
- **Synthetic test suite:** **96/96 passed** (`16` core + `18` sampler + `18` preserved V1 + `20` preserved V2 + `24` new V3; exact count `96` asserted, exit `0`).
- **Targeted in-memory fault checks (12/12 caught with `AssertionError`, exit `1`, zero disk mutations):**
  1. `worker cleanup deadline reset-at-receipt fault` -> `AssertionError` (`actual: 5500` vs `expected: 5000`)
  2. `after-cutoff close RPC still invokes sampler.close` -> `AssertionError` (`sampler.close must NOT run at deliveryAt=5000`, `actual: true` vs `expected: false`)
  3. `changed-origin far-future cutoff cap removed` -> `AssertionError` (`actual: 61000` vs `expected: 6000`)
  4. `post-spawn-only containment backend accepted instead of requiring preExecutionBound` -> `AssertionError` (`/TIMING_R1_PRE_EXECUTION_CONTAINMENT_REQUIRED/`)
  5. `parent coordinator ignores closing flag and allows late container registration` -> `AssertionError` (`Missing expected rejection /TIMING_R1_CONTAINED_LAUNCH_ROLLBACK/`)
  6. `parent coordinator executes kill/verify after expired cutoff` -> `AssertionError` (`actual: false` vs `expected: true`)
  7. `default proof manufactures exited:true without containment` -> `AssertionError` (`actual: true` vs `expected: false`)
  8. `error event falsely marks rootClosed and rootExited` -> `AssertionError` (`actual: true` vs `expected: false`)
  9. `resource worker omits periodic worker-owned tick arming` -> `AssertionError` (`common: missing planned tick`)
  10. `validator omits delivery capture-age freshness check` -> `AssertionError` (`actual: false` vs `expected: true`)
  11. `validator omits timer-chain arm/callback validation` -> `AssertionError` (`actual: false` vs `expected: true`)
  12. `campaign drops authoritativeState on post-ledger exception` -> `AssertionError` (`expected authoritativeState on post-ledger error`)
- **Syntax & scoped ESLint:** **8/8** new V3 ESM files clean (`syntaxStatus: 0`, `lint: []`).
- **Preservation verified byte-for-byte:** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidates, `9` V1 files + V1 audit (`91decaae...`), `9` V2 files + V2 audit (`bffb545e...`), and deferred receipt (`attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Retained initial failures & fixes:**
  1. Initial V3 test run passed 95/96; Test 1 failed because a comment in `timing-r1-resource-worker-v3.mjs` literally contained the substring `'containment:null'`; reworded comment while keeping the exact substring assertion unchanged.
  2. First full runner pass passed 96/96 tests and 11/12 faults; Fault #11 (`validator omits timer-chain arm/callback validation`) still failed `lifecycleValid` via `expiry` and `timerLedgerSummary` checks on a messaging cell (`status: 0`); strengthened Test 15 to assert the specific `'foreign timer kind'` / `'dispatch trace: invalid timer arm record'` reason directly.
  3. Next runner pass passed 96/96 tests and 12/12 faults; scoped ESLint flagged 1 unused variable `parentCleanupStart` in Test 2; removed it and reran clean (`exit 0`).

---

## 4. What Is Proved vs. Mocked & Exact Next Step

- **Proved (synthetic & contract):** Immutable epoch cleanup deadline propagation (`cleanupDeadlineEpochMs`) across delayed/after-cutoff/changed-origin RPCs; real `MessageChannel` pre-resume registration, rollback/quarantine on failure, and post-forced-worker-terminate parent coordinator cleanup; all V1/V2/V3 validator, timer-chain, freshness, failPolicy, and post-ledger reporting invariants.
- **NOT proved (remains mocked / unapproved):** Actual Windows kernel Job Object containment (`CreateJobObjectW` / `CREATE_SUSPENDED` / `AssignProcessToJobObject` / `QueryInformationJobObject` / `TerminateJobObject`), live `worker_threads` IPC/GC behavior, live PowerShell overhead, and physical host timer feasibility (`<= 5 ms` p99 / `<= 50 ms` max).
- **Exact next step:**
  1. **Codex review** of this V3 checkpoint AND the prospective Win32 Job-Object containment addendum (`calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json`, SHA-256 `7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`).
  2. **Explicit owner approval of the prospective Win32 containment addendum** (engineering + controlled native containment verification tests only) -> compile & pin `timing-r1-win32-job-broker.exe` via Windows' built-in `csc.exe`, wire it into V4, and run controlled native containment tests.
  3. Only AFTER reviewed native containment verification passes, request separate explicit owner authorization for one physical 9-cell timing screen. **Stage 8 remains incomplete.**
