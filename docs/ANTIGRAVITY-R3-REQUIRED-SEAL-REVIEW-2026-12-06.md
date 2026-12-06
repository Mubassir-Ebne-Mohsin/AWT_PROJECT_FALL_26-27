# Antigravity Narrow Independent Source-Only Review: Codex R3 Mandatory Acquisition Seal (S8-M4)

- **Date:** 2026-12-06
- **Reviewer:** Antigravity (solo; no subagents; review-only — zero edits to implementation or existing tests)
- **Target:** Codex R3 mandatory acquisition-sealing correction (`docs/REGION-LAB-REQUIRED-ACQUISITION-SEAL-2026-12-06.md`)
- **Exact 8-file inventory:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-required-seal-20261206/source-inventory.json`
- **Verified inventory SHA-256:** `95ae313ab369018a005cf5019e2a6d9802d3b9d8a911a7903aa6b629cf55de3a` (exact match; 8/8 files matched)
- **Review audit directory (new, separate):** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-required-seal-antigravity-review-20261206/`
- **Verdict:** **`ACCEPTED_SOURCE_ONLY`** (**0 P1 findings**, **0 P2 findings** on the R3 mandatory-sealing correction; **NOT** package acceptance, **NOT** live PostgreSQL readiness, **NOT** native/physical authorization)
- **Milestone / Stage status:** `S8-M4` **ACTIVE**; Stage 8 **INCOMPLETE**; historical accuracy unchanged (**29 passed, 9 failed, 4 inconclusive of 42**); `0` physical attempts.

---

## 1. Independent Evidence Verification

All reported checks were re-executed independently without overwriting `pgcpu1-required-seal-20261206/`:

| Verification Check | Result | Artifact |
| --- | --- | --- |
| 8-file inventory SHA-256 (`95ae313a...`) & individual file hashes/sizes | **8/8 exact match** | `inventory-pins-syntax.json` |
| ESM syntax checks (`node --check`) across all 8 files | **8/8 pass** | `inventory-pins-syntax.json` |
| Prior enumerated pins (`prior-pins-enumerated.json`) | **256/256 unchanged** | `inventory-pins-syntax.json` |
| Prior reviewed V3 manifest (`943a6f53...`) & 18 V3 files | **18/18 unchanged** | `inventory-pins-syntax.json` |
| Prior V2 manifest (`10bf5628...`) | **exact match** | `inventory-pins-syntax.json` |
| New R3 regressions (`required-seal.test.mjs`) | **9/9 pass** (0 fail) | console / combined log |
| Combined offline suite (`test-files.json`, explicit 20 files) | **530/530 pass** (0 fail, 0 cancelled, 0 skipped, 0 todo) | `combined-530-tests.txt` |
| Behavioral mutation checker (`check-pgcpu1-required-seal-v1.mjs` into new dir) | **8/8 detected** (`testCodeFailure` + `AssertionError`, `syntaxChecked: 9`, 0 timeouts/import errors/cancellations) | `mutation-check/source-faults.json` |
| Independent adversarial probes (`independent-review-probes.mjs`) | **13/13 pass** (initial **8/13** preserved in `independent-probes-initial.json`; all 5 initial mismatches reflected earlier/stricter fail-closed rejection) | `independent-probes.json` |
| Existing tests / frozen sources modified | **0** | `git diff --name-only` |

---

## 2. Line-by-Line Review Against All Nine Scope Items

