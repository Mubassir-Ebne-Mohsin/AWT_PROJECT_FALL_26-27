# Stage8: occupied CPU worker correction proposal

Date: 2026-11-29. Status: ready for exact engineering-only owner review; not implemented, not approved, not calibrated.

Packet: `calibration/region-lab/occupied-cpu-r1.proposed.json`.

SHA256: `a33bf3eeed8ed9135931a665f5c53d4cab291fd4992c9bb3074d7a98ca6ee9b3`.

This is the next bounded step in Stage8. It settles CPU-worker timing and release semantics before code changes. It is not a complete v5 measurement protocol and does not resolve PostgreSQL timing, stochastic variability, successful-sample sufficiency or saturation uncertainty.

## The chosen correction

Use **one empirical occupied-slot duration** per affected CPU resource, replacing its processing-only service demand. Do not independently add both processing and overhead distributions.

Record each admitted invocation with a unique session/root/job/resource/slot-generation identity and these timestamps on one declared monotonic clock:

| Timestamp | Meaning |
| --- | --- |
| q | Enqueued in the controller |
| s | Slot reserved immediately before work-message dispatch |
| b / e | Worker CPU processing starts / ends |
| f | Completion bookkeeping finishes and this slot becomes ready for dispatch |

Require `0 <= q <= s <= b <= e <= f <= fixtureEndMs`.

- Queue wait: `s-q`; never service demand.
- CPU processing: `e-b`; diagnostic metadata for affected nodes.
- Occupied service demand: `f-s`; sampled once.
- Occupied overhead: `(b-s)+(f-e)`; a diagnostic decomposition, never added again.

Capture f at the actual release transition. Scheduling gaps between release and the next dispatch must be recorded separately; the proposal does not pretend that every controller scheduling pause is CPU occupancy. Missing, duplicate, foreign, interrupted or malformed fitting records invalidate the fit rather than being silently repaired or excluded.

At numerical service completion, release the worker slot and drain its FIFO **before** starting downstream work. Retain the logical call for its downstream result. Physical worker occupancy, logical call completion, and queue job acknowledgment are separate lifetimes. Queue workers release CPU occupancy before acknowledgment processing, while in-service job accounting remains until ACK.

Use explicit slot ownership so downstream completion, failure, cancellation or an outage cannot decrement the same slot twice. A client timeout remains immutable and does not itself release admitted work. Existing bounded retained-work, deadline and drain policies stay in force.

## Important refinement to the earlier diagnosis

Source inspection of `calibration/region-lab/lib/v3-method.mjs`, around lines136–140, confirms the existing observation complement is:

`(clientCompleted-scheduledArrival) - (serverPreEnd-handlerEntry)`.

It excludes the **entire server-handler interval**, including worker IPC inside that handler. Therefore the earlier diagnosis's suggestion that this residual might absorb server-internal worker overhead was too broad. The confirmed gap is that occupied worker messaging time is absent from processing-only resource demand; it is not hidden inside this particular residual.

Keep the client complement formula and apply it once at return without holding slots. Do not subtract worker occupancy from it again. New fitting evidence is still required for any future campaign; no old fitted residual or CPU sample is activated by this proposal.

## Scope and implementation boundaries

Affected resources: single/app, replicas/app-1 and app-2, cache/backend, queue/worker, external/external, and failover/primary and fallback. PostgreSQL pool resources, controller-local Map stages, cache lookups and all other resource lifetimes retain their current semantics.

Introduce separate private occupied-cpu-r1 fixture, mapping, engine and test modules with a standalone engineering runner. Do not edit registered v4 fixture/mapper/CLI/engine entry bytes for this slice. Reuse unchanged pure helpers where appropriate; any private fork is explicit and must be regression-checked. No hosted API/public schema activation is included.

The new private entry is `simulateRegionalOccupiedCpuR1`, with private envelope `stressforge-region-occupied-cpu-engineering-v1` and engine version `region-lab-calibration-occupied-cpu-r1`. Normal API and worker parsers must reject private controls.

Future fitting uses all eligible fresh fitting-only occupied spans, 200–10,000 samples per resource, up to60,000ms per span, with existing profile/sample/byte budgets. Preserve chronological records and their hash, and a sorted independent equal-weight empirical sampling copy. No trimming, floors, clipping, extrapolation, favorable completion selection, fallback to processing-only profiles or validation-data fitting is allowed. These are requirements for a future separately approved full protocol, not authorization to collect evidence now.

## Engineering verification after approval

The packet specifies11 required checks covering FIFO accumulation, two-slot concurrency, release before slow downstream work/queue ACK, retained work after deadlines, failure/outage/cancellation single release, cache bypass, span identity/completeness, private schema/budget rejection and legacy isolation.

Seven deliberate faults must be detected:

1. Replace occupied demand with CPU processing only.
2. Add occupied overhead twice.
3. Hold an affected slot throughout its downstream child.
4. Release a slot on client timeout.
5. Release again when the child finishes.
6. Include worker IPC again in the client complement.
7. Accept a missing or foreign occupancy span.

After these checks, run appropriate scoped type/lint/build and unchanged-entry regressions. Existing tracked tests cannot be weakened; any obsolete expectation requires the repository's separate test-change approval. Passing this engineering slice does not close Stage8.

## Checks performed for this proposal

Fourteen proposal-invariant, synthetic arithmetic and preservation checks passed. Examples include ten10.2ms occupied jobs plus0.3ms client delay yielding102.3ms for the last observation; with two slots,51.3ms. A deliberate processing-only arithmetic fault was caught. These are analytical reference checks, **not verification of the proposed engine implementation**.

All94 registered v4 source byte hashes match. Parent protocol, failed report and measurements-manifest hashes match the recorded review. No fixtures, database jobs, measurements, model replays, profile refits or approval receipts were executed/created.

Evidence and reproducible proposal checker:

- `docs/audit/region-lab-calibration-2026-11-28/occupied-cpu-proposal-checks.json`
- `docs/audit/region-lab-calibration-2026-11-28/check-occupied-cpu-proposal.cjs`

The checker is a read-only validator of this packet, legacy-source hashes and arithmetic references. It must never be described as a passing engineering implementation suite.

## Approval and remaining sequence

The existing approved v4 packet's `registration.changePolicy` states: “any protocol change requires a new proposal SHA/owner approval; any source change after registration invalidates that run id.” Its execution contract separately requires exact-method approval before integration and later measurement authorization.

Review and approve the exact SHA above **for engineering only**. Then implement and verify this slice. PostgreSQL representability and stochastic/evidence issues follow as separate steps. Only after those methods are settled should a complete fresh-data protocol be registered and separately authorized for measurements. The v4 FAIL, missing/inconclusive evidence, thresholds and consumed authorization remain intact.

User has confirmed the development migration warning stopped. That is owner-reported runtime recovery, not an independently observed end-to-end Region Lab run. The drag-and-drop canvas remains a separate UI gap and is not part of Stage8 calibration.
