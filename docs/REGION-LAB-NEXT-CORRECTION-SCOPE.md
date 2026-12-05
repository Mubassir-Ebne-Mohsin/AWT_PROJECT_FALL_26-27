# Region Lab: next correction scope

Date: 2026-11-29. Status: design proposal only; not an approved v5 protocol or measurement authorization.

The v4 campaign remains FAIL. Its validation data is now diagnostic evidence, not untouched evidence for a repair designed using those results. The development database migration repair is separate from numerical calibration.

## Work order

| Step | Deliverable | Completion evidence |
| --- | --- | --- |
| 1. Define resource timing | Explicit processing, slot occupancy, queue wait and observation boundaries | Timeline examples and interval accounting; no double counting |
| 2. Build isolated checks | Deterministic small CPU-pool/queue/cache fixtures and analytical cases | Each targeted fault detected; restored checks pass; no acceptance claims |
| 3. Specify PostgreSQL representability | Prospective method for testing load stability and service correlations | Method and decision rules fixed before any new measurement; unsupported fits refuse activation |
| 4. Specify stochastic evidence | Cache/routing variability, rare-success and percentile-boundary checks | Distinguish model defects from independent-sample variability without discarding cases |
| 5. Prepare exact versioned packet | Protocol, source manifest, sample lineage and fresh-data partitions | Exact bytes reviewed and approved before integration/registration |
| 6. Verify and measure separately | Engineering review, then separately authorized fresh campaign | All frozen gates pass; inconclusive remains incomplete |

## Timing contract to settle first

For each admitted CPU job, distinguish:

1. Arrival and enqueue.
2. Slot reservation and physical dispatch.
3. Worker processing start/end.
4. Parent receipt of completion and slot availability.
5. Downstream completion and client observation.

Queue wait is not service demand. The worker's dispatch-to-completion interval includes its processing and occupied messaging overhead. The gap from processing end to the next processing start is a diagnostic view, not another demand to add on top of the complete occupied span.

The candidate design must represent occupied overhead at the resource where it occurs. A return-only observation delay cannot substitute for it. If a parent resource is freed before a downstream call in the physical fixture, its numerical slot must not accidentally remain held throughout that downstream call.

Before implementing, settle these alternatives explicitly: a single empirical occupied-slot span, or non-overlapping processing/occupied-overhead phases with an explicit release boundary. Select based on observability and accounting, not whichever better matches the failed heldout results. The existing fitting observation complement can include the same overhead: moving it into occupancy requires a new, fitting-only residual decomposition. A simple addition risks double counting.

Each resource needs source/span lineage, finite bounds, original ordering/hash, and explicit treatment of warmup, failures and incomplete spans. Do not sample an IPC round trip as PostgreSQL service: that span can include waiting for a connection.

## Isolated checks before any campaign

- One job: processing plus occupied overhead and client return delay reconcile exactly.
- Backlogged jobs: occupied overhead accumulates in following queue waits; client-only delay does not occupy the server.
- Two slots: the two service lifetimes are independent, with correct shared FIFO admission and release.
- Downstream calls: release boundaries match the physical resource, including failure paths.
- Deadlines: timeout remains immutable; admitted work retains resources until its actual completion; finite drain and cleanup remain enforced.
- Cache: hit bypasses backend, miss uses backend, and p95 can move across the 95% successful-cohort boundary without a percentile implementation defect.
- Faults: remove occupied overhead, hold it twice, release early, relabel late success and change resource routing; targeted checks must catch each relevant defect.

Synthetic examples establish semantics, not production realism or calibration accuracy. Keep public reference profiles and normal hosted behavior unchanged until any separately approved integration scope permits changes.

## PostgreSQL investigation requirements

The saved fit-versus-heldout shift proves a representability concern, not its OS/database cause. New engineering experiments must be specified before collection, with explicit workload, connection reuse, warmup, load order, independent repetitions and interval definitions. Record connection acquisition separately from query duration and preserve chronological samples.

Evaluate whether a single distribution remains defensible across the declared load range, and whether timer/scheduling or cross-request correlations dominate. Refuse unsupported fitting rather than selecting a load-specific mean from validation evidence. A new load-aware model or a changed fixture is a material method change that needs exact specification and approval. Do not promote the current 15.89 ms observation into a fitted constant.

## Stochastic and evidence requirements

Physical and numerical cache/routing decisions currently differ by design. The corrected method must explicitly retain independent streams or propose paired exogenous choices with their tradeoffs. Pairing can isolate queue/service errors but is not evidence that independent deployments share outcomes. It requires a new protocol; it must not be introduced silently to improve scores.

Near-zero successful throughput makes relative errors sensitive to a handful of requests. Overload can also leave too few successes for latency gates. Record those limitations without adding a post-hoc absolute floor, ignoring overloaded cases, substituting all-request latencies or collecting extra favorable repetitions.

Saturation resolution must be declared before fresh observations. The current touching brackets are correctly inconclusive. Any proposed ladder change must be bounded, predeclared, reviewed and versioned; never extend a failed ladder opportunistically.

## What remains fixed

Existing v4 protocol bytes, receipts, profiles, predictions, raw records, reports, sources and consumed authorization remain unchanged. Existing numerical accuracy and resource gates remain unchanged in this scope. No failed case is deleted or reclassified as a pass. Do not average away required all-case failures. Do not reuse v4 validation seeds/observations as untouched acceptance evidence for this repair.

The next exact packet must define fresh fitting and untouched validation identities, new numerical/mapping versions, occupancy/residual semantics, new evidence rules if any, budgets, approvals and lineage checks. Alternative methods must be resolved before that packet is submitted, not left as implementation discretion.

The existing v4 change policy says: “any protocol change requires a new proposal SHA/owner approval; any source change after registration invalidates that run id.” Engineering approval and later measurement authorization are separate. This planning document grants neither.

## Current checkpoint

The missing `RegionLabStorage1795600000000` migration has now been applied to the development Docker PostgreSQL database after a private backup. All five Region Lab tables exist; the singleton execution slot is idle; existing table row counts are preserved. Port5001 was not listening during the check, so a live backend/API verification is still needed. This resolves a database prerequisite; it does not change Stage8's FAIL status.