### 1. Automatic acquisition seal in `session V5` (`pgcpu1-typed-campaign-session-v5.mjs`)
- **Verified.** Manual `sealBridgeEvidence()` is disabled (`line 358`: throws `PGCPU1_TYPED_SESSION_V5_AUTOMATIC_SEAL_ONLY`).
- Inside `close()` (`lines 377–388`), after cleanup completes, `session V5` automatically enforces `clock.now() < cutoff`, invokes `buildRequiredAcquisitionSealV1(...)`, invokes `bridge.sealEvidence(built.input)` (which runs `lifecycle.sealEvidence` -> `verifyRawProof` -> `coverage-capture-v4` -> `reconcileCoverageGraphV2` + `validateActiveCapProofV3` + `verifyBootstrapAdmissionV3` + `verifyHistory` + `cleanupRoots`/`cleanupJobs` + full TDH trace join), and encodes the private acquisition evidence via `encodeRequiredAcquisitionSealV1(...)` (double-checking `seal?.metadataConsistent === true && bridge.snapshot().lifecycle.sealed === true && bridge.snapshot().lifecycle.capture.metadataConsistent === true`) within `16,777,216` bytes and `cutoff`.
- `closed.metadataConsistent` (`line 390`) strictly requires `acquisition?.metadataConsistent === true` alongside `cleanupComplete`, `controlClosed`, `before`, `after`, `faults.length === 0`, and `runtime?.savedEvidenceConsistent === true && runtime.metadataConsistent === true`.

### 2. End-to-end trace (`session V5 -> parent V4 -> result V4 -> cell V5 -> campaign V6`)
- **Verified.** Whitespace-ignored diff against the reviewed V3 baseline confirms clean, strictly additive versioned wiring with zero bypasses, zero legacy fallbacks, and zero fabricated success flags:
  - `session-v5` line 433 requires `parentEntry.bindTypedPgCpu1AcquisitionV4` exclusively (removed the prior `?? parentEntry.bindTypedPgCpu1Acquisition` fallback).
  - `parent-entry-v4` line 411 requires `assertTypedCampaignSessionV5(runtime, { native: true })`.
  - `result-v4` line 8 requires `assertTypedCampaignSessionV5(session)` via module-private `WeakMap` (`captureTypedCampaignRuntimeV3` rejects V5 sessions with `PRIVATE_SESSION`).
  - `cell-v5` wires `session-v5`, `result-v4`, `campaign-v6`, and `parentEntry.createTypedPgCpu1WorkloadV4`.
  - `campaign-v6` line 79 invokes `verifyTypedCampaignRuntimeV4({ runtime, permit, artifact, cleanup })` unconditionally for every cell.
  - All outputs retain `complete: false`, `physicalQualified: false`, `physicalQualificationAccepted: false`, `fittingAuthorized: false`, and `stage8Complete: false`.

### 3. Independent reproduction of R3 (`totalProcesses=2` and `activeProcessLimit=2048`)
- **Verified (Probes `P02-R3-repro-cell-and-campaign-v6-R3-count-2` and `P02-R3-repro-cell-and-campaign-v6-R3-cap-2048`).**
  - Both injected contradictions fail inside `session V5` automatic sealing with `PGCPU1_ACQUISITION_CAPTURE_CLEANUP_JOB` (count=2) and `PGCPU1_ACQUISITION_CAPTURE_HISTORY_LIMIT` (cap=2048), leaving `acquisitionSealConsistent: false`, `bridge.lifecycle.sealed: false`, and `runtime.savedEvidenceConsistent: false`.
  - Double defense-in-depth was observed: **both** `verifyPgCpu1SavedCellV2` (throws `PGCPU1_SAVED_V2_SETTLED` because `artifact.runtimeObserverCleanup.metadataConsistent` is `false`) **and** `verifyTypedCampaignRuntimeV4` (throws `PGCPU1_TYPED_RESULT_V4_BYTES`) reject the cell.
  - In `runPgCpu1ObservedCampaignV6`, cell 1 fails with `PGCPU1_TYPED_RESULT_V4_BYTES`, saves the invalid sidecar `runtime/<cellId>.json` containing the retained `pgcpu1-required-acquisition-failure-v1` bytes and contradictory `rawJobs`, disposes all native leases (`allDisposed: true`), sets `analysis.classification === 'inconclusive'`, and stops after cell 1 without retry (second invocation rejects with `ONCE`).

### 4. Missing, contradictory, lost, unjoined, or failed acquisition evidence
- **Verified (Probes `P04`, `P05`, `P10` + `required-seal.test.mjs`).**
  - `missing-job`, `loss`, `eventsLost: 1` (rejected early at `PGCPU1_REQUIRED_SEAL_CLOSURE`), `unknown-child`, `missing-postmaster-exit` (`PGCPU1_REQUIRED_SEAL_LIFETIME_exit`), and `bootstrap-job-count-mismatch` (`PGCPU1_ACQUISITION_CAPTURE_BOOTSTRAP_CLEANUP_COUNT`) all fail closed with handles released and raw failure evidence retained.

