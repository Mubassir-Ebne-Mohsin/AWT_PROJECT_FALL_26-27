# Region Lab: scoped live-cell lifecycle integration — 2026-12-05

M4 remains ACTIVE; Stage 8 remains INCOMPLETE. Latest measured accuracy remains
29 passed, 9 failed and 4 inconclusive of 42. This checkpoint is source engineering
with injected fakes, not physical qualification. No subagents were used; solo
self-review is not independent implementation acceptance.

## Implemented source path

The additive live-cell V2 composes collector V3, deferred lifecycle V2, command
capture V2, observed cluster/coordinator/campaign V2, a standalone bounded-close
helper and owned parent bootstrap V2. Existing frozen entrypoints and tests remain
unchanged; this does not switch the production application or activate a package.

- Parent, both worker threads, PostgreSQL, broker, power helpers, ordinary command
  images and emergency control callbacks route into the private collector. The
  positive component fixture uses genuine test authority/grants, the existing
  private transport with an explicit fake host, actual MessageChannels, a fake
  Worker class and the real versioned launch/typed-ownership/port code.
- Native intents must be registered before command creation. Baselines, process
  births, thread IDs, nonces and scope identities are checked before registration.
  Helpers retain pre-resume bindings and exit proofs. Native-command exit proofs
  must match the observed creation token, not merely a reused PID. All native
  completeness remains pending until the stopped trace replay.
- A locked cleanup phase permits only bounded observation of cleanup controls and
  existing checkpoint/end callbacks after the normal execution permit is fenced.
  It cannot reopen worker execution, create a replacement deadline or revive late
  identity results. Normal callbacks are refused after execution fencing.
- The versioned PostgreSQL controller awaits preparation observation before issuing
  commands, records actual child PID and settlement time, and retains raw execution
  settlement even when observation fails. Cleanup observation waits at most 50 ms
  per intent/start, bounded further by the existing cutoff; failed/hung observation
  cannot prevent the pinned owned stop command from being attempted. These waits
  still need physical overhead validation; no numerical threshold changed.
- Coordinator V2 passes its actual exposure boundaries and typed cleanup proof to
  runtime closure. It attempts observation closure even if scope verification fails.
  Evidence finalizes before the original cleanup cutoff and before cooldown; the
  later campaign stage only copies cached bytes. Artifact windows/cutoffs must match
  that finalized capture. Failed mapping/cleanup still retains its runtime sidecar.
- Every acquired parent port and loader hook is reachable before awaiting the entry
  import. A stalled import can have its ports closed and hooks deregistered during
  failure cleanup. The import itself is not cancellable: unresolved/late work remains
  sticky invalid evidence and can never be relabeled a successful startup.
- Observation closure is attempted even if its clock read, join or timer fails.
  The original cutoff is forwarded unchanged; an incomplete join cannot certify
  closure. Raw startup bindings, pending/late sources and failures stay inspectable.

## Verification

18 new tests; 98 related tests pass together in the final source state. Tests cover
normal callbacks through early parent and both worker ports, a real private fake
sampler/power-helper path, typed scope cleanup, ordinary/emergency command images,
preparation/partial-launch failures, foreign PID/birth, late broker identity, fenced
callbacks, stalled parent import, hung observation join, clock error, bounded owned
stop, exposure handoff, pre-cooldown finalization and failed-runtime sidecar saving.

20 syntax-valid source fault variants detected; zero timeout in the final fault run.
The initial run had 15 detections, one timed-out assertion that skipped task-owned
port cleanup, and one masked join mutation. Initial logs/results are preserved. New
tests now always clean their own resources on assertion failure, and an isolated
join test distinguishes that guard from the composed emergency-proof guard. The
initial composition failure was a virtual-clock fixture advancing its watchdog
before serial port messages drained; only this new fixture was corrected, without
changing the 1 ms synthetic test deadline or production budgets. No old test changed.

Solo cleanup review also found and corrected the clock-error/parent-import ownership
gaps described above, with focused regressions and dedicated source faults.

17 syntax checks pass. All 29 previous source/contract pins remain byte-identical.
The original 64-source R3 packet verifies read-only: measurementAuthorized:false,
nativeExecuted:false. Offline eager-prefix discovery records 4 roots, 59 files and
zero unresolved eager imports; this is not a complete executable/runtime inventory.
The 17 new source/test/tool files and their exact hashes are in source-manifest.json.
Work is uncommitted. Audit: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-lifecycle-v2-20261205.

## Qualification boundary and next work

The source callback assembly is implemented and tested. It still requires a narrow
source/configuration readiness review, then refreshed complete inventories/exposure
and an exact inactive qualification package. Native providers are explicit frozen-
package inputs: identifyImage, resolveNativeIntent and verifyControlExit have no
invented OS fallback. Review/pin their real implementation and exact reviewed device
aliases, parent/child intent ordering, very short-lived process baseline feasibility,
new parent-bootstrap path, native-host binary and observer scope before execution.
The fake normal path does not prove any of those physical conditions.

The underlying native method requires an active known parent PID and exact image
path before a child birth. In particular, pg_ctl-to-postgres/descendant registration
and baseline races must be demonstrated or resolved under review; this checkpoint
must not be presented as a runnable, execution-ready physical package.

Separate physical scope/build/run authorization is still required, including the
system-wide ETW provider disclosure. No receipt or registration was activated here;
no native binary was compiled/executed, no real Worker, PostgreSQL/SQL, trace,
physical preflight, fitting or measured campaign ran. No user application/service
was stopped, no environment-secret values were read, and no commit/push/deployment
occurred. M4 accuracy correction and fresh acceptance remain open.
