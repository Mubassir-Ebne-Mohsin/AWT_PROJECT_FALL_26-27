# Codex review: timing-r1 harness requires changes before physical screen

2026-11-30. Reviewer only; no Antigravity implementation files or submitted evidence edited. Candidate audit SHA25691decaaeff3531d8696ce867019931aef7ff9bbbd68e6a48c314f30b4a25b7aa,9 candidate file hashes verified. Codex independently reran52 synthetic tests:52 pass,0 fail, exit0. Seven submitted mutation outcomes remain submitted evidence, not rerun here. Passing current tests does not cover the failures below. Measurement receipt remains deferred/0 attempts.

## Required engineering corrections

### 1. High: native descendant/exit proof is asserted without evidence

calibration/region-lab/lib/timing-r1-native.mjs:106 marks closed=true on both error and close. Lines114/130 return treeBounded:true and exited:closed/remainingPids:[] when no checkDescendantsFn is supplied; the physical sampler defaults that hook to null at164. Root closure does not establish descendant exit. Error alone is not exit evidence either. terminateOwnedTree kills the root first at120, then runs PID tree kill at121, introducing a race with losing the root's tree identity. If root already closed it skips tree kill entirely.

Pure fake-handle counterexamples reproduced (no real process): default proof claims exited:true with a modelled descendant still alive; an error event claims exited:true while fake root remains alive. Implement verifiable owned-tree containment/exit proof or fail closed when proof unavailable. Do not manufacture an empty descendant list, rely on PID identity alone, or infer exit from error. Require authorization/capability before every actual native spawn entry; createOwnedChildScope is currently exported with native defaults and no receipt argument. Add tests for the real default proof path, not only injected checkDescendantsFn success.

### 2. High: delivered resource evidence can be stale and still pass

Collector lines397/410 test sample-local work duration and endParent-last.parentReceivedAt; neither measures capture freshness at receipt or end. common sampleOrigin is not bound to resourceWorkerTimeOrigin; cross-origin capture age must be checked with the declared coordinate contract or conservative bounds, never naive relative-clock subtraction. Resource-worker preflight can wait for echo readiness before anchoring without rechecking actual capture freshness.

Counterexample with equal parent/sample origins shifts capture/start/end3000ms earlier while retaining delivery times:3001ms delivery age, resourcesValid:true. Fix origin/generation binding, delivery-age and final capture-age checks; keep<=2000ms rule. Add queued/delayed delivery, pre-anchor stale capture and mismatched origin tests. Do not change the approved clock method silently; if conservative proof needs a method revision, submit exact packet first.

### 3. High: cleanup is not one shared bounded5s phase

Collector lines357–362 awaits parentSampler.close(), resource.close(), echo.close() serially. Each can consume its own5s; worker close then awaits terminate() without an independent bound (workers lines138–159). Cell watchdog/timers and abort listener are already removed before these awaits. Thus total cleanup may exceed5s or hang, and forced resource-thread termination is not proof its PowerShell children were cleaned up.

Use one immutable cleanup deadline shared across every resource, RPC, child and worker exit wait. No new action after that deadline; report unresolved evidence/inconclusive rather than claiming completion. Ensure native child containment survives worker termination. Test independently stalled parent close, resource/echo close, terminate and descendant proof, including cumulative cleanup delays. Do not substitute a global kill or extend the limit.

### 4. Medium: common-monitor scheduling differs from the approved packet

Packet commonMonitoring.schedule places anchored periodic sampling in the common resource worker. Collector lines211–244/293 schedules parent timers and sends sample RPCs; resource worker handler only samples on command. This adds parent timer/RPC work and couples resource sampling to the same parent stalls being diagnosed. Match approved worker-owned scheduling and disclose the required anchor handshake, or submit an exact revised protocol for owner approval before activating a different method. Existing engineering approval does not silently approve this deviation.

### 5. Medium: whole-cell timer trace validation is incomplete

Collector lines445–447 checks only nonempty arms/callbacks and rearmCounts. It does not join sequences to observed deadlines/dispatch/terminal events. Root cancellation records and cell-end trace from timerLedger are not retained in raw; only root arm/callback copies are attached at346–355. Validator recordCount omits actual callback/arm entries. Raw metadata can therefore pass despite invalid proof.

Counterexample replaces first root arms/callbacks with [{}]; lifecycleValid:true. Preserve complete timer-chain evidence including cancellations/end; validate key/kind/sequence, finite monotonic instants, requested delays, callback ordering/rearms/deadlines and root final observations, with exact whole-record/byte accounting. Add missing/duplicate/foreign/changed arm/callback, missing end/cancel and budget tests. Preserve source/data; never repair raw records.

## Additional pre-run checklist

- Source allowlist has13 modules/reference files but omits test/verification-runner versions required by registration.beforeStart. Pin those reviewed engineering inputs in final registration or explicitly bind their immutable audit hashes.
- CLI catch always prints started:false/attemptConsumed:false. Exceptions after ledger creation or final report writes can misreport state; consult authoritative ledger/registration and retain partial evidence.
- Handoff mentions512KiB raw budget; implementation default is approved64MiB (small injected test limits are separate). Correct documentation, not the approved limit.
- Synthetic tests do not establish native OS containment or physical readiness. Retain appropriate limitations even after corrections.

## What Antigravity should do next

Claim a corrective engineering checkpoint. Preserve current reviewed sources/audit byte-for-byte and create a separate versioned candidate with fresh exclusive evidence. Convert the four counterexamples in docs/audit/region-lab-calibration-2026-11-28/review-timing-r1-harness.mjs into rejection regressions targeting the new candidate (the review script intentionally demonstrates current acceptance defects). Add shared-deadline and worker-schedule tests. Keep old tests; no weakened assertions. Run focused suite, types/lint and targeted assertion-based faults with exact counts.

Maintain timing/accuracy/resource thresholds. If implementing the approved behavior, existing engineering approval applies. If changing methodology, present exact new packet for owner approval. Do not request a measured attempt until these review blockers are resolved and a stable checkpoint is reviewed. No physical timing probe, real power query, live worker campaign, SQL, commit or push is authorized by this review. Antigravity implements; Codex reviews only.

## Evidence and preservation

Reviewer counterexamples: timing-r1-harness-review-counterexamples.json. All9 submitted candidate file hashes,10 frozen diagnostic sources and22 saved artifacts verified unchanged after replay. No old raw result, receipt, approval, profile, engine or test was edited. All work local/uncommitted. Stage8 remains incomplete; Sequence A cannot yet be accepted as measurement-ready.
