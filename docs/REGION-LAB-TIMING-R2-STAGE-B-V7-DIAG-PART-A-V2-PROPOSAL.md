# Part A Telemetry-Only Bounded Phase-1 Diagnostic Implementation & Finalized v2 Packet

- **Date:** 2026-12-02
- **Author / Role:** `Antigravity` (sole Stage 8 implementation owner), returned for `Codex` source review
- **Review Basis:** [docs/CODEX-R2-V7-DIAG-PART-A-CONTRACT-REVIEW-2026-12-02.md](CODEX-R2-V7-DIAG-PART-A-CONTRACT-REVIEW-2026-12-02.md) (`99fd22a15809a8a2e64dedf98f7dba281757510050442115d988fd73689607f7`)
- **Finalized Non-Executable v2 Packet:** [timing-feasibility-r2-stage-b-v7-diag-part-a-v2.proposed.json](../calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v2.proposed.json) (`3b48bf0ea8b73165599346354637a11dd2d44d1e2083254fc626a0f38b3b9563`)
- **Complete 36-File Closure Inventory SHA-256:** `c43cde27cddb962188f9370a9234bb891543535d0bcbabd1deda69c5e592fd4b` (`33` preserved V7 pins + `3` additive Part A files; `31` local ESM modules, `0` missing)
- **Exclusive Verification & Mutation Audit:** [diag-part-a-v2-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v2-20261202/diag-part-a-v2-verification.json) (`0cf6f077598683b5f1c98ed303883b8c02cb90b02940f4a47ab2cb11831db25f`)
- **Status:** **PROPOSED FOR CODEX SOURCE REVIEW — NOT APPROVED — NOT EXECUTABLE — ZERO NATIVE EXECUTION, ZERO REBUILD, ZERO RECEIPT ACTIVATION, ZERO 50 MS PART B DRAIN, ZERO COMMIT/PUSH**
- **Milestone / Stage 8 Status:** `S8-M1` remains **ACTIVE** (awaiting Codex v2 source review -> separate exact owner diagnostic authorization -> bounded Phase-1 physical observation). Stage 8 remains **incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).

---

## 1. Additive Source Implementation Summary (Zero In-Place V7 Edits)

All 33 pinned V7 files (`65c1d1f3...`), both frozen V7 binaries (`f515a59e...`, `2ccd7299...`), V7 receipts/markers/evidence, and the reviewed v1 contract packet (`848a5f1f...`) + guide (`86f5f9bb...`) + audit (`acf735da...`) are preserved untouched byte-for-byte. Only three additive ESM files were created:

| Additive File | SHA-256 | Role |
|---|---|---|
| [timing-r2-diag-part-a-observer.mjs](../calibration/region-lab/lib/timing-r2-diag-part-a-observer.mjs) | `4b2fd0c0f9db7aa5460e788b8b27dc7b5723b1c9f8343698a46bb982a1bab008` | `DiagnosticWireCapturingBrokerClientV4` subclass of unmodified `Win32JobBrokerClientV4`, passive shadow raw-Buffer wire-byte tap, pre-normalization raw reply capture, real `reqId`/`jobId` correlation, honest direct-vs-derived provenance, 1 MiB fail-closed wire-log cap, and 8-class non-speculative outcome classifier. |
| [timing-feasibility-r2-stage-b-v7-diag-part-a.mjs](../calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs) | `072d7f8ac27ce844256f5e85b6ad32b26f0a289d893ce63e85c1eb90842108e0` | Dedicated one-shot Phase-1-only diagnostic CLI enforcing distinct diagnostic receipt (`approval.timing-feasibility-r2-v7-diag-part-a.json`), exact v2 packet + 36-file closure + 2 reused frozen V7 binary hashes, preserved V7 baseline hashes, absent R2 ledger, exclusive `wx` execution-start marker, and exclusive `wx` outputs. |
| [timing-r2-diag-part-a.test.mjs](../calibration/region-lab/test/timing-r2-diag-part-a.test.mjs) | `9aaf132b116d314e86281fe2a8d4e3d777eb9bd63633a6cbd3291efb2d318bde` | 7 deterministic tests (`DA-1`..`DA-7`) using disposable immutable in-memory receipt fixtures covering real Buffer wire-byte accounting, behavioral equivalence (capture OFF vs ON), host/overlap/timeout/malformed/late cases, invalid/incomplete precedence, 1 MiB byte-cap fail-closed behavior, and one-shot CLI gates. |

---

## 2. How Each Codex Binding Requirement Is Satisfied

1. **Real Wire-Byte Accounting & Pre-Normalization Capture (`DA-1`, `DPM1`, `DPM2`):**
   - `DiagnosticWireCapturingBrokerClientV4.onStdoutData(chunk)` runs a passive shadow `Buffer` tap BEFORE forwarding the exact untouched `chunk` to `super.onStdoutData(chunk)`, measuring exact `wireFrameRawBytes` (including `\r\n`/`\n`) and `wireLineTrimmedBytes` directly from original `Buffer` bytes (verified against whitespace-padded fragmented 5-byte CRLF chunks where `wireLineTrimmedBytes > Buffer.byteLength(JSON.stringify(parsed))`).
   - `handleBrokerMessage(msg)` pops the exact 1-to-1 raw-Buffer frame and captures verbatim `rawReplyBeforeNormalization` BEFORE calling `super.handleBrokerMessage(msg)` (which wakes `verifyJob`/`terminateJob` normalization), distinguishing wire JSON bytes, decoded child stdout/stderr UTF-8 bytes, broker-reported `outputBytes`, and `stdoutLineEndingObserved` (`CRLF`/`LF`/`CR_ONLY`/`NONE`/`EMPTY`).
