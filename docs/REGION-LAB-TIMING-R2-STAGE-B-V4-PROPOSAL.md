# Region-Lab Timing Feasibility R2 — Stage B V4 Proposed Packet

> **Status:** `proposed-not-approved-not-executable` (source-only review artifact).  
> **Authorization:** `stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `r2ConsumptionLedgerMustRemainAbsent: true`.  
> **Stage 8 Status:** Remains **incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).

## 1. What Stage B V4 Fixes Over V3

Stage B V4 ([timing-feasibility-r2-stage-b-v4.proposed.json](../calibration/region-lab/timing-feasibility-r2-stage-b-v4.proposed.json)) supersedes V3 (`d823ae91...`, preserved byte-for-byte alongside V1 `67f42749...` and V2 `4965b613...`) to resolve ONLY the two R4 fixture blockers identified in [CODEX-R2-STAGE-B-V3-REVIEW-2026-12-02.md](CODEX-R2-STAGE-B-V3-REVIEW-2026-12-02.md) (`323dd708...`):

1. **Emergency Cleanup Owned-Tree Exit Proof (`timing-r2-stage-b-fixtures.mjs`):**
   - Removed the `emergencyExitVerified && broker.exited` cleanup bypass.
   - Check 10 (`containment_4096b_framing_and_stdin_eof`) NEVER treats broker exit or a cleared native `ActiveJobs` dictionary as verified owned-tree exit proof.
   - Both emergency paths (4096B fatal framing and stdin EOF) strictly require an independently verified bounded owned-tree exit proof (`verifyOwnedEmergencyExit`) validated via `isVerifiedExitProofR2` + exact handle identity (`containerId`, `pid`, `identityToken`) + `broker.exited === true` + zero extra unverified `activeJobIds`; otherwise Check 10 fails closed and retains every unverified job ID in `unresolvedIds` / `unresolvedContainers`.
   - **Honest native disclosure:** Because the pinned C# broker V3 source (`cfbade5b...`) `EmergencyCleanupAllJobs()` does not wait/query affirmative empty-tree proof after `TerminateJobObject`, Check 10 fails closed with preserved unresolved debt unless an independently verified bounded owned-tree exit verifier is provided (any future C# broker methodology change would require separate review/versioning before execution).
2. **Monotonic Abort Fencing & Late-Handle Quarantine (`timing-r2-stage-b-fixtures.mjs`, `timing-r2-stage-b-runner.mjs`):**
   - `runStageBPhase3ControlledSuiteR2` propagates a per-check `abortSignal` and `sharedCleanupDeadlineAt` into `check.run(...)`.
   - Every fixture check maintains a monotonic, non-resettable per-run `abortState` with a write-once immutable original cleanup cutoff (`originalCleanupDeadlineAt` / `originalCleanupDeadlineEpochMs`).
   - Once aborted (via `abortSignal` or `onAbort`), new broker creation (`openBroker`), child launches (`launchContainedQuery`), non-cleanup RPCs (`sendRpc`), and post-await continuations are blocked immediately.
   - Any late `hello()` or `launchContainedQuery()` resolving after abort is quarantined strictly under the ORIGINAL immutable cutoff (never renewing cleanup windows), retains explicit unresolved debt if expired or unverified, never starts a subsequent broker, and never returns `passed: true`.

## 2. Preserved Accepted Contracts & Unchanged Gates

- Accepted R1/R1a broker client (`timing-r2-win32-broker-client-v3.mjs` `1a6974e5...`), accepted R1a wire suite (`8e2d8bc2...`), pinned C# sources (`cfbade5b...`, `c1dc900f...`), deferred Stage A receipt (`9debada6...`), frozen V1/V2 broker binaries (`04bee4e0...`, `3981d195...`), `44/44` frozen V4 pins (`c857ca48...`), `13/13` consumed `screen1` manifest files, and all prior audits remain untouched.
- Compiler pin (`csc.exe` `46809206...`, `/warnaserror+`, `/deterministic` banned), host gates (`>= 2048/1536 MiB` RAM, `>= 4` CPUs, AC Online for Phases 1–2), watchdogs (`30s` build, `60s` phase, `180s` post-build total, `5s` shared cleanup cutoff), and sufficient-margin thresholds (`<= 600/400/250/500ms`) are 100% unchanged.
- **Exclusive Output Directory (only after separate owner authorization):** `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v4-run-20261202/`.

## 3. Exact Command After Separate Owner Stage B Authorization

```powershell
node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-stage-b.mjs --build-and-validate calibration/region-lab/timing-feasibility-r2-stage-b-v4.proposed.json
```

Until explicit owner Stage B authorization activates `approval.timing-feasibility-r2.json` for this exact V4 packet SHA-256, the CLI fails closed with exit code `2` and `TIMING_R2_STAGE_B_NOT_AUTHORIZED`.
