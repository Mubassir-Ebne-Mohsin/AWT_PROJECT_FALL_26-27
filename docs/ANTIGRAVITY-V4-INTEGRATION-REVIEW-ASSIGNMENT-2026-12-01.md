# Antigravity assignment: independent V4 integration review

2026-12-01. Assigned by the owner through Codex. Awaiting Antigravity pickup; Codex has not contacted or started an external agent.

## Objective and scope

Independently review the V4 timing integration engineering checkpoint for correctness and conformance to the existing timing-r1 proposal plus approved V4 containment addendum. Produce evidence-backed findings before any physical screen authorization. This is a review assignment, not authority to repair production code or execute a physical preflight/campaign.

Read AGENTS.md, latest PROJECT-STATE/HANDOFF entries, docs/REGION-LAB-TIMING-R1-V4-INTEGRATION.md and the integration audit directory docs/audit/region-lab-calibration-2026-11-28/timing-r1-v4-integration-20261201/. Respect the user's sequential, usage-conscious preference: start with source/evidence inspection and use focused synthetic reproductions when useful; do not repeat all existing checks without a specific reason.

Primary files (read only): calibration/region-lab/lib/timing-r1-integration-v4.mjs, timing-r1-harness-v4.mjs, timing-r1-resource-worker-v4.mjs; calibration/region-lab/timing-feasibility-v4.mjs; calibration/region-lab/test/timing-r1-integration-v4.test.mjs. Trace dependencies into the preserved V3 collector/coordinator/sampler/worker endpoint and frozen broker V2 adapter. Verify actual call ordering, not merely comments or passing counts.

## Required review questions

1. Does physical authorization fail before any spawn, including synthetic-factory boundaries, CLI and exception paths? Can a deferred receipt consume an attempt or create misleading registration?
2. Is there exactly one parent-owned broker per preflight/cell, shared across parent/common samplers, with no worker-owned broker? Are worker ownership, fixed-workload validation, parent registration-before-resume and reply/completion handling correct across actual MessagePort operations?
3. Are per-query deadlines distinct from the immutable cell cleanup cutoff? Check propagation, locking races, expired/delayed messages, worker termination and pre/post proof validity. Trace all error paths, including launch/close failures and rejected parent registration. No orphan/unresolved ownership may become successful cleanup.
4. Does broker termination/exit fit inside the same5000ms budget and affect cell validity even when the coordinator has zero registered containers? Inspect resource and port shutdown ordering, late work and raw bounds accounting.
5. Do static source pins include actual transitive runtime/test dependencies and frozen binary/provenance? Is shared process overhead disclosed and included identically in all modes? Do saved artifact metadata, validator behavior and version labels accurately describe what was executed?
6. Is56-test/four-fault evidence sufficient for engineering review and honestly distinguished from physical timing? Identify any missing targeted checks, using reproducible counterexamples rather than speculative blockers.

## Ownership and outputs

You own only a NEW docs/ANTIGRAVITY-V4-INTEGRATION-INDEPENDENT-REVIEW.md and NEW evidence under docs/audit/antigravity-v4-integration-independent-review-20261201/. Never overwrite existing evidence. Review scripts and synthetic counterexamples may be added there. Canonical source/test files, broker source/binary, receipts/protocols, calibration data and Codex readiness files are read-only. Do not read .env, install tools, weaken tests, change thresholds, commit or push. No native broker/worker workload or physical preflight/timing campaign is authorized by this assignment.

Codex separately owns registration-readiness preparation and will not modify your outputs. Mark your own assigned row Active on pickup after checking claims. Wait until Codex's coordination row is Released before editing shared status; reread those files immediately before updates. Preserve every other's entry. If a conflict is present, write only your exclusive review artifacts and return the handoff.

Report findings with severity, absolute file/line references, concrete trigger, consequence and minimal proposed correction. Distinguish reproduced defects, source-only findings and optional improvements. Retain failed reproductions/fixes to your tooling. If no blocking findings exist, state the scope and limits of that conclusion; do not claim Stage8 completion. Return output paths, verified hashes/check results, blockers and next recommendation. Release your claim at checkpoint. Implementation fixes return to Codex for a separately scoped corrective task.
