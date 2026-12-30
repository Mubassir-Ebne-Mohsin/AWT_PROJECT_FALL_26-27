# PostgreSQL timing correction: engineering checkpoint

2026-11-29. Separate synthetic-only candidate; no physical execution, new campaign, SQL, fitting or acceptance claim.

## Corrected behavior

- pg-stability-correction-pool.mjs records the acquire-handler monotonic observation once and uses that exact value in both the event and query record. Release bounds and synchronous handoff semantics remain unchanged.
- pg-stability-correction-collector.mjs treats timer callbacks as wake-up hints. It rechecks each fixed arrival deadline before dispatch and rearms when early, using a minimum 1 ms rounded-up timer rather than spinning. Actual sends remain unmodified observations. Arrival plans and scheduled timestamps never change.
- New regression testing exposed early timeout callbacks too. The candidate now rechecks the original client deadline before declaring timeout. Late query completions cannot overwrite an existing timeout.
- Candidate collector refuses physical mode before endpoint startup. It contains no physical worker constructor and is not connected to the registered worker, CLI or campaign.

## Verification

32 tests pass: all25 original diagnostic tests unchanged plus7 new boundary regressions. New tests cover advancing pool clocks, fractional early timer wakeups, exact deadlines, early timeout handling with late SQL completion, coarse wakeups, physical-mode refusal and unchanged strict validators.

Three targeted fault tests fail with AssertionError as expected: original double-sampling pool, original early-dispatch collector, and a disposable in-memory candidate with timeout recheck disabled. Original files were never mutated. Three new files pass syntax and scoped lint. All10 registered diagnostic source hashes and22 saved run artifact hashes still match. Candidate hashes are in pg-stability-correction-checks.json.

Initial failures retained: timeout regression first passed6/7, exposing the third timer defect; fixed candidate without relaxing the assertion. First scoped lint found an unused Worker import after removing physical endpoint support; import removed. A prior diagnosis command's rg Windows wildcard failed; the later search used rg -g successfully. No existing tests were edited.

## Timing investigation and unresolved limitation

Saved physical p99 lateness was14.7867ms versus5ms, with maximum15.4530ms below50ms. Synthetic16ms coarse wakeups reproduce a p99 failure even with correct deadline checks. This demonstrates that eliminating early wakeups cannot guarantee timely later dispatch. It does not establish Windows timer resolution or prove the actual cause of that physical run; event-loop and host scheduling remain possible contributors.

The existing raw record observes scheduled and sent times, not timer-requested versus callback-entry versus send-work breakdown. Consequently it cannot isolate timer delay from callback processing, memory pressure or host scheduling. No OS setting, busy-spin scheduling, priority change, new measurement, deadline extension, gate relaxation or saved-data repair was performed. The same unchanged validator rejects coarse lateness and corrupted acquisition lineage.

## Next sequential step

Prepare a narrowly bounded timing-feasibility proposal and separate versioned registration plan for the corrected candidate, with any extra timing observations explicitly declared. Preserve the exact18-cell workload,5ms p99/50ms maximum, resource gates and consumed attempt. Review whether the revised timer/observation method changes require an exact protocol revision before physical integration. Obtain separate explicit authorization before any physical timing probe or measured diagnostic; no automatic retry. The engineering candidate is not a replacement acceptance campaign.

Stage8 remains incomplete. Physical timing feasibility,18 valid diagnostic cells, model corrections and fresh accuracy acceptance are pending. All files local/uncommitted; no commit/push or user-service changes.
