# Stage 9 M4 — V9 bootstrap package execution-readiness review

Date: 2026-12-11 (Asia/Dhaka). Solo author re-review; not an independent-agent review.

## Verdict: CHANGES_REQUIRED

Reviewed packet: 25ea9ba73ac3e8855b5c95782a581c7d47e7dccb317406cbdba3e91787269891. Activation plan: 510556a822167994943711e82d823332f5a5a71b0fbccef0fad5c5188a7f43f1. Its 122 pins/9-module runtime closure still verify, but structural verification does not establish execution readiness. This review supersedes the earlier readiness implication. Do not activate this packet.

## R1 — P1: observed host failure does not prevent the next native acquisition

Location: calibration/region-lab/stage9-qualification/bootstrap-runtime-v9.mjs:37–45, particularly the await at43 followed by acquisition at44–45.

The pre-case check runs before the asynchronous power query. During that await, resourceTimer can set resourceFault=true (or the power monitor can set powerFault). With no active child yet, reconciliation has no target. When the await resolves, the code proceeds into the spawner/case without rechecking the latching flags or deadline. The later post-case check eventually fails the screen, but a new case has already started after a known ineligibility.

Offline reproduction executes the original runAuthorizedBootstrapV9 function body unchanged, with all imported host/process/filesystem operations injected. The first memory observation is4096MiB. During the power-query await the existing resource callback observes1024MiB. Expected new case entries:0; observed:1. No actual process is created. Source SHA256:8f5d805935fc648e124b4dd4a63d2fd02e5f9ccd5d50aa184bcc8e1ccf8ccda2.

Required correction: latch and recheck eligibility/deadline after every awaited eligibility operation and immediately at the acquisition boundary. A pending gate failure must cancel/fence an acquisition before a child starts. Add advancing-clock/resource/AC-failure regressions covering the await-to-spawn transition, and keep the original budget.

## R2 — P1: saved-run verification can report a passed prerequisite with contradictory provenance and no raw capture

Location: calibration/region-lab/stage9-qualification/bootstrap-runtime-v9.mjs:56–70, especially the partial lineage checks at62/65 and summary-based analysis.

The verifier checks JSON-file hashes and a subset of mode/run fields. It does not require the actual attempt-record format or receipt lineage, reject an explicitly injected session diagnostic, require/replay raw process chunks, or establish host/power observation coverage over the case windows. Thus matching self-authored artifact hashes can conceal contradictions that the verifier is supposed to detect.

Offline reproduction uses all five genuine injected fixture cases with exact proposed profiles. It preserves their truthful INJECTED_TEST_NOT_PHYSICAL session labels, removes every raw process capture, and changes only the process summary mode toPHYSICAL_CAPTURE_NOT_QUALIFIED. The attempt is explicitly labelled SYNTHETIC_REVIEW_FIXTURE_NOT_AN_ACTUAL_ATTEMPT. Ten identical-time synthetic power summaries and one synthetic host summary are supplied. No receipt is activated and no physical run occurs. Despite these contradictions, the unchanged real verifyBootstrapRunV9 returns verified:true, bootstrapScreenPassed:true, status:BOOTSTRAP_PREREQUISITE_PASSED. It still reports acceptance:false/productionCalibrated:false; this is a false bootstrap-verification result, not a demonstrated numerical-acceptance bypass.

Required correction: validate exact attempt/registration/receipt and physical-capture provenance, require complete raw capture with digest/sequence/identity/profile/clock/control consistency re-derived from it, and validate timed host/power coverage for every case. Missing or contradictory evidence must remain failed/inconclusive. Add deliberate removal/tampering/injected-provenance/coverage regressions. This requirement is internal evidence consistency; local files are not cryptographic proof against a party rewriting an entire evidence set.

## Evidence and reproduction

- docs/audit/region-lab-stage9-m4-bootstrap-review-20261211/counterexamples.json contains both confirmed counterexamples.
- review-counterexamples.mjs reads the actual pinned runner source and existing test-fixture function. The runner body is evaluated with injected dependencies; five EventEmitter-based cases use only offline reference components. It imports the actual saved-run verifier. No Worker/native/helper/database/HTTP call is made.
- synthetic-capture-NOT-PHYSICAL is intentionally fabricated review data, outside the authorized runtime output root. Its attemptConsumed field is synthetic input for the negative test, not an actual attempt/ledger/receipt. Never count or promote these files as qualification evidence.
- To reproduce into a fresh directory from the repository root: node docs/audit/region-lab-stage9-m4-bootstrap-review-20261211/review-counterexamples.mjs docs/audit/region-lab-stage9-m4-bootstrap-review-20261211/reproduction-fresh
- Original package pins remain unchanged. Prior143 offline passes and9 fault detections are retained as development evidence; they did not cover these integration/verifier gaps. No implementation or existing test was edited in this review.

## State and next work

Original receipt remains INACTIVE; active receipt and genuine run directory absent; actual attempts consumed:0. No native execution/loading, helper query, host preflight, measurement, compilation, fitting, service operation, commit or push.

Next task: correct R1/R2, add the missing regressions and assertion-detected faults, preserve this candidate/evidence, prepare revised exact source/packet pins and recheck readiness before seeking runtime authorization. Do not relax host gates or reuse a historical build-only authorization for execution.

M4 ACTIVE; M5 PARTIAL; M6–M7 PENDING; Stage9 INCOMPLETE. Stage8 controlled completion and productionCalibrated:false preserved. Uncommitted: this report/audit directory and the three shared documentation updates. Review claim released.
