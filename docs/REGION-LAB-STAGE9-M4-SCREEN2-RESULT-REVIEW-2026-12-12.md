# Stage 9 M4 — manual screen2 result review

Date:2026-12-12 (Asia/Dhaka). Solo read-only evidence review after the owner ran PowerShell.

## Verdict: PHYSICAL_BOOTSTRAP_PREREQUISITE_VERIFIED

The owner executed the approved standalone launcher exactly once. All five declared private bootstrap/empty-Job/protocol-negative cases passed. Codex re-ran only the frozen read-only saved-run verifier, which returned verified:true and bootstrapScreenPassed:true. No new measurement or retry was started during this review.

|Case|Result|Recorded duration|Exit code|Closure|
|---|---|---:|---:|---|
|empty-job|PASS|418.07ms|0|Joined; no forced termination|
|fragmented-empty-job|PASS|103.95ms|0|Joined; no forced termination|
|duplicate-json|PASS|67.10ms|2|Joined; no forced termination|
|parent-eof|PASS|62.22ms|3|Joined; no forced termination|
|emergency|PASS|72.77ms|4|Joined; no forced termination|

Exit2 for duplicate JSON,3 for parent EOF and4 for emergency control are the required negative-case outcomes. They are not clean-release successes or unexpected process crashes. Both positive cases exited0 and completed the empty-Job fence/snapshot/channel/release sequence. All five retained the expected identity and private wire capture; joins completed, forced termination was false, fault lists and remaining process subscriptions were empty.

## Host and evidence

- Recorded supervised screen duration:2411.49ms (about2.41seconds).
- Minimum observed available RAM:2447.5859375MiB (about2448MiB), above2048MiB. CPUs:12, above4.
-93 resource observations and12 power observations:5 pre-case,5 post-case,2 polling. All sampled AC observations online; timed bracketing/gap gates passed. This is sampled evidence, not proof of uninterrupted eligibility between samples.
- Two positive cases retained five real clock exchanges each. The diagnostic mappings re-derive from the stored send/receive/native times under unchanged V8 assumptions. Drift assumptions and numerical accuracy are not newly accepted.
- All10 run-artifact hashes verified; receipt bytes match the activated receipt, consumed attempt and registration bindings. Raw replay verifies framing, sequence/identity/profile, handshake/clock/control causality and results, expected negative exits and actual stream/exit/close joins.
- All142 exact package pins and11 runtime-import modules still verify; preparation/activation audit hashes are unchanged. No source, binary, launcher, threshold or evidence byte was edited.
- Read-only process inventory finds0 WindowsWireShimV8 / timing-r2-win32-power-status-v2 processes after the manual run. No process was stopped by review.

## Exact lineage

Packet:da2c73801216915c40f6530033d610533ac8cca47b7303ac182c8917424a2a33

Activation plan:ba37ee065aa127333b4f1060aedc1ccc41af9fc313d27b6c7ba99fe3c71972b8

Run:s9-m4-bootstrap-v10-20261212-screen2

Active/saved receipt SHA256:dfdd2fc0a80cf2c59c3b787f5978c47b36c7b4415d6b309cebf971b8d3ee4c22

Execution mode:OWNER_MANUAL_POWERSHELL. Exclusive standalone marker records one measure invocation. Attempt record has attempt:1 and attemptConsumed:true. This authorization is spent; it must not be reused. The earlier RAM-blocked screen1 remains preserved as separate failed evidence.

Genuine run:docs/audit/region-lab-stage9-m4-v10-powershell-20261212/runs/s9-m4-bootstrap-v10-20261212-screen2/

Read-only review:docs/audit/region-lab-stage9-m4-screen2-result-review-20261212/ contains frozen-verify-run.json, post-run-packet-verification.json, review-outcome.json and post-run-process-inventory.json. The original standalone-screen.log and standalone-verification.log are retained in the approved package directory.

## What this closes and what remains

This closes the declared five-case physical bootstrap prerequisite on this Windows host: real private shim startup/identity/hello/bind/clock exchanges, empty-Job configuration/lifecycle, seven-byte parent-write handling and the specified protocol-negative exits. Pipe writes may be coalesced by Windows; no preserved OS chunk-boundary claim is made. Identity provenance remains trusted pinned-shim self-attestation on its private stdout matched to the held ChildProcess PID.

The raw result deliberately retains acceptance:false and productionCalibrated:false. This screen did not launch a workload child, test memory/process-limit saturation, prove descendant emergency containment or qualify full observer overhead, the broader14-cell runtime/load matrix, numerical agreement or production readiness. Its source capture/mapping physicalQualified:false fields are preserved; this report records the specific passed prerequisite rather than changing those fields into a broader claim.

Next: connect the actual workload/worker collector through a separately scoped private profile (the bootstrap entry/write gate currently forbids workload children), and finalize the broader runtime/load qualification package using these verified bootstrap bindings. Review/register/authorize any new physical execution separately. Then complete controlled-extension numerical qualification and real-backend workflows before M4 closure. No further execution or implementation was performed in this result review.

M4 ACTIVE; M5 PARTIAL; M6–M7 PENDING; Stage9 INCOMPLETE. Stage8 controlled completion and productionCalibrated:false preserved.

No new native/helper/preflight/measurement, receipt activation, rebuild, gate change, source/test edit, service/app operation, subagent, commit or push occurred during review. Uncommitted: genuine owner-run outputs and standalone marker/logs; this review audit/report; required shared docs. Claim released.