### 5. Exact bytes, hashes, context, exposure window, original cutoff, and complete cleanup
- **Verified (`pgcpu1-typed-campaign-result-v4.mjs` lines 14–33; Probe `P10`).**
  - `verifyTypedCampaignRuntimeV4` checks WeakMap provenance (`PRIVATE_RESULT`, including blocking `testOnly: true` results under native permits), exact SHA-256 of outer `evidenceBytes`, `cleanup.complete === true` (`CLEANUP_REQUIRED`), exact context (`runId`, `cellId`, `generation`, `scopeToken`, `sessionId`), exact `cutoffParentMs`, exact non-null `exposureStartParentMs`/`exposureEndParentMs`, canonical base64 + SHA-256 of `sourceRuntimeBytes`, and canonical base64 + SHA-256 of `sourceAcquisitionBytes` (`pgcpu1-required-acquisition-evidence-v1`, matching `context`, matching `cutoffParentMs`, `metadataConsistent === true`, `seal.metadataConsistent === true`, `boundSealInput`, `sources`).

### 6. Failed raw evidence retention, cleanup execution, deadline, serialization budget, partial startup
- **Verified (Probes `P06`, `P07`, `P08`).**
  - All cleanup (`workerJoin`, `bridge.finalize`, `collector.finalize`, `closeOwned`, `parent.close`) executes *before* the automatic seal block (`session-v5` lines 369–376 vs 377–388), so acquisition seal failures or timeouts never prevent handle/Job/pipe cleanup.
  - Partial startup failures (`observer-open` failure, `prepare` failure on `portBusy`) clean up owned resources, retain `pgcpu1-required-acquisition-failure-v1` bytes, and report `metadataConsistent: false`.
  - Deadline expiry before/during seal (`P07`) fails closed (`closed: false`, `metadataConsistent: false`, `PGCPU1_TYPED_SESSION_V5_ACQUISITION_CUTOFF`) while retaining failure bytes.
  - Serialization budget & canonical DTO bounds (`P08`): single oversized string rejected (`PGCPU1_ACQUISITION_JSON_VALUE`) and >16 MiB chunked payload verified against the `16,777,216` byte cap (`ACQUISITION_BUDGET_OR_DEADLINE` / `ACQUISITION_FAILURE_BUDGET` / `CAPTURE_BUDGET`).

### 7. Declared limitation: unknown descendants & remaining live PostgreSQL integration blocker
- **Fail-closed behavior verified (Probes `P04-unknown-descendant-fail-closed-postgres-backend-child` and `P04-unknown-descendant-fail-closed-initdb-boot-child`).**
  - `pgcpu1-required-acquisition-seal-v1.mjs` lines 27–32 build `known` strictly from `lc.leases` (journal-held roots + held cleanup leases) and `adoptedPostgres`, and line 32 refuses any frame whose `(pid, creationFileTime)` is not in `known` (`PGCPU1_REQUIRED_SEAL_UNJOINED_DESCENDANT`). It never invents a PID-only lease/nonce and never filters out unjoined frames.
