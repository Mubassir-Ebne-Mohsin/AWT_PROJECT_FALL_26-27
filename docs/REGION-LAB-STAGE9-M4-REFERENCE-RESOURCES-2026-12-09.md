# Stage 9 M4 independent reference resource checkpoint — 2026-12-09

**Pool/service and breaker/global-retry reference primitives verified offline. M4 ACTIVE; Stage 9 INCOMPLETE. No physical collection.**

## Implemented

Added four files under calibration/region-lab/stage9-qualification: reference-resources.mjs and its tests; reference-policies.mjs and its tests. Reference production modules have no imports from the numerical engine or production policy state machines. They use injected monotonic, cancellable, deferred clocks and event journals; no real timers/listeners/processes/native execution are provided. Existing six analyser/collector/adapter source pins verify unchanged. This is self-review by the author, not independent acceptance.

Pool reference: finite ready/in-use/connecting populations, bounded FIFO waiters, constant setup delay, fail-fast zero queue, acquisition/root timeout precedence, one-shot cancellation/release, orphan setup visibility and full connection retirement/setup conservation. A root timing out does not release its lease while active service continues. Service reference independently bounds active slots/queue, preserves FIFO, cancels queued work but does not preempt active work, and exposes true normal/forced cleanup. Force cleanup continues across failing completion callbacks and reports aggregate errors. Setup/service timers guard against late completion after force.

Breaker reference: CLOSED/OPEN/HALF_OPEN, rolling completion observations, explicit counted failures, bounded probes and open duration, stale-epoch/duplicate immunity, pre-dispatch reservation refund and reopening when uncounted outcomes make the recovery target unreachable. Owned in-flight attempts are retained through normal stop and marked forced only on force cleanup.

Retry reference: a single explicit global budget, bounded root identities and retry sequences, initial/ratio deposits, capped lazy refill without timers, EPS-aware one-shot spending, idempotency/max-attempt/deadline/non-retryable CIRCUIT_OPEN suppression, warmup-carried tokens and measured-root counters, exact end balance and measurement-only minimum. The caller supplies validated delay; jitter generation, overlapping budget coordination and full request retry orchestration are not implemented by this reference module.

These are deliberately bounded controlled primitives, not a full SQL/pool protocol, Kubernetes service or general production emulator. Constant setup/service demands are supported here; idle eviction/stochastic demands, autoscaling and DNS references and complete family workloads are not qualified. No claim of parity over unsupported features or of measured accuracy is made.

## Verification

Final offline suite **52/52 passed**, zero skipped/failed:25 prior tests plus27 new reference tests. The injected collector integration yields one success, one timeout and one rejection while keeping the timed-out service lease until real fake-clock completion; cleanup is verified in the fake runtime, explicitly not physical provenance.

**12/12** syntax-valid source faults detected after a27-test reference baseline, with every mutant failure reported as an assertion error. Faults cover deadline classification, setup delay, FIFO, active cancellation, stale epochs, probe refund, open duration, counted-failure semantics, retry EPS, deadline boundary, warmup balance and token spending. Repository bytes stayed unchanged during fault runs. Initial fault result10/12 is retained: timer-only timeout classification lacked a direct test; early-setup failure rendered a function-bearing diff as ERR_TEST_FAILURE. Added the timer-only regression and used an equivalent primitive setup assertion. No predicate or existing test was weakened. Prior test/fixture logs and self-review cleanup hardening are retained.

Stage8 read-only protocol verification still passes17 frozen sources, manifest3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183. productionCalibrated:false unchanged. Existing packet/audit bytes were not rewritten to absorb new work; its inactive BLOCKED status remains correct. See [verification.json](audit/region-lab-stage9-m4-reference-20261209/verification.json) for current source pins.

## Next

1. Implement independent autoscaling and DNS reference semantics with event-order/cancellation/cleanup tests.
2. Compose exact seven-family controlled workloads and map numerical configuration to reference configuration without importing engine policies; add lifecycle comparisons.
3. Implement/qualify bounded live driver, monotonic clock and physical ownership/resource/cleanup provenance. Current injected collector is synchronous; it is not a qualified asynchronous physical transport.
4. Finish exact scenario/source/runtime/arrival/repetition/rule/budget inventory, raw artifacts and inactive authorization/ledger/launcher. Review the complete packet before requesting separate physical execution authorization.

M4 real-backend workflows and M5–M7 gates remain open. No live services, native compilation/loading, preflight, fitting, activation, measurements, commit or push. All changes uncommitted; solo/no subagents; claim released.
