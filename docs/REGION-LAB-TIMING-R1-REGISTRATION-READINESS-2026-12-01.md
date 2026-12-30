# Codex task: timing registration readiness

2026-12-01. Read-only prerequisite audit completed while Antigravity's independent integration review is assigned separately. Snapshot: docs/audit/region-lab-calibration-2026-11-28/timing-r1-registration-readiness-20261201.json.

## Checked without running workloads

Current final engineering evidence and candidate hashes match.64 frozen/prior hashes remain unchanged. Static V4 source inventory resolves; deterministic nine-cell plan generation succeeds with existing seed9103, fixed mode/rate order and original plan hashes. Scheduled workload duration is151000ms (151 seconds), excluding preparation and potentially additional lifecycle overhead; it is not an end-to-end runtime promise. Timing/containment packet hashes and current unchanged limits are captured in the non-executable snapshot.

The timing receipt is still deferred_pending_separate_authorization with zero authorized attempts and attemptConsumed:false. This audit has not changed it. Authoritative ledger state was inspected read-only and is captured in the snapshot; no run ID, registration, physical preflight or campaign was created. Current host RAM/power eligibility was not measured.

## Before any measurement registration

1. Finish the independent Antigravity V4 review and resolve/reverify its concrete blocking findings.
2. Refresh this snapshot after source fixes; today's source hashes are provisional review inputs, not a final measurement freeze. Verify all transitive runtime sources, frozen compiler/broker provenance, receipts and relevant verification artifacts.
3. Reconcile the reviewed integrated method with the existing timing-r1 proposal and V4 containment addendum. Any material method delta needs a prospective version and exact owner approval; retain all previous versions and thresholds.
4. Prepare the exact reviewable measurement authorization/registration package and authoritative attempt handling. Owner approval must explicitly cover physical measurement; engineering/native-test approval is insufficient. Do not fabricate or silently enable a receipt.
5. Only after that approval, run the authorized resource/power preflight under unchanged gates (at least2048MiB available before measurement,1536MiB during, plus the existing CPU/power rules). A failed gate is not permission to relax it or retry a consumed attempt.
6. Freeze the final source/binary/plan pins, preserve exclusive registration and run evidence, and run the separately authorized nine-cell screen exactly once under its approved attempt policy.

## Parallel coordination

Antigravity owns an independent source/evidence review and exclusive review artifacts, without canonical code edits or workload execution. Codex's readiness work is complete and its claim is Released. After the review, Codex can address findings and assemble the final approval package. No new code work is competing with Antigravity's review snapshot.

Stage8 remains incomplete. Last reported full accuracy comparison remains29 passing,9 failed and4 inconclusive of42; these engineering checks do not supersede it. Later work still includes corrected PostgreSQL diagnosis, worker-occupancy/database fitting verification, cache/cohort mismatch, overloaded latency sampling/capacity brackets, and a fresh separately approved full accuracy campaign with disjoint fitting/held-out data.
