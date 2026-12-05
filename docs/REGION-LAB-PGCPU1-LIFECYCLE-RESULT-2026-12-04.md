# S8-M4 PG-CPU1 bounded lifecycle/cleanup adapter — 2026-12-04

**ACCEPTED_SOURCE_ONLY. M4 ACTIVE; Stage8 INCOMPLETE.** The requested bounded session/lifecycle and cleanup adapter is implemented and tested through injected fakes. Historical full accuracy remains29pass/9fail/4inconclusiveof42. No live SQL, physical cleanup or measured representability is established.

## New files and interface

- calibration/region-lab/lib/pgcpu1-lifecycle-v1.mjs
- calibration/region-lab/test/pgcpu1-lifecycle-v1.test.mjs

PgCpu1FakeLifecycle requires explicit synthetic-injected-fakes mode, a run ID, injected monotonic clock/timer functions and a trusted fake transport. There is no default pg driver, connection configuration, network target, OS timer, child process, filesystem or native binding. It exposes start(),execute({clientId,jobId}),stop(),snapshot(). The transport supplies createClient/stopOwned/verifyOwned; fake client handles supply connect/query/end. These are trusted test callbacks, not a sandbox for malicious JavaScript. No real client/session has been created or queried.

## Lifecycle rules

Start creates two distinct handles, connects/configures both with the exact approved session commands, snapshots effective settings, verifies them **before** either oracle query, then validates both checksum results before READY. Any creation/connect/SET/settings/oracle failure stops admission and cleans up known ownership. No reconnect, replacement query or retry. Start calls during STARTING join the same attempt; STOPPED/UNCERTAIN cannot restart.

Engineering budgets are absolute: startup work5000ms; SQL-wrapper operation2500ms; pending-work drain3000ms nested inside one5000ms stop deadline. Failure cleanup can follow startup, so a failing start call may use its startup budget plus at most5000ms cleanup; it is not falsely advertised as a total5000ms call. These are injected-clock engineering constants, not a newly approved physical packet or hardware deadline proof. Each cleanup stage uses the **remaining** shared deadline rather than receiving a fresh budget.

Query admission is one job per known client, unique job IDs and at most50,000jobs. A wrapper timeout does not remove its raw source promise or free its busy handle. Actual source completion is recorded separately; late success cannot rewrite the timed-out wrapper. A late SQL error likewise remains a terminal source outcome. Query verdict is pinned once at source settlement, avoiding mutable-payload revalidation. SQL-wrapper success is not an HTTP client-success record; client deadlines remain a separate coordinator responsibility.

Stop disables new work, aborts pending startup, drains already admitted operations, then aborts shutdown-sensitive work, closes each known client once and requests owned-resource stop/verification. Unresolved sources, busy jobs, unclosed/unknown handles, bad namespace/listener/containment proof, missing clock/timer reliability or exhausted budgets yield UNCERTAIN. A wrapper timing out is not proof the underlying source terminated. PhysicalCleanupVerified always stays false. Raw errors/connection details are not logged; history uses bounded fixed codes/IDs.

All stop callers share one promise/attempt and a deeply frozen result. Nested arrays cannot be modified to forge clean status for later callers. Returned handles are captured even if an injected clock throws at settlement, so timing failure cannot discard ownership. Late factories never proceed into connection/setup or revive readiness. A cleanup already recorded uncertain cannot auto-upgrade after later source settlement; late handles remain visible in the live snapshot.

## Verification and preserved findings

-21/21focused virtual-clock tests pass; combinedM4suites110/110;2syntaxchecks passed. No real sleep or SQL is used.
-21actual-sourcefaultchecks caught, baseline/restored21/21passed, original files unchanged. Faults cover physical mode, startup/query/drain/shared cleanup budgets, pending-source/busy ownership, post-stop stage fences, settings-before-oracle, mutable result verdicts, unknown handles, thrown clocks, retained handles, forced proof success, mutable/shallow cleanup outputs, listener/pending/unclosed proof, rearm caps and duplicate cleanup attempts. No canceled/time-killed tests were counted as detections.
-Independent read-only reviewer Descartes reran21tests and returned ACCEPTED_SOURCE_ONLY with0remainingblockers in the narrow review.
-Initial12/14result is retained. One new fixture counted settings-labels as SET commands; the corrected selector preserves the exact8SET expectation. A real implementation issue admitted a job before a synchronous clock failure; clock validation now precedes job ownership and returns a rejected Promise consistently. Self-review also added timer-rearm failure and pinned query-verdict regressions.
-Independent review reproduced two further blockers: a throwing settlement clock bypassed the permanent CLOCK issue and lost a returned handle, and cached stop output could be mutated into false clean status. Both exact regressions now pass; the initial review is preserved.
-12prior protocol/source/evidence hashes remain unchanged. Official offline R3packetverification passes64sourcepins withmeasurementAuthorized:false,nativeExecuted:false. Only the new test imports this module; no normal application/legacy/physical execution path changed. No commit/push; new work remains uncommitted.

Run focused synthetic tests from the repository root:

    node --max-old-space-size=192 --test calibration/region-lab/test/pgcpu1-lifecycle-v1.test.mjs

Audit: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-lifecycle-20261204/ contains the initial test/review results, source-hashed final independent review, full mutation evidence/runner, preservation and checkpoint JSON.

## Limits and next source-only task

Promise deadlines require a progressing trusted injected clock/timer and callbacks that return promptly; this adapter cannot interrupt a synchronously blocked thread. The future physical adapter needs external owned-worker/containment watchdogs and actual sampler/namespace/clock/cleanup proofs. Fake stopOwned/verifyOwned declarations do not authenticate real cleanup. Effective settings were compared only against fake responses, not read from PostgreSQL. No driver/network/native/process/migration, physical registration/receipt/ledger, measured fitting or acceptance was activated.

Next: connect the reviewed lifecycle/allocator/qualification pieces to explicit authoritative worker/sampler/containment interfaces and finalize the physical monotonic-clock/rate/drift contract before a source/binary/plan freeze. Keep the physical-start boundary unavailable while testing those bridges with injected fakes. Independently review a concrete exact qualification packet before requesting separate physical authorization. Whole-campaign stochastic/coverage/saturation choices, fresh fitting and all-case measured accuracy remain open under the same M4 milestone.
