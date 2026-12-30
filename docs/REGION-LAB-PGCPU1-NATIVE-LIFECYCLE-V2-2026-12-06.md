# Region Lab native emitters and private provider lifecycle — 2026-12-06

M4 ACTIVE; Stage 8 INCOMPLETE. Source-only implementation and solo self-review, no subagents or independent acceptance. New work is uncommitted.

## Implemented source interfaces

- V3 launch kernel and private host integrate a Job-evidence emitter before creating children. The emitter queries real held Job limits and accounting, retains actual set/query timestamps and marks limit evidence pending; it never fabricates notification counters or zero violations. The host offers deadline-bound fence, child evidence and bootstrap evidence commands. Fencing prevents further create/resume; the shutdown watchdog retains its original operation deadline through cleanup.
- TDH emitter copies metadata/properties while EVENT_RECORD is valid, preserves the header timestamp and exact schema tuple, tracks strong births for scoped process-tree filtering and uses a bounded queue rather than blocking pipe writes from callbacks. A separate additive V3 ETW library routes the actual callback into it and joins its frames/faults into the final trace seal. Legacy guessed-property intent handling is refused in this version. This library is not installed in the private observer executable/RPC.
- V2 private pipe binds the genuine coverage policy to its private plan, serializes exact approved policy bytes, checks the revision and versioned evidence-source roles before native spawn, and retains all existing permit/grant/clock/private transport gates. Prior default factories are unchanged.
- V2 private provider and lifecycle connect retained TDH frames to held-root identities and independent exit timestamps. Frames arriving before create replies are replayed against the later held identity. Finalization fences synchronously, preserves one cutoff, samples native Job evidence before release, joins the fence reply and bootstrap evidence, attempts every owned release and closes the host despite earlier failures. Only the sealed final projection can expose accounting. This version is not a drop-in replacement for the V1 live accounting DTO.

Primary Win32 layouts used in source review: [EVENT_RECORD](https://learn.microsoft.com/en-us/windows/win32/api/evntcons/ns-evntcons-event_record), [EVENT_HEADER](https://learn.microsoft.com/en-us/windows/win32/api/evntcons/ns-evntcons-event_header) and [extended Job limits](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_extended_limit_information). Reviewing layouts is not native ABI qualification.

## Verification and retained failures

Initial run: 4 passed, 14 failed because the new fixture changed its broker nonce without updating journal parent frames. Second run: 9 passed, 9 failed because the new optional-fault switch compared two absent values. Both fixture errors were corrected only in new task-owned files; initial logs remain. Third run: 18 passed. Timeout, callback and raw-provenance regressions expanded the final new suite to 26 passing checks (22 JS behavior, four native source-TEXT checks).

Related suite: 225/225 offline checks, zero skips/cancellations/timeouts. Seven of seven syntax-valid JavaScript behavioral source faults detected; four of four separately classified native TEXT source variants detected. Seven new JS files pass syntax checks. All 68 baseline, 11 prior V2 and four prior capture source pins remain unchanged (83 total). The approved V2 packet remains exact. No existing test or frozen source was changed.

Evidence: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-native-lifecycle-v2-20261206/; combined-tests.log, initial/second/third/fourth/final-focused logs, faults/results.json, source-inventory.json and summary.json. Twelve additive source/test/tool files are inventoried. This report, the proposal/audit and four shared status documents are additional uncommitted changes. All unrelated dirty files preserved; no commit/push.

## Blocking chronology defect and concrete proposed correction

The earlier V2 proof requires the bootstrap Job setup timestamp to predate the broker's process birth. A self-installing broker cannot produce that chronology: it is born before it runs SetInformationJobObject. The new emitter records the real later setup time. A regression supplies birth=1/setup=2 and confirms the unchanged V2 validator refuses it. The successful synthetic fixture is metadata plumbing evidence and must not be interpreted as physical feasibility.

The owner-approved V2 packet says limitsImmutableFromBeforeCreationThroughFinalAccounting=true and states containment instrumentation changes require approval. Therefore this implementation did not relax the condition or backdate timestamps. Review-only proposal calibration/region-lab/pgcpu1-bootstrap-chronology.v3.proposed.json has SHA256 adb5a0addd803b849b98b0b0333278e81289c9013420e6f6ae96cc100d49522d. It preserves all acceptance/resource/workload gates and caps while proposing an explicit bootstrap admission window: actual held identity/assignment bounds, first accounting exactly one broker/no children, complete earlier descendant evidence and every child after confirmed assignment. It is NOT approved, executable or an execution receipt. Owner engineering approval is required before implementing that changed proof.

## Remaining boundary

The private observer executable/RPC still needs exact catalog configuration and bounded V2 frame/status delivery. Genuine scope provenance, catalog/metadata/DLL completeness, all effective Job limits, emergency/safety lifetimes and the end-to-end production driver are not physically qualified. The V3 trace is an additive library, not a switched default or runnable package. No native compiler, binary, process/ETW trace, fixtureWorker, PostgreSQL, SQL, preflight, fitting, activation or measurement ran; zero physical attempts consumed.

Next review/approve the exact chronology correction, then implement its assignment proof and finish private observer RPC installation against these interfaces. Refresh inventories/exposure and review the exact inactive package before separate compilation/physical authorization. Full measured accuracy remains 29 pass / 9 fail / 4 inconclusive of 42. Source-only checks do not close Stage 8.
