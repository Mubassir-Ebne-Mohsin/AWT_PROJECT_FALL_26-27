# PG-CPU1 provider/configuration readiness review — 2026-12-05

**Decision: NOT READY FOR A QUALIFICATION PACKAGE.** M4 stays active and Stage 8
stays incomplete. This is a solo source/configuration self-review, not independent
implementation acceptance. No implementation fixes, package preparation/activation,
native compilation/execution, preflight, trace, PostgreSQL/SQL or measurements occurred.

The previous 98 passing tests and 20 source-fault detections establish fake/source
behavior. They do not establish the real provider or process-acquisition assumptions.
Latest measured accuracy remains 29 passed, 9 failed and 4 inconclusive of 42.

## Blocking findings

### R1 — Real provider/factory wiring is missing

The deferred live-cell factory requires identifyImage, resolveNativeIntent and
verifyControlExit. Within 231 reviewed calibration root/lib MJS files, there are no
named real implementations or non-test direct factory call sites. The integration
fixture constructs artificial births, paths and exit proofs. This scoped search is
not a claim about arbitrary external code outside the reviewed package.

Locations: calibration/region-lab/lib/pgcpu1-live-cell-binding-v2.mjs:15;
calibration/region-lab/lib/pgcpu1-deferred-lifecycle-v2.mjs:12;
calibration/region-lab/test/pgcpu1-deferred-cell-integration-fixture-v2.mjs:21.

### R2 — Future-parent PostgreSQL intent ordering is unsupported

The factory awaits the postgres intent before calling cluster.prepare. The native
tracker accepts intents only for a currently active parent PID and matches the
child's exact parent plus image path. For a pg_ctl-to-postgres creation chain,
the pg_ctl PID is not available at that earlier intent. Substituting the owner
Node PID cannot satisfy this rule. A resolver that waits for a pg_ctl PID before
allowing preparation to start would instead prevent that launch from occurring.

Source-derived counterexamples reproduce unknown-parent rejection and the owner-PID
mismatch; they do not execute C# or claim an observed Windows process topology.
Resolve this with an explicit owned creation/readiness handshake, not wildcard
matching, assumed descendant adoption or unreviewed polling/retries.

Locations: calibration/region-lab/lib/pgcpu1-live-cell-binding-v2.mjs (cluster.prepare);
calibration/region-lab/native/pgcpu1-win32-etw-v2.cs:42,104;
calibration/region-lab/lib/pgcpu1-observed-cluster-v2.mjs (pg_ctl start command).

### R3 — Baseline readiness and short lifetimes are not established

The native baseline requires an active identity and a live process during module
enumeration. The real command controller calls execute before delivering its started
observation. Event-delivery delay or a command exiting before its asynchronous
baseline can therefore refuse acquisition. The pre-resume helper path also needs
actual module-readiness evidence; its fake passing path supplies no such OS proof.
This is a readiness/ordering blocker, not a measured failure rate claim.

Locations: calibration/region-lab/native/pgcpu1-win32-etw-v2.cs:67;
calibration/region-lab/lib/pgcpu1-observed-cluster-v2.mjs:25;
calibration/region-lab/lib/pgcpu1-live-collector-v3.mjs:60.

### R4 — The default cleanup path misses a mandatory role

A reproducible probe of the actual versioned JS cluster controller with injected
filesystem/execute/clock prepares and stops normally: four commands, zero emergency
events, emergencyControlUsed:false. The unchanged verifier requires an emergency-
control image and matching proof. Prearming command capture does not create one.
The passing component fixture instead labels its cleanup command emergency:true.
That fixture is useful engineering evidence, but is not equivalent to the default
pinned controller's normal path.

Define a reviewed, owned emergency-control exercise and proof placement. Do not
force fallback by modifying frozen binaries, delete the role check, or relabel
normal control as emergency without a legitimate corresponding execution.

Locations: calibration/region-lab/lib/pgcpu1-observed-cluster-v2.mjs:24;
calibration/region-lab/lib/pgcpu1-runtime-closure-v1.mjs:8;
calibration/region-lab/lib/pgcpu1-deferred-command-capture-v2.mjs:18;
calibration/region-lab/test/pgcpu1-deferred-cell-integration-fixture-v2.mjs:17.

### R5 — The real configuration/native bundle is not frozen

The historical 113-input review packet remains BLOCKED_REVIEW_ONLY and non-executable;
it lacks observation-config, observation-host-binary, observation-host-source and
observation-library-source. A scoped JSON configuration search found no standalone
matching observation-format configuration. The new actual parent bootstrap must be
pinned at pgcpu1-owned-parent-bootstrap-v2.mjs, with the corresponding eager prefix,
entry modules, resolution tables, exact real device aliases and native runtime pins.
The 59-file eager-prefix discovery is not a complete physical execution inventory.
The native-host build/freeze policy and system-wide provider disclosure/permission
also remain applicable; none is authorized by this review.

## Evidence and preservation

- All 46 prior source/contract pins checked unchanged.
- Five focused existing identity/startup/command denial and cleanup tests pass.
- Actual JS default-controller probe uses explicit fakes; no real process or database.
- Actual saved-runtime verifier refuses the missing emergency role.
- Source-derived native matcher examples are clearly separated from executed JS probes.
- No old tests, production source, frozen packet, binary, receipt or saved run changed.
- No implementation fixes, new fault campaign or full 98-test rerun was performed;
  the previous implementation evidence is preserved rather than reclassified.

Reproduction and exact source anchors/hashes:
docs/audit/region-lab-calibration-2026-11-28/pgcpu1-readiness-review-20261205/readiness-checks.mjs,
readiness-evidence.json, findings.json, identity-startup-guards.log, command-guards.log.
Review documents/audit are uncommitted. No subagents, user-app termination, commit,
push, deployment or environment-secret reads occurred.

## Next bounded correction sequence

Stay within S8-M4. First design/review the owned-process acquisition handshake and
mandatory emergency exercise that resolve R2/R3/R4. Then implement the real provider
and factory bindings (R1) against those contracts, with refusal/race regressions.
Only after those source/readiness gates pass, refresh the complete inventory/exposure
and freeze/review the exact inactive configuration/package (R5). Obtain the applicable
separate physical authorization before any build policy/execution. Fresh accuracy
acceptance still follows; these findings do not create additional Stage 8 milestones.
