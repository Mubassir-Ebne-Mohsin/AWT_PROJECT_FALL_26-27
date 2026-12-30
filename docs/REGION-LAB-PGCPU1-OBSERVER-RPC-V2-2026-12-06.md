# Private observer RPC wiring — task 2, 2026-12-06

Task2 COMPLETE_SOURCE_ONLY; M4 ACTIVE; Stage8 INCOMPLETE. Solo source implementation and self-review, no subagents or independent acceptance. Last published baseline is457a45b; this task is uncommitted.

## Implemented flow

The observer configures a pinned finite catalog before the broker exists. Its native callback retains catalog-bound, sequenced raw TDH metadata/property bytes. No future broker identity or policy hash is invented. A single exact native broker path is armed before launch; later binding joins the actual held broker PID/birth and private policy. Original unbound bytes remain retained; policy-bound child frames are a separate, explicitly derived stream. The complete broker start/exit remains in raw observer evidence.

The new C# observer host source owns a one-process Job, verifies its actual held parent, checks binary/catalog pins, and exposes only configure/arm/bind/drain/seal/shutdown plus clock probes. The V4 trace library and V3 emitter connect callbacks to bounded drain snapshots. Callback code does not perform pipe writes. RPC fragments are small canonical frames; strict sequence, part ordering, canonical base64, raw-frame bounds and final source digest are validated. Source loss, fault/pending flags, nonzero exits, early EOF or deadlines refuse qualification. Failure cleanup retains the earlier active deadline; it cannot extend it into acceptance.

The private JavaScript native factory requires genuine execution/observation authority, source/catalog pins and the genuine parent clock before spawning anything. Test injection is branded separately and cannot satisfy native authority. Additive acquisition pipe/provider/lifecycleV4 consume this typed observer rather than starting a legacy observer in parallel. The broker still has its separate containment and the observer cannot launch workloads inside its one-process Job. Default factories have not switched.

The bridge pumps independently observed TDH exits during held-root waits, cancels owned wait timers, closes the control broker before sealing the observer, joins source status/EOF and flushes remaining child frames. Policy-bind failure still attempts both cleanups at the original cutoff. Admission-prefix data is projected only after complete source closure: full raw provenance/hash is retained, and the prefix through-time is an event-time projection cut at the real first accounting completion, not a fabricated earlier controller stop. Children exactly at that boundary are joined to graph identities; earlier/missing/foreign children refuse the proof. Raw broker birth/exit must match the proposed limits evidence. The final result carries raw/derived/source-proof hashes and remains complete=false, physicalQualified=false.

## Verification

-37 new offline checks:33 JavaScript behavior and4 native source-TEXT guards.
-311/311 related checks pass, zero skips/cancellations/timeouts in final run.
-14/14 syntax-valid actual JavaScript source faults detected;4/4 native TEXT variants separately detected. Missing imports, invalid syntax and timeouts do not count as detections.
-11 new JavaScript files pass syntax checks.
-108 protected prior source pins plus fixed chronology/preparation/base-method/protocol bytes remain unchanged. No existing tests edited.
- Initial25/26 caught a leftover native catalog variable name. Second27/28 had one cancelled timeout exposing an exit-wait race under the virtual clock. Both source defects were corrected; logs and added regressions are retained. Later fixtures test invalid pre-bind properties, fragments, scope, digest, status, owner identity, source loss, native-text deadline ownership and control/bind failures.
- Evidence:docs/audit/region-lab-calibration-2026-11-28/pgcpu1-observer-rpc-v2-20261206/. Includes initial/second/third/focused/combined logs, both mutation runs, source-inventory.json and summary.json. Some local .log files remain covered by the repository's existing log ignore rule.

## Added source paths

Under calibration/region-lab/:

- lib/pgcpu1-observer-catalog-v1.mjs
- lib/pgcpu1-private-observer-rpc-v2.mjs
- lib/pgcpu1-observer-provider-bridge-v1.mjs
- lib/pgcpu1-acquisition-private-pipe-v4.mjs
- lib/pgcpu1-acquisition-host-provider-v4.mjs
- lib/pgcpu1-coverage-provider-lifecycle-v4.mjs
- native/pgcpu1-private-etw-host-v2.cs
- native/pgcpu1-tdh-evidence-emitter-v3.cs
- native/pgcpu1-win32-etw-v4.cs
- test/pgcpu1-observer-rpc-v2/{base-fixture,fixture,observer-fixture,rpc.test}.mjs
- tools/pgcpu1-observer-rpc-v2-faults.mjs

Fourteen source/test/tool files are inventoried. This report, the audit directory and four shared status documents are also uncommitted. No commit/push in this task; prior published code unchanged.

## Next task and limits

Task3: review the complete source/build manifest, dependency/runtime inventories, exposure and catalog/path readiness, and prepare the exact inactive qualification package. New native binaries do not yet exist; compilation/binary freeze and physical execution require their own reviewed authorization before an executable package can be accepted.

No C#/Win32/PE, actual fixtureWorker, PostgreSQL/SQL, ETW session, physical preflight, activation, fitting or measurement ran. Only Node-based offline tests/fault mirrors executed. Zero physical attempts consumed. Real Windows catalog coverage, native ABI, DLL/image provenance, containment/cleanup/timing behavior and final model accuracy remain unqualified. Source-only completion does not permit live activation or close Stage8. Full measured accuracy is still29pass/9fail/4inconclusive.
