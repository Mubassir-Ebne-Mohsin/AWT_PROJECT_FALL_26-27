# S8-M4 PG-CPU1 source-only core — 2026-12-04

**ACCEPTED_SOURCE_ONLY. M4 ACTIVE; Stage8 INCOMPLETE.** Owner “Proceed” authorized exact proposal7b78939a3880986d4b13809f0fc1e7f9001ef22044e75ec5b2e15fa87c04032b for additive source-only implementation, tests and independent review. Authorization is recorded in docs/audit/region-lab-calibration-2026-11-28/pgcpu1-source-20261204/owner-source-only-authorization.json. The historical proposal bytes, including non-executable flags, are unchanged; this separate authorization does not permit live SQL or physical/fitting work.

## New files

- calibration/region-lab/lib/pgcpu1-spec-v1.mjs
- calibration/region-lab/lib/pgcpu1-allocator-v1.mjs
- calibration/region-lab/test/pgcpu1-source-v1.test.mjs

Query spec exports the pinned SQL/checksum, unnamed parameterized command descriptions, immutable settings and exact-proposal-byte loader. A synthetic setup guard checks two declared client IDs/effective setting values and normalized oracle responses, including server timeout2s/2000ms equivalence. It does not collect SHOW results or prove real session configuration. No pg driver, socket, client constructor or SQL executor is imported.

PgCpu1SyntheticAllocator is a pure manually driven command/state machine. It accepts only synthetic-engineering mode and a bounded ordered plan, emits fixed query descriptions, and records at most2active leases plus128waiting FIFO jobs. Idle clients rotate round-robin fromc0. Failed query/checksum stops new admission while previously admitted work can drain; no reconnect/retry or replacement query. Result verification uses strict normalized one-row/checksum shape and excludes error/extra-field payloads.

Immutable1000ms client deadlines do not release active or queued resource work. Work can complete after timeout; observations never relabel it success. Response-only delay is separate from lease release. Expired scheduled roots remain not_sent and invalidate the evidence; capacity rejection is retained. Completion records include monotonic reservation/query/release timestamps and0.25ms reservation/release bracket guards. A private root→lease map avoids quadratic response lookup.

The snapshot includes all offered roots/admissions/leases, issues and bounded drain counters. Unique ordinal offer/reservation/release transitions disambiguate equal timestamps. inspectPgCpu1Evidence independently replays FIFO admission, saturation rejection, free-client rotation, mandatory immediate dispatch and ownership release. It checks complete root/job/connection sequence/clock linkage, finite ordered intervals, immutable client terminals, checksum, same-client non-overlap and counters. Missing/unresolved data stays invalid/inconclusive; it never authorizes fitting or physical execution. LeaseUpper and lower are calculated separately; no query+lease or checkout double count.

Bounds:50,000planned roots, finite timestamp horizon≤1e9ms, waiting128/active2,64MiBserialized snapshot. Times are injected synthetic values, not verified physical clock mappings. No async tasks or OS timers are started, so snapshot/drain logic is not a physical watchdog/cleanup proof.

## Evidence and corrections

- Final focused suite28/28; existing occupancy/lineage suites plus this suite70/70;3syntaxchecks pass.
-18actual-sourcefaultmutations detected using isolated temporary copies; restored28/28passed, original source hashes unchanged. Mutations cover changed proposal/query/settings, sparse setup, LIFO, lost rotation/queue bound, bad checksum, lost or relabeled timeout, weakened brackets, wrong saved checksum/clock, cleared invalidity, physical mode, activation, leaked snapshot references and deferred dispatch.
- Independent read-only reviewer Franklin returned ACCEPTED_SOURCE_ONLY, reran28tests and verified the final dispatch-gap counterexample. No remaining blockers in the narrow review.
- Initial20/21fixture result retained: a newly authored overlap test first violated enqueue chronology, so the wrong guard correctly fired. Its fixture was corrected to genuine concurrent leases while retaining the strict overlap assertion.
- Initial review found dispatch-discipline, unsupported-rejection and expired-root-verification gaps. The expiry gap had been corrected in self-review. Ordinal replay and targeted regressions fixed the others. Narrow re-review then found mandatory dispatch was enforced only before offers; it is now enforced before every non-reservation event, including another release. Both review reports and earlier27test/17fault evidence remain preserved.
-10prior source/protocol/evidence pins unchanged. Official offline R3packetverification passes64sourcepins (measurementAuthorized:false,nativeExecuted:false). No runtime import from web/backend/legacy collector. Historical accuracy29pass/9fail/4inconclusiveof42unchanged.

Run only synthetic checks from repository root:

    node --max-old-space-size=192 --test calibration/region-lab/test/m4-occupancy-v1.test.mjs calibration/region-lab/test/m4-fitting-lineage-v1.test.mjs calibration/region-lab/test/pgcpu1-source-v1.test.mjs

Audit: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-source-20261204/ contains owner authorization, initial failure and reviews, final source-hashed review, initial/final mutation evidence/runners, preservation and checkpoint JSON. All new work is uncommitted; no commit or push occurred.

## What this does not close

This is the source-only allocator/spec/guard core, not a live fixture or production integration. No SQL/session/connection/cluster/native binary, driver operation, network request, measured profile, receipt/registration/ledger, source-frozen physical packet or qualification attempt was created/run. The new SQL's live syntax/oracle/performance and all statistical representability remain unverified.

Next source-only work: add the separately fenced physical-adapter design, real client/session lifecycle, authoritative observation/admission manifests, monotonic clock bridge/uncertainty and bounded stop/cleanup integration, plus qualification statistic/gate analysis and fault checks. Future physical integration must not pretend this synthetic mode proves clock or configuration authenticity. A source/binary/plan/byte/cleanup freeze and independent review precede separate exact physical qualification authorization. Fresh fitting/acceptance and whole-campaign stochastic/coverage/saturation rules remain open. Do not re-ask to start M4; the milestone is already active, but physical/fitting authorization is still absent. PG-CPU1 is not yet empirically supported; rejected old stationary fitting remains refused.
