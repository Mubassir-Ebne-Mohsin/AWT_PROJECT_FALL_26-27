# INV-03 V8 approved test corrections and inactive packet — 2026-12-15

**Status: TEST_CORRECTIONS_VERIFIED_INACTIVE_V8_PENDING_EXACT_REVIEW.** Owner approved narrow test fixes, offline regressions and a fresh inactive packet reusing the frozen DLL. No rebuild, DLL loading, physical execution, service startup, preflight or receipt activation occurred. Solo; no subagents.

## Exact registration

Packet: docs/audit/s9-m6-inv03-v8-20261215/m6-containment-protocol.proposed.json

SHA-256: 4e7c52712d486f9994a6f85a6a636c426429b331fd2b67c36f5c0f31ae06619a

Inactive receipt SHA-256: 9eab5892fa94e43c1ded439dbbdac3ec40075ed19e6c3fd8d72f3da251de4487

472 source/configuration pins; six host tool pins, including the actual throttler storage/guard implementations; four unchanged frozen baseline protocols. Native DLL is the existing eight-case-qualified inv03-owned-host-tree-v5.dll, SHA-256 5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20. Native source, compiler, build provenance and qualification artifacts are reused byte-for-byte; none were executed or rebuilt here.

Receipt is INACTIVE, attemptsAuthorized=0, ownerAuthorization=null. No active receipt, consumed marker or V8 physical run exists. Proposed run identifier remains s9-m6-backend-containment-run1 under the separate V8 directory. The consumed V7/V6 runs must not be retried or overwritten; a separately reviewed/authorized V8 registration is required.

## Approved corrections

1. All six POST /v1/region-lab/validate calls send the raw scenario, matching the actual ValidateRegionDto and controller/store contract. Experiment create/patch still retain their required scenario envelope; production DTOs/routes are unchanged.
2. Adversarial cases use one shared test-only builder and assert specific production errors. All four bodies pass actual transport DTO shape validation first. Oversize is exactly 93184 bytes (90 KiB + 1024), passes the real Express JSON middleware using an in-memory stream, then hits the policy-size message. Profile tampering retains graph/profile references and reaches REGION_PROFILE_UNTRUSTED. The storm uses valid raw RPS=20000 with expanded work above admission bounds and reaches REGION_ADMISSION_LIMIT. The bad pool reaches REGION_SCENARIO_INVALID. The previous 95 KiB provenance string, broken profile references and RPS=50000 could reject at earlier guards; the new tests explicitly prevent those false positives.
3. A dedicated real ThrottlerStorageService instance is provided only to the isolated E2E module. Its public onApplicationShutdown lifecycle method resets test-local buckets/timers in beforeEach and is cleared on shutdown. No guard mock, IP tracker override, limit increase or reset inside the six-plus-seventh request sequence was introduced. The actual ThrottlerGuard and real RegionController.submit metadata allow six, block the seventh at 429, then repeat the same behavior after a case-boundary reset. Existing guard-before-auth ordering is retained.

Only three pre-existing test files changed: region-lab-s9-m6.e2e-spec.ts, region-lab-m6.fixture.ts and off03-preparation.spec.ts. Their original bytes are archived in preserved-tests/ and match V7's recorded hashes. No production backend, UI, model, containment, deadline or safety-threshold implementation changed.

## Offline verification

| Check | Result |
| --- | --- |
| Focused backend tests | 44/44 in four suites, including 17 new contract regressions |
| Backend test TypeScript check | PASS, exit 0 |
| Packet readiness | 27/27, including 21 unsafe protocol mutations rejected |
| PS5 fake-native lifecycle runner | 7/7; 56 baseline checks; six injected faults detected |
| VM containment source faults | 11/11 detected; repository source never mutated |
| Syntax | Six JS files and three PowerShell scripts PASS |
| Default PowerShell 5.1 launcher | Review-only PASS; no Docker/host query/native load |
| Authority check | Missing active receipt rejected; no attempt consumed |

New contract tests execute the actual Zod pipe, DTO, controller, store policy and exception filter with only the owner lookup mocked. They execute the exact E2E negative assertions against those responses and prove generic 422 errors fail those assertions. They detect reintroduced body wrappers and missing case-boundary reset. Throttling uses the actual guard/storage with fake request/response contexts. No HTTP server, database, Redis connection, real Worker or simulation workload ran.

Initial regression output is retained: the event-storm DTO failure was caught and corrected before physical execution; the parser test's direct Express import was changed to Nest's actual pnpm-resolved dependency without installing dependencies. The passing final evidence is focused-final.log, typecheck-complete.log, packet-lifecycle-tests.log, faults.json, preservation-checks.json, corrections-summary.json and lifecycle-output/.

## Preservation and limits

469/472 V7 source pins remain unchanged; exactly the three owner-approved test files differ, with originals archived. V6's seven and V7's 46 inventoried evidence files (53 total) all rehashed successfully, with no mismatches. The earlier handoff's 45-file wording was inaccurate; the preserved V7 inventory actually contains 46 entries. All four frozen baseline protocols, native artifacts and safety-rule bytes remain unchanged.

RAM >=2048 MiB, >=4 CPUs, AC Online, Linux 256 MiB / 32 tasks / zero swap, 45000 ms per-job wall time, 900-second invocation limit, 120-second cleanup and no automatic retry remain unchanged. Test fixture correction from invalid 50000 to admitted 20000 raw RPS does not change these limits or the numerical acceptance campaigns.

This is development verification of test contracts and registration integrity, not proof that unexecuted V2 workflows, Phase B security/recovery or Phase C Linux checks pass. M4-G2 and M6 remain OPEN; Stage 8 COMPLETE; Stage 9 INCOMPLETE. Next: review the exact inactive V8 packet and corrections before separate owner execution authorization. All changes remain uncommitted; no commit or push.
