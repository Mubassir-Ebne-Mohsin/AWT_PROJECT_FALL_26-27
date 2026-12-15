# Stage 9 M4 — V17 bounded precision wake-up source proposal

Date: 2026-12-12 (Asia/Dhaka). Verdict: READY_FOR_OWNER_REVIEW; SOURCE_ONLY. Physical precision and runtime qualification remain unproven. M4 remains ACTIVE and Stage 9 INCOMPLETE. No independent-review claim is made; solo implementation and self-verification followed the owner instruction.

## Problem and scope

The consumed V16 screen2 completed all 2,000 HTTP roots successfully with zero early sends and verified closure. Dispatch p99 was 15.5796 ms against the unchanged 5 ms ceiling; maximum was 16.0353 ms against 50 ms. RAM passed. The observed clustering is compatible with coarse wake-ups but does not independently establish an OS/runtime root cause. This change proposes a different yielding scheduler; it does not relabel the failed evidence.

All V16 sources, tests, receipts and consumed evidence are preserved. Added 26 V17 ESM files, including the driver, tests and fault tool, plus an inactive package and verification-only-by-default PowerShell launcher. No existing implementation/test file was edited. Shared status documents were updated separately.

## Driver and integration

- Uses a coarse timer until 20 ms before the original absolute deadline, then setImmediate polling that yields to the event loop. No blocking spin or timer-resolution/priority/power-policy change.
- Never fires before the original deadline and never rewrites actual send timestamps. Overdue callbacks remain late. Duplicate/stale callbacks cannot form additional polling chains.
- Limits: 64 active registrations; 30,000 ms future horizon; 25,000 immediate polls per wake; 10,000,000 polls per child; 50,000 callbacks per wake; 20,000,000 callbacks per child. All limits are frozen in the source inventory. Test-only overrides may lower but cannot raise ceilings.
- Exhausted polling budgets fall back to guarded timers, preserving visible lateness. Callback-budget exhaustion or a backward/non-finite clock closes registrations and throws explicitly. The live child then fails rather than inventing a success; the existing parent containment/cleanup path remains authoritative.
- Cancellation clears the current timer/immediate, invalidates stale callbacks and removes the registration. Failed registration closes all current handles. Child HTTP collection closes the driver in finally and records its counters in the raw summary; these are diagnostic counters, not separately measured CPU evidence.
- Integration occurs only after genuine child authority validation. Parent/native clock mapping, absolute HTTP deadlines, workload admission and Job lifecycle retain their prior behavior.

CPU tradeoff: near-deadline polling may occupy up to one logical CPU and perturb HTTP/observer behavior. Finite budgets bound callback work but do not guarantee low overhead or physical precision. The 20 ms lookahead can keep polling active between 10 ms request intervals. The fresh physical screen must establish feasibility; offline clock models cannot establish it. A/B use the same driver and retain their existing observer-hook difference.

## Verification

- 254/254 offline tests across 16 files: 82 V17 checks (including 14 driver/integration checks) and 172 preserved boundary checks. No real Worker, HTTP listener, PostgreSQL, native helper, preflight or campaign was executed.
- 26/26 V17 ESM syntax checks.
- 9/9 new syntax-valid precision faults and 20/20 retained binding/lifecycle/scheduling faults detected by assertion failures, each behind a passing baseline.
- All 276 prior pins preserved; current packet verifies 304 pins and 20 runtime-closure files, with 10 child dependencies.
- All 40 entries in the consumed V16 screen2 result-review inventory remain unchanged, including its 37 run artifacts and review evidence.
- PowerShell parser: zero errors. The sandbox initially refused verification-only launch with AuthorizationManager; the unchanged host retry exited zero, without -Execute. No execution policy was changed.
- Initial new-test failures (11/13 before fixture correction) are retained in initial-checks.json: fake time advancement masked a backward clock and source-regex quoting was wrong. Both task-owned assertions were corrected; registration-failure coverage was then added, giving 14/14.

## Exact inactive package

Packet: docs/audit/region-lab-stage9-m4-workload-v17-20261212/runtime-qualification.proposed.json

Packet SHA-256: 6a6c7066531dc647dda6453c804587b9437185a19ff5f3caef90c93981125637

Activation plan SHA-256: 38ae5d04ac1fdd7fbdf70f87c2178b2251f7dc1bd1462d6369092a727069c6f0

Run: s9-m4-workload-v17-20261212-screen1

Unchanged rules SHA-256: 62f74fe282d6b135d5c004c6213149f058b51a83b0c4195ad2a627337b05659f

The same 14 cells remain: six lifecycle controls, 30 power queries, HTTP 2,000, and six A/B overhead cells. Generator p99 <= 5 ms and max <= 50 ms; observer differences <= 2 ms timer-p99 and <= 1 ms response-p50; host >= 2,048 MiB / >= 4 CPUs / sampled AC, concurrency, cleanup and all-case rules remain unchanged. Maximum serial cell budget remains 408,000 ms. Acceptance and productionCalibrated remain false.

Active receipt absent; run directory absent; attempts consumed 0; measurement invocations 0. All prior attempts remain consumed. No receipt activation, native compilation, physical execution, retry, gate relaxation, app/service changes, commit or push occurred.

## Next step

Review this exact proposal and its finite-polling/CPU tradeoff. Only separate explicit owner authorization may activate its receipt for exactly one manual PowerShell 14-cell screen. Owner should close Codex/unused apps and keep AC power connected; starting headroom is advisory and the embedded 2 GiB gate still applies throughout. Failure after ledger creation consumes the attempt. No automatic retry or rebuild.

After a passing runtime/load screen, M4 still requires the controlled numerical qualification and real-backend workflow evidence. M5 performance/accessibility, M6 security/execution reliability and M7 production rehearsal/closure remain open. This source task does not close a milestone.

Audit directory: docs/audit/region-lab-stage9-m4-workload-v17-20261212/. Work is uncommitted.
