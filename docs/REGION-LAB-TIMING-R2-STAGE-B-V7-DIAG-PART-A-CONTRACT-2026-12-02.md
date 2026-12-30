# Part A Telemetry-Only Bounded Phase-1 Diagnostic Contract (Stage B V7)

- **Date:** 2026-12-02
- **Author / Role:** `Antigravity` (sole Stage 8 implementation owner), returned for `Codex` contract review
- **Review Basis:** [docs/CODEX-R2-STAGE-B-V7-DIAGNOSIS-REVIEW-2026-12-02.md](CODEX-R2-STAGE-B-V7-DIAGNOSIS-REVIEW-2026-12-02.md) (`5bf4120801b06d95689ab5696e37eb70733d45e99a7e98eb38ac60c24f67e97e`)
- **Proposed Non-Executable Packet:** [timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json](../calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.proposed.json) (`848a5f1f2e3b34492c38aa79a23c88fb4df1c5ff67a5f598300f833c7d1c9a2b`)
- **Contract & Preservation Verification Audit:** [diag-part-a-contract-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-contract-20261202/diag-part-a-contract-verification.json) (`acf735daae32ed33564aad87afb15be52232d0fe38f22c549de38b2dad344d96`)
- **Status:** **PROPOSED CONTRACT ONLY — NOT APPROVED — NOT EXECUTABLE — ZERO SOURCE IMPLEMENTATION, ZERO PART B 50 MS DRAIN, ZERO REBUILD, ZERO NATIVE EXECUTION, ZERO RECEIPT ACTIVATION/RESET, ZERO COMMIT/PUSH**
- **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Scope & Non-Negotiable Behavioral Invariance

Per `docs/CODEX-R2-STAGE-B-V7-DIAGNOSIS-REVIEW-2026-12-02.md`, physical root cause of V7 Phase 1 sample 5 (`SAMPLE_INVALID:OWNED_QUERY_TERMINATED`) remains **inconclusive** because raw `verify` / `terminate` / re-`verify` wire payloads were not persisted. This contract specifies **Part A telemetry-only** observation under a bounded Phase-1-only session before any source fix or Part B behavior is considered.

**Hard Invariance Rules (Zero Behavioral Drift):**
1. **NO Part B behavior:** Zero new retry, zero new poll/grace interval, **NO 50 ms drain**, zero change to `OWNED_QUERY_TERMINATED`, zero change to termination or cleanup escalation rules.
2. **NO gate relaxation:** Unchanged `1000ms` anchored cadence (`0..29000ms`), `60000ms` Phase 1 watchdog, `5000ms` sample deadline, original immutable `5000ms` cleanup cutoff, `>= 2048 MiB` preflight RAM, `>= 1536 MiB` during-run RAM, `>= 4` logical CPUs, AC `Online`.
3. **NO in-place V7 edits or native rebuilds:** All 33 pinned V7 source files (`65c1d1f3...`), both frozen V7 binaries, V7 activated/archived receipts, V7 execution-start marker, V7 failure evidence, and absent R2 consumption ledger remain untouched byte-for-byte.
4. **Diagnostic timings are diagnostic ONLY:** Instrumentation overhead is bounded and measured per sample; diagnostic run timings are **NEVER** automatically accepted as Stage B or Stage C performance evidence.
5. **Two-gate staging:** (a) Codex reviews this contract/schema/packet first; (b) additive JS-only instrumentation + synthetic tests are implemented separately and reviewed in a finalized packet revision (`v2`); (c) native execution requires separate explicit owner authorization via a distinct one-shot diagnostic receipt.

---

## 2. Reuse of Frozen V7 Native Binaries & Honest `win32Error` Policy