- **Additional pre-physical integration blocker confirmed (NOT resolved by R3):**
  - Real Windows PostgreSQL 17 spawns mandatory multi-process descendants during both `initdb` preparation (`postgres --boot`/`--single` and build-required helpers covered by approved V2 coverage policy `5af3b8e3`) and live server execution (postmaster auxiliary processes such as checkpointer/bgwriter/walwriter/autovacuum plus client backend processes `c0`/`c1`/`createdb`).
  - Because `pgcpu1-acquisition-kernel-v6.cs` (`AdoptHeldPostgres`) adopts only the single direct-child postmaster and `buildRequiredAcquisitionSealV1` joins only `lc.leases` + `adoptedPostgres` (emitting only the single postmaster start/exit into `graph.events`), **any real multi-process PostgreSQL 17 run will deterministically fail closed at `PGCPU1_REQUIRED_SEAL_UNJOINED_DESCENDANT`**.
  - This is an honest fail-closed scope boundary for R3 (not a defect in R3's sealing gate), **but it remains a concrete source-integration blocker before physical qualification** — general live PostgreSQL readiness is **NOT** claimed.

### 8. Preservation of F1/F3/F5 and corrected R1/F2 & R2/F4 guarantees
- **Verified (Probe `P09` + diff inspection):**
  - **F1:** genuine WeakSet-branded `sourceBinding` preserved without `structuredClone`; cloned non-branded binding rejected.
  - **F3:** tampered ownership-marker bytes rejected at `adopt-postgres` (`PROVIDER_PG_PROOF`).
  - **F5:** `plannedEmergency: true` without required evidence returns `verified: false`, `pending: true`, `cleanupComplete: false`, and `verifyTypedCampaignRuntimeV4` rejects.
  - **R1/F2:** ordered `pgctl-stop` runs with live handles open through `rawJobEvidence` and `bootstrap-evidence`; early disposal fails (`PGCPU1_LAUNCH_JOB_HANDLE` / `CLEANUP_HANDLE_CLOSED`) and fails the seal.
  - **R2/F4:** actual frozen `PgCpu1MessageTransport` V1 wrapped by `PgCpu1ObservedMessageTransportV2` passes clean sync and async port closure and rejects exit code `7` (`CLEANUP_REQUIRED`).

### 9. P1/P2 findings & non-blocking live-qualification sizing observations
- **P1 findings on the 8-file R3 inventory:** **0**
- **P2 findings on the 8-file R3 inventory:** **0**
- **Non-blocking sizing/packaging observations for the next package phase:**
  1. **16 MiB sidecar headroom on real Windows:** In our full 73s+5s toy 1-DLL replay (`79` leases), `runtime.evidenceBytes` is already **8.56 MiB** (`8,976,613 B`: `3.10 MiB` decoded acquisition + `3.29 MiB` decoded runtime, base64-inflated inside one `16.00 MiB` JSON cap), and on R3 failure it reaches **10.47 MiB** (`10,981,393 B`) in part because `encodeFailedAcquisitionSealV1` (`pgcpu1-required-acquisition-seal-v1.mjs:68`) packs both `bridge: bridge?.raw()` (which already contains `observer.raw()`) and `observer: observer?.raw()` separately. On real Windows with full DLL lists and multi-process PostgreSQL descendants, this could hit `CAPTURE_BUDGET`; deduplicating retained raw bytes or sizing the sidecar layout should be evaluated during the pre-physical package/descendant phase.
  2. **Chronology disk pin & versioned entry pinning:** `buildRequiredAcquisitionSealV1` (`line 56`) reads `../pgcpu1-bootstrap-chronology.v3.proposed.json` relative to module URL (pin-verified against `BOOTSTRAP_CHRONOLOGY_V3_SHA256`), and native factories in `session-v5`/`cell-v5` require `bindTypedPgCpu1AcquisitionV4` and `createTypedPgCpu1WorkloadV4`. The prospective inactive qualification package must pin this exact V5/V4/V4/V5/V6 closure rather than the superseded V3/V4 set.

---

## 3. Exact Next Task (Do Not Start Implementation Here)

1. **Resolve the live multi-process PostgreSQL 17 descendant-identity integration blocker (source-only):** design, implement, and source-verify held-descendant identity capture / graph assembly for real PostgreSQL 17 `initdb` preparation descendants (under approved V2 policy `5af3b8e3`) and postmaster auxiliary/client backend descendants (including sidecar budget sizing/deduplication), confirming with the owner first if any frozen held-identity contract semantics would change.
2. **Complete the exact inactive qualification package review:** refresh the full transitive source/build manifest pinning the V5/V4/V4/V5/V6 + descendant-ready closure, exact Windows configuration/TDH catalog/device-alias closure, and exposure audit — **before** any separately authorized native compilation, binary freeze, or physical execution.
