# PG-CPU1 preparation/TDH/Job evidence review — 2026-12-05

Status: NATIVE PREPARATION INCOMPATIBLE; REVIEW-ONLY ENGINEERING REVISION PROPOSED.
M4 ACTIVE; Stage 8 INCOMPLETE. Solo source/documentation review, not independent
acceptance. No source correction, compiler, native host, SQL, trace or measurement
was run during this follow-up. The preceding source checkpoint remains 117 passing
offline checks; these findings do not turn those checks into native readiness.

## Confirmed findings

1. The new acquisition kernel gives initdb an ActiveProcessLimit of 1. That was an
   implementation mistake. PostgreSQL 17 initialization runs backend subprocesses,
   so a parent plus one necessary backend already exceeds that Job bound. The
   current graph also permits its principal PostgreSQL birth only below pgctl-start;
   it does not admit initialization helpers. An offline counterexample using the
   actual private plan/journal/descendant resolver rejects a pinned initdb-to-backend
   edge with PGCPU1_ACQUISITION_GRAPH_EDGE. No native initdb was launched.
   [PostgreSQL 17 initdb source](https://github.com/postgres/postgres/blob/REL_17_STABLE/src/bin/initdb/initdb.c).

2. That source uses system/popen in preparation paths. On Windows, the documented
   CRT route uses a command processor. The exact installed PostgreSQL build's helper
   tree is not established by this review. It must be pinned and verified; arbitrary
   cmd.exe commands or undeclared helpers must not become allowed automatically.
   [Windows CRT system](https://learn.microsoft.com/en-us/cpp/c-runtime-library/reference/system-wsystem),
   [Windows CRT popen](https://learn.microsoft.com/en-us/cpp/c-runtime-library/reference/popen-wpopen).

3. Silence on a Job completion port cannot prove zero active-process limit faults.
   Microsoft guarantees notification delivery for the notification-limit class,
   not generic Job messages. The extended violation query describes notification
   resource limits; it is not a blanket history of every active-process refusal.
   [Job notifications](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects),
   [Violation information](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_limit_violation_information_2).
   A conservative alternative can prove that an immutable active-process cap was
   never reached when all successful lifetime births are accounted for and their
   total is strictly below the cap. Equality proves nothing about failed attempts.
   Every effective ancestor Job and other installed threshold still needs coverage.

4. The current process-envelope decoder does not retrieve or validate TDH event
   metadata. The existing V2 native record shape has no full parent birth/identity
   envelope and cannot be relabelled as the new producer. Qualified provider/event/
   version/property metadata, typed values, strong parent/birth correlation, device
   paths and command coverage remain required. No property names or widths were
   guessed, and no post-exit PID lookup is proposed.
   [TDH event metadata](https://learn.microsoft.com/en-us/windows/win32/api/tdh/nf-tdh-tdhgeteventinformation).

## Concrete proposed correction

Packet: calibration/region-lab/pgcpu1-preparation-coverage.v2.proposed.json
SHA256: 5af3b8e3e4ac57a785b7bdd75b6af534ba5b94bb65facf5b48b3360a15a19947
Pins: 68 source/input files; approved base method remains byte-identical.

- Add narrow initialization helper edges as auxiliary native-control evidence,
  separate from the one principal application postmaster. Allow a pinned Windows
  command processor or initdb re-exec only when required by the exact build and
  governed by an observable, predeclared finite command grammar. No generic shell API.
- Use a 1,024 active-process safety cap per owned child Job, keeping the global
  1,024-image cap and 1,025 bootstrap host bound. Root-profile maxInstances remain
  unchanged. This containment-method change requires approval even though the
  registered RAM/CPU, SQL, traffic, cadence and accuracy gates remain unchanged.
- Require immutable effective limits and exact final accounting/lifetime joins;
  strict lifetime TotalProcesses < cap can prove that cap was unreached. Reaching
  the cap, unknown outer limits, resets, missing evidence or any observed violation
  cannot produce a passing zero. Notification silence alone remains insufficient.
- Introduce a finite pinned TDH schema catalog and strict typed decoder/lineage/path
  mapping; absent or unknown evidence remains invalid/inconclusive.

The approved v1 launchGraph has unknownEdgeAction INVALID and a fixed PostgreSQL
parent slot. Admitting these preparation children changes that contract; generic
Continue is not recorded as approval of the newly created exact revision. The JSON
is non-executable, authorizes zero attempts and grants neither implementation,
compilation nor execution until the owner explicitly approves engineering changes.
It is not an executable package, exposure audit, receipt or calibration result.

## Evidence and next step

Audit: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-coverage-review-20261205/
The counterexample script uses the current JS resolver without modifying it. Other
checks are resource arithmetic, not Windows experiments. Old failed evidence and
all registered tolerances remain intact. New proposal/review/audit and shared docs
are uncommitted. No frozen or implementation/test files changed in this follow-up.

Next: exact owner engineering decision on this packet, then additive versioned
preparation-graph/cap-proof/schema implementation and refusal regressions. Separate
build/freeze and physical authorization remain necessary later. The native path is
not ready to execute now. Measured accuracy remains 29 passed / 9 failed / 4
inconclusive of 42; zero physical attempts consumed.
