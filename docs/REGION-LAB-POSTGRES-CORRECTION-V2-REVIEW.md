# Antigravity review integration: PostgreSQL correction v2

2026-11-29. Owner supplied a read-only Antigravity review. Codex checked its findings and created a separate synthetic collector revision. No measured campaign, SQL, OS tuning, service changes, commit or push.

## Accepted and verified

1. Settled client timeouts were not cancelled. V2 keeps expiration handles outside raw clients and removes/clears them during terminal settlement. Expiry callbacks stop immediately for aborted or settled clients. The timer is armed before endpoint.send so even synchronous synthetic completion cancels it.
2. Completion sampled the clock three times. V2 uses one parent observation for doneParent, deadline classification and terminal time; dispatch and expiry decisions also use a single checked observation.
3. The collection-end timer could fire early. V2 checks the immutable anchor+18000 deadline before completing the drain window. Abort handling continues to finish immediately.
4. Timeout immutability coverage was incomplete. A new strict test verifies the timeout timestamp precedes late SQL completion and remains within the expected synthetic deadline bound, including repeated1.6ms early wakeups.
5. Physical refusal coverage was narrow. New cases verify default/physical/mismatched synthetic requests reject before endpoint, timer, signal or host side effects. Dead physical branches are removed from V2.
6. Missing composition test added: corrected PgDiagnosticPool, injected FakePool and V2 collector produce raw evidence accepted by the unchanged validateCell under an advancing worker clock.
7. Verification reproducibility corrected in a NEW runner and result: check-pg-correction-v2.cjs runs the full suite, all declared fault checks, syntax/lint, frozen hashes and descriptive saved-trace analysis, then writes its entire result with exclusive creation. No manual audit-field additions are required. Prior script/result are preserved as historical evidence with their known reporting mismatch.

## Verification and retained initial failure

38 tests pass:25 original diagnostic tests unchanged,7 prior boundary tests run against V2 without assertion edits,6 new review tests. Five targeted assertion-based faults caught: old dead-timeout behavior, old split completion observations, old early finish, removed terminal immutability and removed physical refusal. Both new ESM files pass syntax/scoped lint. All10 registered diagnostic source hashes,22 measured artifacts and3 Antigravity-reviewed candidate hashes remain unchanged.

The first fault-check pass exposed an inadequate new timer-counting fixture: it inspected fn.name, but the collector wraps callbacks. The original dead-timeout behavior therefore wrongly passed that new test. Tracking the distinctive fractional expiry delay in this controlled fixture exposed the intended failure, without weakening the zero-callback assertion. The reproducible rerun catches all five faults. Mutation output data-URL stacks are sanitized to avoid storing huge encoded source strings.

## Findings not activated as methodology changes

Initial-delay rounding and a new per-root rearm cap are not introduced here. Existing rounded rearms, timer cleanup,60s cell watchdog, finite arrival count and synthetic scheduler iteration bound remain. Multi-step early wakeups are tested, but nonadvancing/adversarial clocks are not established as physically supported. An additional cap or rounding policy needs prospective method consideration; it cannot silently change a registered diagnostic. V2 remains physically inaccessible.

## Read-only timing analysis

Saved605-root delay p50=6.4143ms, p95=13.8658ms, p99=14.7867ms, max=15.4530ms. Within20ms of memory-sample completion,24 roots had p99=13.8658ms; remaining581 had p99=14.8326ms. Tail delay is not confined to those completion neighborhoods. These are descriptive subsets, not a significance test or causal diagnosis. Memory sample completion times do not reveal sampling start or block intervals. Absolute send-phase modulo15.625ms counts do not demonstrate a fixed Windows tick; phase bins have unequal final width and are recorded without fitting a timer explanation. Timer resolution, IPC and event-loop effects remain hypotheses.

## Coordination and next task

Antigravity's supplied review is archived unchanged as antigravity-correction-review.txt. It did not edit the candidate. Codex owns implementation and shared status; use a fresh read-only review of V2 only if another review is desired, and avoid parallel edits to these files. Source version is pinned by hashes in pg-stability-correction-v2-checks.json.

Next: prepare a bounded parent/worker timer-feasibility proposal with declared arm/callback/rearm observations and existing5ms p99/50ms maximum gates. Probe execution needs separate authorization; no full18-cell rerun is authorized. Preserve consumed attempt and all failed evidence. Physical timing feasibility and Stage8 completion remain unproven.

New files: pg-stability-correction-v2-collector.mjs; pg-stability-correction-v2.test.mjs; check-pg-correction-v2.cjs; pg-stability-correction-v2-checks.json; archived review; this guide. All local/uncommitted.