2. **Honest Direct-vs-Derived Provenance (`DA-2`, `DA-4`):**
   - Directly observed: wire bytes, raw replies before normalization, handle identity (`role`, `generation`, `sessionId`, `scopeId`, `jobId`, `rootPid`, `identityToken`), `verifyExited`/`terminateOwnedTree` call order/returns/exceptions, final Phase 1 sample records, `samplerClose`, `brokerShutdown`, `cleanupProof`.
   - Explicitly labeled derived values with uncertainty: `initialForce` (derived from first cleanup call `verifyExited` vs `terminateOwnedTree`), `preCleanupReasons` (`directPreCleanupReasonsAvailable: false` because unmodified `OwnedHostSamplerR2` does not expose `sample.reasons` at line 860, paired with direct `finalSampleReasons` and explicit uncertainty), and `cleanupOutcome.forced`/`failure` (derived from `terminateOwnedTree` calls/errors/proofs).
   - Missing `win32Error`: always `win32Error: null` with `win32ErrorProvenance: "unavailable_in_frozen_broker_v4_wire"` (never coerced to `0`; verified by `DA-1`, `DA-4`, `DPM3`).
3. **1 MiB Wire-Log Cap & Uninterrupted Owned Cleanup (`DA-5`, `DPM6`):**
   - Exceeding `maxDiagnosticWireLogBytes` (default `1,048,576` B) sets `diagnosticBudgetExceeded: true`, refuses to store silently truncated proofs, allows the active sample to finish existing required owned cleanup cleanly (`unresolvedContainers === 0`, `brokerShutdown.exitCode === 0`), and forces `INVALID_OR_INCOMPLETE_DIAGNOSTIC`.
4. **Precedence & Non-Speculative Taxonomy (`DA-2`, `DA-4`, `DPM4`, `DPM5`):**
   - `INVALID_OR_INCOMPLETE_DIAGNOSTIC` strictly precedes `H1`/`H2`/`H3` on raw `reqId`/`jobId` mismatch, missing own key vs `null`, fabricated `win32Error: 0`, unresolved containers, failed post-terminate cleanup, malformed control frames, budget faults, or Phases 2/3 execution.
   - `H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT` explicitly sets `provesSpontaneousDrain: false`; 30 clean samples strictly classify as `INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES` (`claimsV7FailureVanished: false`, `stageBPassed: false`, `performanceAcceptanceEvidence: false`).
5. **Behavioral Equivalence (`DA-2`, `DA-3`, `DA-7`):**
   - Verified exact capture-OFF (`Win32JobBrokerClientV4`) vs capture-ON (`DiagnosticWireCapturingBrokerClientV4`) equivalence across 30-clean, H1-compatible, H2, H3, pre-cleanup failure, `OTHER`, host-RAM block, fixed-cadence overlap, `HOST_QUERY_TIMEOUT`, and hung-verify timeout (same RPC counts/`reqId`, validity, reasons, cleanup, unresolved counts, broker spawns `=== 1`, no early finalization).
6. **Live Deferred CLI & One-Shot Enforcement (`DA-6`, `DPM7`, `DPM8`, `PM1`–`PM5`):**
   - Invoking the CLI on the live repo exits cleanly with code `2` and `{"allowed":false,"error":"TIMING_R2_DIAG_PART_A_RECEIPT_MISSING","r2LedgerExists":false}` without writing any files or spawning any process.

---

## 3. Verification & Preservation Evidence

Executed via [run-diag-part-a-v2-checks.mjs](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v2-20261202/run-diag-part-a-v2-checks.mjs) (`mutant-loader.mjs` in-memory ESM hook) -> exclusive [diag-part-a-v2-verification.json](audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-diag-part-a-v2-20261202/diag-part-a-v2-verification.json) (`0cf6f077...`):
- **Syntax Checks:** `3/3` PASS.
- **Part A Test Suite:** `7/7` PASS (`DA-1`..`DA-7`; recorded 1 honest initial bug & fix in `classifyPartADiagnosticSessionR2` reading `st.sampleOutcome.cleanupComplete` instead of `st.cleanupOutcome.cleanupComplete`).
- **Mutation Coverage (`13/13` caught):** `8/8` runtime mutations (`DPM1`–`DPM8`, all `exitStatus: 1`, `timedOut: false`, caught via `AssertionError`) + `5/5` finalized v2 packet mutations (`PM1`–`PM5`).
- **Live Deferred CLI Check:** exit code `2` (`TIMING_R2_DIAG_PART_A_RECEIPT_MISSING`, empty stderr).
- **Existing Live-Tree Suites Visibility:** Existing `58/60` R2 test state (2 tests expecting deferred on-disk `approval.timing-feasibility-r2.json` while activated receipt `eecf342e...` is preserved untouched) remains visible and unaltered.
- **Full Preservation Verified:** `33/33` V7 pins, `36/36` v2 closure pins (`31` local ESM modules, `0` missing), preserved v1 contract packet (`848a5f1f...`) + guide (`86f5f9bb...`) + audit (`acf735da...`), `2/2` reused frozen V7 binaries (`f515a59e...`, `2ccd7299...`), `13/13` saved V7 run/launcher files (`f0c866fb...`), activated V7 receipt (`eecf342e...`), absent distinct diagnostic receipt & run dir, absent R2 ledger, frozen Broker V1/V2, `13/13` consumed `screen1` manifest files (`076ab7ea...`), and `44/44` frozen V4 pins (`c857ca48...`) intact.
