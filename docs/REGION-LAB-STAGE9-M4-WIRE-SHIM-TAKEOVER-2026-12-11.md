# Stage 9 M4: managed wire shim takeover

2026-12-11. **Executable shim source is now implemented; no compiler or generated program was run.** M4 ACTIVE; M5 PARTIAL; M6-M7 PENDING; Stage 9 INCOMPLETE. This is solo author source/offline verification, not native qualification or independent review.

## Takeover and implementation

Antigravity left eight unrecorded V8 draft files. Their exact bytes/hashes are preserved under [submitted](audit/region-lab-stage9-m4-wire-takeover-20261211/submitted/) and submitted-inventory.json. Its 22 fake-I/O tests passed; those tests remain unchanged. No executable WindowsWireShimV8.cs was present.

Added native/WindowsWireShimV8.cs: a C#5/x64 executable entry candidate with bounded strict UTF-8/NDJSON, independent duplicate-key/depth/number validation, profile argument/environment digest verification, native Job dispatch, held capability/root binding, separate workload/stderr/control channels, command admission, parent-loss/emergency handling, raw Win32 error fields, original deadlines and no affirmative fatal-cleanup proof. Its native kernel fork now receives the same Stopwatch as the wire timestamps, avoiding per-Job epoch reset. Serializer instances are private to each call; explicit native operations remain inside the candidate, never imported/executed by Node tests.

Corrected draft source boundaries:

- Inverse drift bounds divide by 1 minus the drift fraction; expansion uses the full probe RTT endpoint span. Added positive/negative drift and timestamp-at-send counterexamples.
- Private profiles have a genuine WeakSet brand, nested immutable launch paths and rejection of Windows alternate data streams.
- Successful session closure actually unsubscribes process listeners. Stale reply mappings are rejected.
- Native intervals, actual parent receipt times and structured native failures are retained separately. A clamped estimate is no longer presented as a native observation.

The original draft tests were preserved. The only initial new-test failure was an incorrect expectation of 13 normal controls; the actual complete lifecycle has exactly 12. That initial failure and its correction are retained in integration-initial.log and later logs.

## Verification

| Check | Result |
| --- | --- |
| Submitted V8 tests | 22/22, byte-identical test file |
| New takeover checks | 11/11; two are explicitly C# TEXT-only |
| Focused V5/V6/V7/V8 integration | 123/123 across six files |
| ESM syntax | 93/93 |
| JavaScript behavior faults | 9/9 syntax-valid faults detected through assertion failures |
| Native source marker faults | 2/2 TEXT-only; no C# compilation/runtime claim |
| Previous source preservation | 86/86 pins unchanged |
| Frozen Stage 8/runtime packet | Read-only verification passed; prior 315 runtime pins unchanged |

This was a focused run. No fresh full 379-test run is claimed. The earlier numerical engine/model files were not changed, so this task did not recollect calibration or rerun the numerical campaign. Physical provenance/acceptance and productionCalibrated remain false.

Evidence: [verification](audit/region-lab-stage9-m4-wire-takeover-20261211/verification.json), [focused suite](audit/region-lab-stage9-m4-wire-takeover-20261211/focused-suite.log), [fault results](audit/region-lab-stage9-m4-wire-takeover-20261211/fault-results.json), [source inventory](audit/region-lab-stage9-m4-wire-takeover-20261211/source-inventory.json).

## Exact build-only proposal

The [build-only packet](audit/region-lab-stage9-m4-wire-takeover-20261211/build-only.proposed.json) is concrete and ready for owner review. SHA-256:

b5edab19c9f388ca7ddbf5a3fc088d79ea12839f71d27b8a6f9fa8a7863852b0

It pins the local compiler/support files, seven framework references, both C# inputs, complete arguments and an absent dedicated output under this audit folder. It proposes one compilation attempt, with no automatic retry. It authorizes zero attempts now. Its only proposed follow-up is reading/hashing the output PE and compiler logs; assembly loading and target execution are forbidden.

The prior handover explicitly restricted work to source/offline checks: “NO native compilation, assembly loading or native execution.” No previous Stage 8 receipt authorizes this new build. Owner authorization must precede invoking csc.exe.

Suggested exact authorization:

> I authorize exactly one build-only attempt for packet b5edab19c9f388ca7ddbf5a3fc088d79ea12839f71d27b8a6f9fa8a7863852b0. Compile the two pinned sources and inspect/hash the output bytes only. Do not execute/load the generated shim, activate receipts, run preflight or collect measurements. No automatic retry or source/input changes.

## Remaining prerequisites

Compilation is not qualification. C# compiler errors, ABI/layout correctness and actual native behavior remain unverified. The JavaScript reference shim is an injected conformance model, not proof of C# parity. The private physical spawner/owner receipt integration and held-process identity path still need completion; physical factories remain disabled. Clock-policy values are diagnostic proposals, not approved accuracy thresholds. Committed-memory limits do not prove RSS enforcement. Hardware/runtime/clock qualification, sufficient-sample accuracy evidence and real-backend save/reopen/run-cancel/compare/export journeys remain M4 work; M5-M7 do not advance.

The inactive [source checkpoint](audit/region-lab-stage9-m4-wire-takeover-20261211/inactive-source-review-packet.json), SHA-256 64d6a08bbd13a46491c602455b2ce3af9e7193b898c0d1cbccbc6d35f3a0f490, pins 96 source files and authorizes no execution.

All V8 source corrections, the new executable candidate/test, audit and shared documentation are uncommitted. No subagents, native build/loading/execution, physical preflight, live HTTP/PostgreSQL, workload Workers, fitting, receipt activation, commit/push or owner-service changes occurred. Claim released.
