# Timing-R2 Stage B V5 Proposed Packet (Source-Only, Not Approved, Not Executable)

- **Packet:** [timing-feasibility-r2-stage-b-v5.proposed.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b-v5.proposed.json)
- **Status:** `proposed-not-approved-not-executable` (`stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `r2ConsumptionLedgerMustRemainAbsent: true`)
- **Supersedes:** Stage B V4 ([timing-feasibility-r2-stage-b-v4.proposed.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b-v4.proposed.json), `39ff2bc7...`), while preserving V1 (`67f42749...`), V2 (`4965b613...`), V3 (`d823ae91...`), V4 (`39ff2bc7...`), Broker V3 source (`cfbade5b...`), accepted R1/R1a V3 client (`1a6974e5...`), and the emergency verifier design doc (`ad91354b...`) byte-for-byte.
- **Implements:** All five binding Codex review requirements from [CODEX-R2-EMERGENCY-VERIFIER-DESIGN-REVIEW-2026-12-02.md](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/CODEX-R2-EMERGENCY-VERIFIER-DESIGN-REVIEW-2026-12-02.md) (`d75e46a4...`).

## What Changed in Stage B V5

1. **Versioned C# 5 Broker V4** ([timing-r2-win32-job-broker-v4.cs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs), `636018e8...`):
   - Preserves Broker V3 (`cfbade5b...`) untouched; emits `protocolVersion: 5`, `brokerVersion: 4`, `emergencyCleanupProofSupported: true` in `hello-ack`.
   - Uses checked conservative milliseconds-to-ticks conversion `TryConvertMsToTicksConservative`: `Math.Floor((ms * (double)frequency) / 1000.0)` with finite/range (`-1e15..1e15`) and `checked((long)raw)` overflow guards (correcting the earlier design's missing `/ 1000.0`).
   - Tracks explicit `_cutoffBoundByParent = true` on acknowledged `set-cleanup-cutoff` (`"cutoffBoundByParent":true`), keeping any broker-local 5000ms emergency fallback explicitly marked `cutoffBoundByParent: false` (best-effort only; rejected by controlled checks).
   - Introduces a versioned bounded `10ms` descendant-drain polling loop (`EmergencyPollSliceMs = 10`, clamped by `GetRemainingWaitMsLocked(EmergencyPollSliceMs)`) inside `EmergencyCleanupAllJobs` while kernel Job and Process handles remain open, rechecking `IsCutoffExpiredLocked()` before and after every `QueryJobPids` / `WaitForSingleObject` query.
   - Enforces the `<= 4096 B` UTF-8 control frame limit on `emergency-cleanup-proof` before writing (emitting a compact negative `PROOF_FRAME_TOO_LARGE` frame on overflow), and emits `emergency-cleanup-proof` **before** `fatal:true` on `CONTROL_LINE_TOO_LARGE` / `INVALID_UTF8_CONTROL_FRAME` (exit `1`) and before exit `0` on `STDIN_EOF` (`emitProof: false` on clean `shutdown`).
2. **Versioned Client & Real CLI Default Verifier** ([timing-r2-win32-broker-client-v4.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs), `f79bf82d...`):
   - Preserves accepted R1/R1a V3 client (`1a6974e5...`) untouched.
   - `Win32JobBrokerClientV4` verifies `protocolVersion === 5 && brokerVersion === 4 && emergencyCleanupProofSupported === true`, tracks affirmative `cutoffAcknowledged` + `brokerCutoffTicks`, captures a write-once deep-frozen `emergency-cleanup-proof` snapshot **before** `fatal:true` (rejecting post-fatal frames and flagging duplicate replays), and strictly validates OS broker exit code, `sessionId`, `trigger`, `cutoffBoundByParent === true`, matching `brokerCutoffTicks`, parent monotonic clock at both receipt and verify time, complete 1:1 `jobs[]` coverage (zero duplicates/missing/extra), R1a raw `Array.isArray(j.remainingPids)`, non-negative `assignedCount === 0`, `rootExited`, `descendantsChecked`, and exact handle identity.
   - `createBrokerV4EmergencyExitVerifierR2()` is wired as the **real production default** in [timing-feasibility-r2-stage-b.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b.mjs) (zero `null` default, zero synthetic fallback).
3. **Pre-Emergency Cutoff Binding** ([timing-r2-stage-b-fixtures.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs)):
   - Check 10a and Check 10b bind and require affirmative broker acknowledgment of `set-cleanup-cutoff` before sending the raw >4096 B frame or closing stdin for EOF, aborting fail-closed without destroying the control channel if cutoff binding fails.
4. **Build Target & Closure**:
   - Build #2 compiles `timing-r2-win32-job-broker-v4.cs` (`636018e8...`) -> `timing-r2-win32-job-broker-v4.exe` under the unchanged pinned C# 5 compiler (`46809206...`, `/warnaserror+`, zero `/deterministic`).
   - Stage B source closure pins all **33 files** (`383fc48e...`, `28` local ESM closure modules, `0` missing).

## Explicit Limitations & Deferred Gates

- **No compilation, no native execution, no physical measurements** have occurred in this source-only checkpoint. Native Windows compilation and execution of Broker V4 remain mandatory after separate explicit owner Stage B authorization.
- **Ungraceful external broker kills** (for example `TerminateProcess` / `SIGKILL` before any proof frame is emitted) emit no `emergency-cleanup-proof` frame and remain honestly unresolved/inconclusive (`EMERGENCY_PROOF_FRAME_MISSING`).
- **Stage C physical 9-cell measurements remain separate future work**, and **Stage 8 remains incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).
