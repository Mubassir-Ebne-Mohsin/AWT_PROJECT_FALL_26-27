# PG-CPU1 parent coordinator and collector — 2026-12-04

Status: **ACCEPTED SOURCE-ONLY**, through injected launch, transport, clock, timer and provenance dependencies. S8-M4 remains ACTIVE; Stage 8 remains INCOMPLETE. Historical full accuracy remains 29 passed, nine failed and four inconclusive out of 42.

## Implementation

`calibration/region-lab/lib/pgcpu1-parent-coordinator-v1.mjs` composes the reviewed worker/sampler/containment bridges, native SQL endpoint interface and bounded lifecycle. It checks source binding before launch and after cleanup; registers persistent launch identities before admitting requests; starts both configured clients; requires a valid resource sample before exposure; schedules each declared root from one exposure origin; uses two round-robin slots and a 128-entry FIFO; and records every scheduled, admitted, rejected, timed-out, successful or unexecuted request.

Client deadlines are absolute exposure-origin + schedule offset + 1000 ms. A client timeout does not cancel its already-issued database operation or change its eventual source result. Queued admitted work that cannot be issued before shutdown is retained with `UNEXECUTED_ADMISSION`, not silently dropped or treated as a successful drained run. Periodic monitoring is anchored to the exposure grid; an in-flight sample is joined before the final post-exposure capture. Conservative causal coverage checks retain the original interval uncertainty. `DONE` describes cleanup state only, not accuracy or qualification acceptance; `qualificationAccepted` is always false.

`pgcpu1-parent-ledger-v1.mjs` retains the proposed persistent role set (broker, PostgreSQL, SQL worker and resource worker) and every temporary helper's pre-resume identity and complete exit proof. At most eight helpers can remain active; up to 50,000 completed helper records can be retained within the byte budget. A PID may be reused only after its previous helper's exact identity has closed. Replayed scopes/proofs, foreign generation, non-suspended handles and late proofs fail closed. This is an engineering ownership ledger, not a physical attempt-consumption ledger.

`pgcpu1-source-closure-v1.mjs` verifies externally pinned manifest bytes, every supplied file's actual reader bytes, runtime identity, exact extracted edges, complete reachability and immutability. The extractor/resolver is explicitly injected. This validates the supplied graph against that extractor; it does not discover or authenticate the physical process's dependency set. The parser, resolver, full roots and their own dependencies must be pinned in a later physical packet.

`pgcpu1-parent-broker-cutoff-v1.mjs` adapts the frozen V5 cutoff API only when the broker and coordinator use the identical parent clock function. The old API's immutable same-process `timeOrigin` coordinate offset is used without observing current wall time or translating another process's clock. Flooring the coordinate conservatively shortens the native cutoff by less than one millisecond and never extends the parent deadline. Exact binding and this engineering choice require review in a future physical packet. No accepted native source was changed.

The collector retains source/raw-operation status, original wire requests/replies, complete supplied source binding, cutoff acknowledgement, request outcomes, worker traces, lifecycle snapshot and helper proof history. An early primary cleanup failure triggers at most one scoped fallback while the original cutoff still permits it. The original failure remains inconclusive; fallback is not a retry, new budget or acceptance rescue.

## Verification

- **22/22** new focused injected tests passed.
- **178/178** combined M4 tests passed, zero failed/cancelled/skipped.
- **27/27** deliberate actual-source fault checks were detected in temporary copies; timeout/cancellation are not detection.
- **Five** syntax checks passed.
- **22** historical/accepted snapshot pins remain unchanged; official frozen R3 packet verification still reports **64** source pins with measurement and native execution disabled.
- Independent reviewer **James** accepted the final narrow re-review, independently running **22/22** focused tests. The 27 mutation results are main-agent evidence.

Regressions cover late database completion after client timeout, all 132 outcomes in a burst (130 admitted/timeout, two rejected, unexecuted queue identities retained), more than eight helper completions, stuck startup, source drift, missing persistent ownership, wrong-scope cleanup, invalid memory, immutable stop/cutoff, helper PID/proof reuse and external dependency/hash drift.

Initial evidence is preserved under `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-coordinator-20261204/`. The first suite passed 10/14: a virtual clock advanced before setup microtasks drained, and partial cleanup proof fields needed an explicit successful-verification latch. The fixture now yields an event-loop turn before advancing virtual time; success assertions stayed strict. Main-agent regressions subsequently reproduced a missing scoped fallback after cutoff-ack rejection and a launch invocation after early stop; both were corrected and re-reviewed.

The initial fault campaign caught 25/27. The isolated stop-state fence was redundant with the issue fence; the final mutation removes both dispatch fences as one combined feature. It does not prove each redundant fence independently. The scope-proof mutation originally hit fallback rather than normal verification; its target and a direct foreign-scope regression were corrected. No accepted prior test was edited or weakened.

## Physical integration boundary

This implements composition against an explicit injected launch/transport/control seam. It does **not** supply a real OS launcher, MessagePort/pipe client, PostgreSQL cluster factory, runtime dependency extractor or executable physical entry point. There is no default physical side effect, and the prior physical-start guard still refuses startup.

The proposed persistent-role ledger requires distinct process PIDs and pre-execution launch registration. A physical factory must genuinely provide those guarantees. It must not invent suspended Win32 bindings for existing Node worker threads sharing a PID, relabel PID-only observations as kernel proofs, or assume the frozen power-helper launch profile can launch arbitrary PostgreSQL/Node processes. The topology and ownership mechanism need concrete source integration/review before an executable packet can be prepared.

Injected `verifyBinding`, launch, stop and verification functions remain trusted. Their affirmative fixture values are not authentic containment evidence. The source graph tests use fixture bytes and an injected extractor, not a newly approved closure of installed Node/pg dependencies. Synchronous blocked JavaScript cannot be interrupted by these injected wrappers. If a fallback has no time left under the frozen deadline, it refuses to start rather than creating another allowance.

Next: implement/review the concrete physical launch/transport and ownership binding compatible with the chosen process topology, pin the actual extractor/runtime/source graph, and map collector artifacts into qualification analysis. Then prepare an exact non-executable qualification packet and activation plan for independent review. Any compilation, physical startup, PostgreSQL query, measurement or campaign activation remains separately authorized. Fresh fitting and all-case measured accuracy acceptance remain later M4 gates.

No physical preflight, process/native launch, real SQL, database mutation, receipt/registration activation, fitting, numerical engine change, production activation, commit or push occurred. Source-only files, audit and shared documentation remain uncommitted.
