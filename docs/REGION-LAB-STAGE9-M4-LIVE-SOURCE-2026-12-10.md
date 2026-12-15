# Region Lab S9-M4 — exact mapping, bounded transport and root capture

Date: 2026-12-10 (Asia/Dhaka). Solo implementation and author verification; no independent-review claim.

**M4 ACTIVE; Stage 9 INCOMPLETE. Source/offline checkpoint only.** Stage 8 controlled-fixture completion is preserved; `productionCalibrated:false`. No physical collection, live listener/request, real Worker, native build/load/execution, PostgreSQL, host preflight, fitting, production build, activation of a physical receipt, commit or push occurred.

## Implemented source

Fifteen additive ESM files extend the preserved nineteen-file reference foundation. The actual V2 schema/engine is used for prediction. Seven privately branded, immutable mappings bind graph, service demand, pool, breaker, retry, scaling, DNS, arrival plan and model identity. The controlled scope has one read operation, US-origin traffic, explicit constant service times, zero network payload/delay and no application waiting queue. These assumptions do not describe arbitrary production infrastructure.

The real HTTP implementation binds only ephemeral loopback, uses a private request token, bounds sockets/requests and request/reply bytes, publishes ownership before acquisition, rejects replacement/async logical ownership, and keeps cleanup accounting distinct from operational errors. Tests exercise this implementation through fake HTTP/EventEmitter ports; no socket was opened.

The monotonic scheduler keeps one coherent timestamp per synchronous reference turn while retaining actual wall timestamps for transport observations. Late timer delivery is never backdated. Workload epoch starts after listener acquisition; a future campaign supervisor must independently bound acquisition time. Fatal callbacks latch failure and stop rearming. Pending/execution budgets are explicit. This is not an OS memory/process containment claim.

The private permit loader verifies exact packet/receipt/runtime/source hashes, relative import closure, prescribed cells and runtime flags. Loading and one-shot ledger consumption are separate. Tests consume only clearly labelled `OFFLINE_PERMIT_TEST` fixtures in disposable temporary directories; these cannot unlock physical constructors. No reviewed physical registration or receipt was activated. Static import closure is not an untrusted-code sandbox.

Asynchronous root capture preserves original scheduled deadlines, actual publication/observation evidence, unsent roots and bounded raw late/duplicate replies. Late success cannot replace a timeout. Invalid transport timestamps invalidate capture. Cancellation and clock failure resolve explicit evidence; failed timer cancellation remains owned and visible. Capture always returns `cleanupComplete:false`, `acceptance:false`, and `physicalProvenanceVerified:false`; a future campaign supervisor must separately join owned driver shutdown and validate all required proof.

## Numerical diagnosis and corrections

Initial ideal-clock comparisons did not match. Their JSON/log evidence is retained. Four causes were corrected only in new versioned files:

1. Earlier prototype application waiting was a single deployment queue, whereas the model queues per replica. The new declared mapping sets application waiting to zero on both sides; the original prototype is unchanged.
2. Independent bisection and production integrated-arrival inversion differed at floating-point ties. `shared-arrival-binding.mjs` now publishes exactly the production arrival schedule to both sides, with its own source/model fingerprint. Only the workload planner is shared; resource/policy implementations and outcomes remain independent. No prediction or observed outcome is used to tune inputs.
3. Expiry phase zero, completion phase one, graph transport phases and breaker completion ordering affect same-time state. New versioned reference composition/resources encode these explicitly.
4. Application fallback must be consulted only when the cached DNS endpoint is unavailable. Healthy cached answers retain their endpoint. New DNS evidence separates encountered stale answers (`staleAnswers`) from actual stale dispatch (`staleSent`); downstream production telemetry mapping still requires an explicit projection.

At the declared ten-second ideal-clock fixture, model/reference offered and successful root counts and p50 match in all seven families. Healthy pool and autoscaling each have 1,000 successes and matching p95. Other families have fewer than 1,000 successes: their latency qualification remains **inconclusive**, even where raw sample values exist. No sample floor, numerical threshold or historical evidence was relaxed. These are analytical diagnostics, not measured acceptance.

The initially authored unconditional legacy-trace parity assertion was wrong after the intentional queue/DNS changes. Its failing log is preserved. It was replaced in the new test file with explicit actual-model/root/latency checks and fixed expected counts; no prior test was edited or weakened.

## Verification

Full suite **137/137 across 14 test files**, **34/34 ESM syntax checks**, **19/19 prior sources**, **315/315 model/runtime pins** and frozen **17-source Stage 8 protocol** verified. Exact exit statuses and inventories are in [verification.json](audit/region-lab-stage9-m4-live-mapping-20261210/verification.json). `fault-results.json` and `capture-fault-results.json` record passing baselines and seventeen syntax-valid copy mutations, detected by assertions; repository source stayed unchanged during those checks. New focused regressions also cover malformed timestamps, clock failure, partial acquisition, cancellation failure, publication capacity, byte limits and private-brand denials. The full serial suite and all ESM syntax checks are recorded alongside the frozen Stage 8 protocol verification.

## Execution readiness: BLOCKED_NOT_READY_FOR_EXECUTION_REVIEW

`inactive-source-review-packet.json` is a byte-pinned source checkpoint, **not** an executable campaign packet, approval receipt or request to run measurements. The historical inactive draft remains untouched.

The next source task is the campaign supervisor: connect host/resource eligibility, the exact mapping and permitted cells, provider acquisition, root capture, owned shutdown, raw artifact persistence and lifecycle metric projection under one non-resettable run/cleanup cutoff. In particular:

- Enforce prospective RAM/CPU/AC eligibility and continuous resource/power validity; qualify actual clock/runtime/HTTP behavior. Private permission is not host eligibility.
- Integrate an external execution watchdog and truthful process/RSS ownership proof; the provider owns no child processes but its Node process still consumes resources.
- Project and independently compare pool, breaker, retry, scaling and DNS lifecycle telemetry, including warmup/window/end conventions and ambiguous stale-answer/retry counters. Root-count agreement alone is insufficient.
- Freeze an exact qualified matrix, repetitions, sufficient successful samples, all-case accuracy/invalidity rules and total budget before collection. Ten-second diagnostic defaults are not a final acceptance design.
- Assemble and review complete source/runtime/configuration provenance, exact inactive execution registration/receipt and PowerShell launcher. Only then obtain separate owner authorization for physical qualification/collection; no automatic retry.

M4 also retains real-backend save/reopen/run/cancel/compare/export workflow acceptance. M5 measured performance/full accessibility, M6 security/execution containment and M7 production rehearsal/release remain open under the unchanged seven-milestone scope. All changes in this checkpoint are uncommitted; the claim is released after evidence and shared status are saved.

Audit: [docs/audit/region-lab-stage9-m4-live-mapping-20261210](audit/region-lab-stage9-m4-live-mapping-20261210/verification.json). Inactive source packet SHA-256: `e733bd4753a255091806a6e2275bb960a3df037f46e0403e4ae020698b819154`.
