# Region Lab transport repair r1 — 2026-11-29

**Current status — 2026-11-29:** Exact v4 engineering approved and verified with244 tooling checks. Bounded transport, fitting/campaign/analysis/CLI integration and deferred launcher are implemented; measurements remain deferred and no v4 run exists. See [v4 integration evidence](REGION-LAB-V4-INTEGRATION.md). Earlier proposal-only and v3 execution statements below are historical.

**Readiness review — 2026-11-29:** Keep-alive repair remains verified, but timeout socket destruction remains a campaign risk. A bounded diagnostic and inactive v4 method proposal are ready for review: [v4 transport plan](REGION-LAB-V4-TRANSPORT-PLAN.md). No active collector changes or new campaign occurred.

Engineering repair verified locally; measurement acceptance remains incomplete. The owner approved repair/testing by replying proceed after the pilot diagnosis. No new measured campaign was authorized or run, and the previous one-attempt authorization remains consumed.

## Change and reason

calibration/region-lab/lib/fixture.mjs now uses server.keepAliveTimeout=5000 instead of1000. The installed Node24.14.1 agent subtracts its default1000ms buffer from the server's hint. The old timeout therefore prevented reusable idle sockets; the repair leaves a positive interval after each completed HTTP response. This is server IDLE lifetime after response completion, not request/client deadline extension. Server request/header timeouts remain5000; client deadlines, timeout destruction, admitted-work retention and finite limits remain unchanged.

The source file and new calibration/region-lab/test/keep-alive.test.mjs are exactly the two source changes relative to stage8-v3-20261129-121105's registered manifest. No numerical engine, collector, existing assertion, approved protocol, dependency or OS setting changed. Old raw byte hashes and registered receipt still match. Do not rerun old saved analysis with changed sources and reinterpret its result: source mismatch is intentional; the retained old report remains inconclusive.

## Verification

The real fixture plus collector sends four sequential successful roots over one fresh connection and three reused connections. No transport errors or omitted roots are allowed in that smoke. A separate50ms-service/10ms-deadline smoke still reports one client timeout, completes admitted server work, and does not fabricate a successful response/pre-end after disconnect. Fixture shutdown closes an idle reusable socket and listener without waiting for five-second expiry.

Before repair, the reuse and idle-socket tests failed while the deadline test passed. After repair all three pass. An in-memory override restoring1000ms makes them fail again; no production mutation remains. Final full tooling207 passed,0 failed. Logs: keep-alive-before.log (initial smoke anchor error), keep-alive-regression.log (corrected anchor, old-code regression), keep-alive-repaired.log, keep-alive-fault.log and keep-alive-full-tooling.log in docs/audit/region-lab-calibration-2026-11-28/.

The first new smoke used the direct fixture begin return instead of the collector's begin-ACK envelope and was refused by INVALID_COLLECTION_SESSION_ANCHOR; this fixture was corrected before the red/green comparison. Existing tests were not weakened. Earlier135 numerical tests/build/types/lint remain evidence for unchanged numerical sources; no backend rebuild was needed for this .mjs transport-only change.

## Remaining readiness risk

This repair removes avoidable fresh connections for successful HTTP responses. Client-deadline aborts still destroy sockets by design. The pilot's heavy overload generated thousands of those aborts; they can still exhaust a Windows endpoint pool during a sustained campaign. A three-request reuse check or207 correctness tests cannot prove the full112-cell campaign is transport-valid. Do not promise a passing pilot or acceptance run based on this repair.

Before another attempt, review aggregate connection churn under the unchanged deadline semantics and the host TCP pool; decide whether an additional explicitly registered transport design is necessary. Do not silently suppress deadline errors, leave unbounded HTTP requests alive, change Windows port/TIME_WAIT settings, loosen gates, lower registered rates or add unregistered cooldown/retry behavior. Such changes require their own method review.

## Concrete review packet

Candidate: calibration/region-lab/transport-r1.proposed.json
SHA256: f8047aaa586941bead81b7d73e49302c82914b5354f5a212a56ae1e1e315229c
Candidate source manifest SHA256: c54422b384322f75625945ce15224f31caca9076f00f2badd10c3940af7d046f

The packet freezes source revision v3-transport-r1, base approved protocol digest, exact idle-timeout change and207-test evidence. It is a review artifact, not an active runner version, an approval receipt or permission for another campaign. The approved protocol explicitly says material source changes require a new version and reapproval. Fresh registration must bind any reviewed transport/source version; the old run cannot resume and the consumed receipt is not renewed by this packet. Keep every earlier failed/inconclusive artifact.

Machine-readable evidence: docs/audit/region-lab-calibration-2026-11-28/keep-alive-repair-checks.json. All work remains local/uncommitted; no push or deployment.
