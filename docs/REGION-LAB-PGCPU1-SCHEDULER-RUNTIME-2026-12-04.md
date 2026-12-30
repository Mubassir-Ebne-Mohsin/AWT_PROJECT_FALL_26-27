# PG-CPU1 scheduler/runtime source checkpoint and exact review — 2026-12-04

Status: SOURCE CHECKPOINT ACCEPTED; SCHEDULER/RUNTIME CLOSURE PARTIAL. The exact review package is BLOCKED_REVIEW_ONLY, non-executable and zero-attempt. M4 remains ACTIVE; Stage 8 remains INCOMPLETE. No native process, real worker, PostgreSQL/SQL, physical preflight, receipt activation, fitting or compilation occurred. No commit/push. Historical measured accuracy remains 29 passed / 9 failed / 4 inconclusive.

## Implemented

The additive arrival scheduler keeps one pending arrival timer, anchored to the original registered parent origin. It delivers at most 256 due roots per callback, yielding between batches without rebasing. It retains every offer and independently replays ordered identities, timestamps and the unchanged 5 ms p99 / 50 ms maximum lateness gates. It stops on clock, callback or timer failure, with once-only start and explicit cancellation. No high-resolution native timer, busy spin or global timer-resolution setting is introduced.

Qualification coordinator v2 composes that cursor with the existing fixed 10 s warmup, 60 s measurement, 3 s drain, separate post-cleanup 5 s cooldown and original cleanup budget. Original v1 and prior tests remain unchanged. Injected integration verifies measured cohorts and cancellation of arrivals during external stop. This is not yet the whole authorized nine-cell campaign path.

A private parent clock binding supplies one monotonic origin and exact timer-function tuple. Injected clock brands cannot pass native assertions; serialized copies cannot acquire the brand. The production constructor requires existing private cell authority. It was not invoked physically.

Runtime replay checks independently supplied exact module pins, package/manifest/observer identity, PID/thread/process-creation/nonce identity and every registered image instance. Persistent images have before-exposure/after-drain observations; each short-lived helper and emergency image has its own lifetime checkpoints. Unknown, absent, duplicate or changed modules, incomplete coverage and inconsistent emergency-control timing refuse saved consistency. The output explicitly does not verify physical origin or qualify the runtime. An actual capture bridge and complete instance inventory remain required; a fabricated fixture or coverage boolean cannot establish physical provenance.

Offline dependency discovery now roots the authorized entry/launch/cluster, scheduled coordinator, scheduler/clock, mapper, analyzer and runtime gate. It recognizes the authorized entry's backend createRequire base. The saved static graph contains 93 files, 9 native inventory entries and 10 roots, with zero unresolved dependencies. This does not observe dynamically loaded JS/native modules or prove emergency-copy DLL resolution.

## Exact package review

- Packet: calibration/region-lab/pgcpu1-qualification-review2.proposed.json
- SHA256: 946b8daf062adc9bf2f0f053b6f8b3cd9d6cac56afa8d38054f6ac3171a0d5fb
- Pins: 113; nine fixed qualification cells, all 108 stability comparisons and 54 dependence checks retained.
- Verifier: calibration/region-lab/pgcpu1-qualification-review-v2.mjs, --verify-review only.

The verifier checks exact bytes, method/gates/plans, non-executable zero-attempt flags and the fixed blocker list. Static graph nodes must be pinned, all intended roots present, and every dependency reachable without dangling or extra nodes. A verified blocked review is not an executable package. No receipt, registration, attempt ledger or activation plan was created. Prior blocked review1 remains unchanged.

Four blockers remain explicit: (1) a single authorized campaign and failure-cleanup join from cluster preparation through fixed-window collection, saved analysis and finishPgCpu1Cell; (2) actual parent/thread/native runtime capture bridges; (3) physical scheduler, DLL and emergency-control qualification; (4) a refreshed exposure audit after source changes. The previous scoped exposure snapshot is preserved and is not claimed current for this new package.

## Verification and corrections

23 focused / 331 combined M4-PGCPU1 tests pass; 13 actual-source injected defects were detected, eight syntax checks pass, 122 previously accepted source/input pins and the official 64-pin R3 packet remain unchanged. Initial fault results with two surviving mutations are retained; identity-only tampering and equal-length byte drift regressions now detect both. A 50,000-root test verifies bounded arrival timers; it is injected engineering evidence, not measured scheduler performance.

Initial arithmetic failure was fixed by replaying observed-(origin+scheduled) exactly as collection, without tolerance changes. A multi-helper test caught and corrected a role-only stage key. Independent reviewer Kuhn identified emergency-completion ordering and empty/dangling review-graph issues; regressions close both. Kuhn independently passed all 23 focused tests and accepted the exact 113-pin blocked package with zero remaining P1/P2 in this scope. Approval-review usage failure initially prevented the freeze command; no action executed then, and the same command succeeded after the user's continue instruction.

Evidence: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-scheduler-runtime-20261204. All listed work is uncommitted.

## Next

Implement and independently verify the single authorized campaign/failure join, then runtime capture bridges. Refresh the exposure audit and freeze a replacement exact package. Physical qualification requires separate exact owner authorization; fitting and held-out acceptance remain separately authorized later phases. This checkpoint does not complete scheduler/runtime closure or Stage 8.
