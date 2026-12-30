# PG-CPU1 acquisition source contracts — 2026-12-05

The owner’s “Proceed” approved engineering of proposal
`127c496bef86709cd47ebe6484340bad46f412dd0558a355bf4c784b6df3f589`.
The separate audit authorization is not an execution receipt. This is the first,
partial implementation increment, completed solo without subagents.

## Implemented

- Private WeakMap-branded, deeply frozen plan; strict canonical bounded UTF-8 JSON,
  exact method pin, fixed root-profile names, scoped context, strong identity DTOs,
  QPC integer precision, pinned emergency-copy metadata and owned-path boundaries.
  The cluster declaration intentionally has no future PostgreSQL PID or birth.
- Offline root journal: arm, suspended/creation-time-containment assertion, held
  identity binding, pending ownership acknowledgement, exactly one resume and held
  exit. Scope, sequence, image/file, parent, lease and identity reuse guards apply.
- Cleanup cutoff locks once within five seconds, fences new roots and ordinary
  resume, rejects late observations, and cannot be extended. Refusals are sticky;
  the first rejected frame is retained when within the byte budget.
- Bounded metadata storage: 1,024 roots, 8,192 accepted frames, 8 MiB accepted plus
  retained rejected bytes, and 16 KiB per frame. All returned readiness remains
  `complete:false`, `nativePending:true`; physical qualification is always false.

These APIs consume assertions in DTOs. They do not authenticate OS observations,
launch processes, enforce kernel jobs, verify file contents on disk, acquire traces,
prove DLL completeness, establish execution authority or authorize measurements.
There is no default/frozen runtime integration switch.

## Verification

25 new offline tests pass from the repository. The initial 18-case staging run
also passed; seven refusal regressions were added during source self-review.
Twelve distinct, syntax-valid source faults are detected by assertion failures in
healthy dependency mirrors, with no timeouts or missing-import false positives.
Five new JavaScript source/test/tool syntax checks pass. The approved proposal,
46 baseline pins and three reference pins remain byte/hash-identical.
No existing test was edited. No independent review is claimed.

Evidence: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-acquisition-contracts-20261205/`.
The fault runner uses temporary source mirrors and launches only offline Node tests.

## Remaining implementation

The root journal is deliberately not the complete acquisition backend. It does not
support the post-lock emergency/safety protocol yet, terminal trace sealing,
PostgreSQL descendant reconciliation, DLL replay or Job accounting. Its closed-on-
failure metadata behavior cannot replace physical failure cleanup.

Next: implement descendant graph reconciliation and truthful capability-fence
emergency proof contracts, preserving pending native state; then the versioned
native broker, real provider wiring, original-cutoff cleanup and complete trace
verification. Refresh configuration/inventory/exposure and review the exact inactive
qualification package before requesting separate build/physical authorization.

M4 remains ACTIVE; Stage 8 remains INCOMPLETE. Measured accuracy is unchanged:
29 passed, 9 failed, 4 inconclusive of 42. No native compilation/execution, real
Worker/process, PostgreSQL/SQL, trace, preflight, receipt activation, fitting or
physical measurement occurred. Zero physical attempts consumed. The five new
source/test/tool files, report, audit and shared status edits remain uncommitted.
