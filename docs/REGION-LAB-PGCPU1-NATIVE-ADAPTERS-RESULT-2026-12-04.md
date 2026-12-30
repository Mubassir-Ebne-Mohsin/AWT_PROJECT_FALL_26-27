# PG-CPU1 native protocol adapter increment — 2026-12-04

Status: independently accepted SOURCE-ONLY. S8-M4 remains ACTIVE; Stage 8 remains INCOMPLETE. Historical accuracy remains 29 passed, nine failed and four inconclusive out of 42.

## Implemented

- `calibration/region-lab/lib/pgcpu1-native-codec-v1.mjs`: bounded request/reply endpoint using local BigInt-origin timestamps, context/request/sequence checks, opaque parent cleanup cutoff and retained unresolved requests. It requires an immutable byte inventory verified against an external digest and requires the endpoint's runtime binary identity to match the inventory's Node entry.
- `calibration/region-lab/lib/pgcpu1-sql-emitter-v1.mjs`: persistent node-postgres Client API adapter, two client identities, actual `processID`, session SET acknowledgements and effective settings readback, checksum oracle, registered root/job queries, bounded reservation/release instrumentation and explicit driver cleanup. The emitter does not construct or import a driver by default. A future authorized factory supplies the actual configured disposable clients.
- `calibration/region-lab/lib/pgcpu1-broker-evidence-v1.mjs`: pre-resume launch registry and strict translation of frozen V5 launch/handle/exit/shutdown fields. Raw evidence and its hash are retained alongside normalized bridge fields. No missing PID, token, array, exit flag or shutdown flag is inferred.
- `calibration/region-lab/test/pgcpu1-native-v1.test.mjs`: 22 new injected regressions, including driver-to-endpoint-to-wire-to-worker-bridge composition, replay, wrong settings/checksum, partial clock failures, native scope/identity drift and incomplete shutdown.

The frozen worker uses the prior fixture; its source is preserved. This is an additive adapter increment, not a replacement of historical evidence or a claim that the full physical harness is connected.

## Evidence

Combined M4 suites: **156/156 passed**, zero failed/cancelled/skipped. Focused new suite: **22/22**. Four syntax checks passed. All **29 deliberate source defects** were detected in temporary copies; timeouts and cancellations do not count as detection.

Independent reviewer Lagrange accepted the narrow re-review with zero remaining P1/P2 findings and independently ran all 22 focused tests. Two initial P2 findings and their reproductions are retained: sampler registry scope/generation mismatch and lost partial trace on a completion-clock failure. Both are corrected. SQL traces are stored before execution; settled outcome is retained before completion-clock reads; unresolved timestamps remain null with `clockCaptureComplete: false`.

The first fault campaign caught 24/26 defects. Direct emitter-root and no-op endpoint-replay regressions were added to isolate checks previously masked by the parent bridge or driver behavior. The new inventory requirement initially reached only one constructor fixture; all new fixtures were corrected. No accepted prior test was changed.

Eighteen snapshot pins are unchanged. Official R3 offline verification still reports 64 source pins, `measurementAuthorized: false`, `nativeExecuted: false`.

A read-only engineering inventory verified eight actual installed files: Node executable, pg entry point, worker emitter source, sampler/broker translator source, frozen broker source/binary and helper source/binary. Its digest is `a2d154e3b296d43afc117f071c39126dee40195c54c8afe10e5311204be13447`; runtime is Node v24.14.1, Windows x64. It is explicitly non-executable with zero authorized attempts. This snapshot is not an approved trust root, complete transitive closure or proof of which code executed. Initial Windows import verification failed before execution because an absolute path needed `pathToFileURL`; the corrected read-only verifier passed.

Audit directory: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-native-20261204/` contains initial findings/results, fault checks, combined TAP, final source hashes, disk inventory and independent decision.

## Boundaries and remaining integration

The endpoint is import-safe and has no worker/process/network/timer defaults. Tests inject driver and protocol fixtures; no SQL or native process was executed. Caller-provided JavaScript is trusted, not sandboxed. The emitter's registered roots do not by themselves establish full admission/FIFO/exposure lineage. Partial traces are retained as unresolved evidence, not passed to qualification as complete spans.

The broker translations consume real protocol shapes, but a parent-owned coordinator must still capture them from the actual client at the appropriate boundaries. No connection to a running broker or cluster is implied. The registry is bounded to eight members per sealed ownership scope and cannot yet serve as a whole-campaign historical helper ledger; completed ephemeral helpers need separately retained evidence and active-scope accounting in the collector. `creationToken` is mapped from the native pre-resume `identityToken`, not an asserted OS creation timestamp. Registry completeness, actual broker PID/lifetime and listener-observation provenance remain external obligations.

Power `capturedRemoteMs` means result observation. The actual helper API call is enclosed between `launchRequestedMs` and `powerObservedMs`; no exact API capture time or cross-domain offset is invented. Parent deadlines stay opaque in remote endpoints. Translating them to the frozen broker's local cutoff API requires a reviewed parent-owned integration; this increment does not introduce a new per-child budget or wall-clock conversion.

The engineering inventory checks selected actual bytes, not every driver dependency or transitive source. Approved packet/receipt binding, process launch identity, before/after source checks and full exclusion/fitting lineage remain necessary. Existing physical-start guard is unchanged and still refuses startup.

Next source-only integration: parent-owned launch/transport and collector wiring; complete admission/exposure/ownership/runtime/transitive-source binding; bounded ephemeral helper accounting; qualification collection/analysis. Then freeze an exact non-executable qualification packet, obtain independent review and request separate physical authorization. Fresh fitting and all-case accuracy acceptance remain later M4 gates.

No live SQL, PostgreSQL launch, native execution, physical preflight/measurement, receipt/registration activation, fitting, numerical engine change, production activation, commit or push occurred. New files and shared documentation remain uncommitted.