This contract **reuses both frozen V7 binaries unchanged** (zero C# edits, zero compilation):

| Frozen V7 Binary | Exact SHA-256 | Source SHA-256 | Build Provenance SHA-256 |
|---|---|---|---|
| `calibration/region-lab/native/timing-r2-win32-power-status.exe` | `f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94` | `c1dc900f...` | `62df029e...` |
| `calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe` | `2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207` | `636018e8...` | `aaf062b1...` |

**Why JS-Side Wire Capture Suffices Without Rebuilding Native Code:**
- Frozen Broker V4 (`timing-r2-win32-job-broker-v4.cs:1839-1878`) ALREADY emits structurally distinct raw JSON lines for all three candidate non-affirmative `HandleVerify` cases:
  1. `H1`-compatible root-only snapshot: `ok: true, exited: false, verified: true, descendantsChecked: true, rootExited: true, assignedCount: 1, remainingPids: [rootPid], reason: "OWNED_TREE_REMAINS"`.
  2. `H2` non-root process snapshot: `ok: true, exited: false, verified: true, descendantsChecked: true, reason: "OWNED_TREE_REMAINS"` with `assignedCount > 1` or `remainingPids` containing any `pid !== rootPid`.
  3. `H3` query failure: `ok: true, exited: false, verified: false, descendantsChecked: false, rootExited: false, remainingPids: [rootPid], reason: "JOB_QUERY_FAILED"`.
- **Honest `win32Error` Handling:** Because frozen Broker V4 does **not** emit a `win32Error` key on the wire, JS-side capture MUST record:
  - `win32Error: null`
  - `win32ErrorProvenance: "unavailable_in_frozen_broker_v4_wire"`
  - **NEVER** coerce an absent field to `0`.
- **Deferred Native Telemetry Gate:** Only if this diagnostic session actually observes `H3` (`JOB_QUERY_FAILED`) would a separate future versioned Broker V5 source/build proposal (adding `Marshal.GetLastWin32Error()`) be justified under separate reviewed authorization.

---

## 3. Bounded Phase-1-Only Execution & Stop Rules

| Parameter | Exact Contract Value |
|---|---|
| **Sessions** | Exactly **1** Phase-1-only session (`--mode=power-status-v2`, `fixturesUsed: false`). Phases 2 and 3 are **FORBIDDEN**. |
| **Sample Cap & Cadence** | At most **30** samples on unchanged anchored `1000ms` ticks (`0..29000ms`). |
| **Timeouts & Cutoffs** | Unchanged `60000ms` phase watchdog, `5000ms` sample deadline, original immutable `5000ms` cleanup cutoff. |
| **Host & Power Gates** | Unchanged `availableMiB >= 2048` preflight, `>= 1536` during run, `logicalCpus >= 4`, AC power `Online`. |
| **Immediate Stop Conditions** | Stop on: **(1)** first non-affirmative initial `verify` (**after** completing the existing required owned cleanup: `terminate` + post-terminate `verify` + bounded broker shutdown); **(2)** any pre-cleanup sample failure (after existing required owned cleanup); **(3)** any host RAM/CPU/AC power gate failure, fixed-cadence overlap, watchdog expiry, or protocol/transport error; OR **(4)** completion of 30 clean samples. |
| **Retries** | **0** (`automaticRetry: false`, enforced by exclusive `wx` one-shot execution-start marker). |
| **Instrumentation Bounds** | Existing `4096 B` max control line; `<= 1,048,576 B` (`1 MiB`) hard diagnostic wire-log cap (fail closed if exceeded); `<= 64 B` bounded raw stdout inspection; per-sample `instrumentationOverheadMs` recorded explicitly. |

---

## 4. Exact Telemetry Capture Schema (`timing-r2-diag-part-a-sample-telemetry-v1`)

### 4.1 Additive Non-Invasive Capture Architecture (Zero In-Place V7 Edits)
When separately scoped and implemented after contract review, telemetry will live exclusively in **new additive JS modules** importing unmodified pinned V7 modules (`OwnedHostSamplerR2`, `Win32JobBrokerClientV4`, `runStageBPhase1SequentialR2`):
1. `calibration/region-lab/lib/timing-r2-diag-part-a-observer.mjs` — subclasses `Win32JobBrokerClientV4` to observe raw outbound `sendRpc` calls and raw inbound `handleBrokerMessage` JSON payloads **before** `verifyJob` / `terminateJob` normalization, and wraps `scope.verifyExited` / `scope.terminateOwnedTree` on the returned handle (preserving exact object identity `binding.scope === scope`) purely to record sequence and return objects without altering return values, retries, or deadlines.
2. `calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs` — dedicated one-shot diagnostic CLI enforcing the distinct diagnostic receipt, exact packet + 33 V7 pins + additive module hashes + reused frozen V7 binary hashes, exclusive `wx` marker, and exclusive output files.
3. `calibration/region-lab/test/timing-r2-diag-part-a.test.mjs` — synthetic tests and mutation checks using **explicit immutable/disposable in-memory receipt fixtures** (NEVER reading live on-disk `approval.timing-feasibility-r2.json`; existing `58/60` live-tree test state remains visible and untouched).

### 4.2 Per-Sample Required Record Schema

Every executed sample (`sampleIndex: 0..29`) persists:
- **Identity & Scope:** `sampleIndex`, `invocationClass`, `plannedTickOffsetMs`, `role`, `generation`, `scopeId`, `jobId` (`containerId`), `rootPid` (`pid`), `identityToken`, `clockDomain`, `timeOrigin`.
- **Child Completion (`jobExitedEvent`):** `receivedAtMs`, `exitCode`, `stdoutByteLength`, `stderrByteLength`, `stdoutLineEndingObserved` (`"LF"` | `"CRLF"` | `"NONE"` | `"OTHER"` — captured directly from raw `job-exited` without claiming unverified bytes from `acPower: true`), `outputBudgetExceeded`, `rawLineBytes`.
- **Cleanup Entry:** `initialForce` (`boolean`), `preCleanupReasons` (`string[]`).
- **Initial Verify (`initialVerify`, `null` only if `initialForce === true`):**
  - `reqId`, `sentAtMs`, `receivedAtMs`, `rttMs`, `rawLineBytes`
  - `rawReplyBeforeNormalization`: verbatim deep-cloned raw Broker V4 JSON object prior to `verifyJob` normalization (missing keys remain absent, never backfilled)
  - `rawMissingOrMalformedFields`: explicit string list of any absent/malformed fields
  - `win32Error`: `null` when omitted on wire; `win32ErrorProvenance`: `"unavailable_in_frozen_broker_v4_wire"` (never coerced to `0`)
  - `derivedProof`: exact object returned by `Win32JobBrokerClientV3.verifyJob` / `scope.verifyExited`
  - `isVerifiedExitProof`: boolean (`isVerifiedExitProofR2(...)`)
  - `transportError`: `null | string`
- **Forced Escalation (`forcedEscalation`):** `escalated` (`boolean`), `cause` (`"NONE"` | `"PRE_CLEANUP_FAILURE_FORCE_TRUE"` | `"INITIAL_VERIFY_NON_AFFIRMATIVE"` | `"INITIAL_VERIFY_THREW_OR_TIMED_OUT"`), `triggeringRawReason`, `triggeringDerivedReason`.
- **Forced Termination (`forcedTerminate`, `null` if not invoked):** `reqId`, `sentAtMs`, `receivedAtMs`, `rttMs`, `rawLineBytes`, `rawReplyBeforeNormalization`, `rawMissingOrMalformedFields`, `derivedResult`, `transportError`.
- **Post-Termination Verify (`postTerminateVerify`, `null` if not invoked):** exact same `verifyCaptureFields` structure as `initialVerify` (including raw reply before normalization, `win32Error: null` + provenance, derived proof, and `isVerifiedExitProof`).
- **Cleanup & Sample Outcome:** `cleanupOutcome` (`cleanupComplete`, `forced`, `failure`, `unresolvedContainersAfterSample`, `cleanupCompletedAtMs`), `sampleOutcome` (`valid`, `acPower`, `availableMiB`, `logicalCpus`, `reasons`, `completeLifecycleMs`, `completeToCleanupMs`), and `instrumentationOverheadMs` (`capturePreSendTotalMs`, `capturePostRecvTotalMs`, `serializationBytes`).

---

## 5. Non-Speculative Outcome Classification Taxonomy

No speculative fix is prescribed by any outcome below. Every classification is mutually exclusive and explicitly states its interpretive boundary:

| Outcome Class | Exact Trigger Condition | Interpretive Boundary |
|---|---|---|
| `H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT` | `initialForce === false`, raw initial `verify` has `ok: true, exited: false, verified: true, descendantsChecked: true, rootExited: true, assignedCount: 1, remainingPids: [rootPid], reason: "OWNED_TREE_REMAINS"` | Confirms **ONLY** that the already-signaled root PID was still in `JobObjectBasicProcessIdList` at initial `verify`. Because existing forced cleanup immediately executes `terminate`, this snapshot does **NOT** by itself prove spontaneous drain without termination. |
| `H2_NON_ROOT_PROCESS_OBSERVED` | `initialForce === false`, raw initial `verify` has `ok: true, exited: false, verified: true, descendantsChecked: true, reason: "OWNED_TREE_REMAINS"` AND (`assignedCount > 1` or any `remainingPids` element `!== rootPid`) | Records the exact observed non-root PID(s) assigned to the Job Object without speculating on process identity. |
| `H3_JOB_QUERY_FAILED_OBSERVED` | `initialForce === false`, raw initial `verify` has `reason: "JOB_QUERY_FAILED"` (`verified: false, descendantsChecked: false`) | Confirms `QueryJobPids` failed on initial `verify`; `win32Error` remains `null` (`unavailable_in_frozen_broker_v4_wire`). |
| `OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY` | `initialForce === false`, initial `verify` non-affirmative but not matching H1-compatible/H2/H3 (e.g., `rootExited: false`, `CLEANUP_ALREADY_EXPIRED`, `UNKNOWN_OR_CLOSED_JOB`, `STALE_EXIT_PROOF`, contradictory counts) | Preserves verbatim raw payload for review without forcing into H1/H2/H3. |
| `PRE_CLEANUP_OR_INVALID_SAMPLE_BEFORE_VERIFY` | `initialForce === true` (helper/output/timeout failure before initial `verify`) | Distinct from V7 sample 5 (`initialForce === false`). |
| `HOST_POWER_OVERLAP_OR_WATCHDOG_STOP` | Aborted by RAM/CPU/AC gate, overlap, or watchdog prior to recurrence | Inconclusive for V7 forced-cleanup cause. |
| `INVALID_OR_INCOMPLETE_DIAGNOSTIC` | Protocol fault, malformed frame, missing telemetry, log budget exceeded, `unresolvedContainers > 0`, or failed post-terminate cleanup | Diagnostic capture invalid; retain all partial evidence and unresolved debt. |
| `INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES` | 30/30 samples completed cleanly with affirmative initial `verify` and 0 forced escalations | Strictly **INCONCLUSIVE** for V7 root cause. **NOT** evidence that V7 failure vanished, **NOT** Stage B pass, and **NOT** performance acceptance evidence. |

---

## 6. Distinct One-Shot Authorization Receipt, Exclusive Output Paths & Closure Pinning

- **Distinct Diagnostic Receipt Path (Currently Absent):** `calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a.json`
  - Separate from V7's live activated receipt (`calibration/region-lab/approval.timing-feasibility-r2.json`, `eecf342e...`), archived deferred receipt (`9debada6...`), and V7 execution-start marker (`2b17ff8a...`), all of which are strictly forbidden to touch.
  - R2 consumption ledger (`calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json`) MUST remain absent.
- **Exclusive Output Directory (Currently Absent, `flag: 'wx'` on every file):** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-run-20261202/`
  - `diagnostic-execution-started.json` (one-shot lock written with `wx` before spawning broker; blocks any second run or retry)
  - `diagnostic-preflight-and-pins.json`
  - `phase1-diag-part-a-telemetry.json`
  - `diagnostic-summary.json`
- **Closure Pinning:** The proposed packet pins all `33/33` V7 source files (`65c1d1f3...`), both reused frozen V7 binaries (`f515a59e...`, `2ccd7299...`), V7 failure/review artifacts, and lists the 3 planned additive JS files as `sha256: null` (`pending_separate_source_implementation_after_codex_contract_review`). Before any owner diagnostic authorization is requested, a finalized packet revision (`v2`) will pin exact 64-hex SHA-256s for all additive files and the complete closure inventory digest.

---

## 7. Verification & Preservation Summary

Verified programmatically via [verify-diag-part-a-contract.mjs](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-contract-20261202/verify-diag-part-a-contract.mjs) (`8d4822ae7c400e9bd5db27bc22399374b50c3954d062bd1e6222cfa7b98b5010`) -> exclusive [diag-part-a-contract-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-contract-20261202/diag-part-a-contract-verification.json) (`acf735daae32ed33564aad87afb15be52232d0fe38f22c549de38b2dad344d96`):
- **Contract & Schema Assertions:** All non-executable/zero-Part-B/zero-rebuild/invariance/gate/path checks pass (`0` initial failures).
- **Outcome Taxonomy Probes:** `8/8` mutually exclusive classes verified, plus negative check rejecting invented `win32Error: 0` when absent on frozen Broker V4 wire.
- **Full V7 & Historical Preservation:** `33/33` V7 source pins (`0` missing local imports across `28` closure files), `2/2` reused frozen V7 binaries (`f515a59e...`, `2ccd7299...`), `13/13` saved V7 run/launcher files (`f0c866fb...`), live activated V7 receipt (`eecf342e...`), absent distinct diagnostic receipt & run directory, absent R2 consumption ledger, frozen Broker V1/V2 (`04bee4e0...`/`3981d195...`), `13/13` consumed `screen1` manifest files (`076ab7ea...`), R1 ledger (`09f2c813...`), and `44/44` frozen V4 pins (`c857ca48...`) all verified intact byte-for-byte.
