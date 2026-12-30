# Versioned live collector integration — 2026-12-05

M4 remains active and Stage 8 remains incomplete. This is source-level engineering,
not physical qualification. Measured accuracy remains 29 passed, 9 failed and
4 inconclusive of 42. Work was solo: no subagents or independent review claim.

## Implemented

- Added PgCpu1LiveCollectorV2, bound to the genuine cell permit, private observation
  grant, private transport and parent clock. Old/frozen collectors are unchanged.
- Explicit open starts the existing private transport and registers its own native
  observer baseline. bootParent connects the early loader and private port;
  createLaunch constructs the versioned early worker launcher with the same grant,
  transport, cell authority and clock. Actual private MessageChannels are tested;
  worker bodies, host processes, loader hooks, PostgreSQL and native sources are fakes.
- Scoped image registration verifies baseline PID/birth, bounds the baseline and
  preserves its raw response. Parent and both worker providers supply identity-bound
  JS/package snapshots; file bytes are rehashed under the original checkpoint deadline.
  Native results remain ready/pending, complete:false at every timely checkpoint.
- Exact reviewed NT-device aliases map only to pinned canonical native paths.
  Unknown paths refuse reconciliation. QPC integer strings and uncertainty are retained;
  no inferred drive mapping, rounding away uncertainty or live watermark is introduced.
- Additive journal V3 retains the native observer as a separate pre-existing process,
  including before-exposure/after-drain checkpoints and cleanup-time module history.
  Its process exit is verified by transport teardown, not invented as an ETW event
  after the trace stops. Ordinary native-control images retain start/end lifetimes,
  distinct from emergency control and the seven original principal roles.
- close joins stopped native capture, raw record normalization and sealed replay
  under one immutable original cutoff. Raw transport records/proof, baselines,
  aliases, timely rows and normalized history remain in the evidence. Pending/failed
  sources remain failures. Parent ports close in finally even if replay refuses.
- Runtime V3 revalidates raw-to-normalized records, baseline PID/birth/path/QPC joins,
  source loss/EOF/close state, observer timing and auxiliary native pins before using
  the unchanged seven-role semantic verifier. Saved-data consistency never claims
  OS origin, physical qualification, execution authority or fitting authority.

## API and lifecycle boundaries

The owner must retain the collector before calling open and always close it in the
owned cleanup path, including partial startup or failed image registration. Supply
exactly the coordinator's original cleanup cutoff; never create a replacement budget.
Capture before exposure, capture after the fixed drain, stop/join the owned workload
and helpers, then close native acquisition and finalize before that same cutoff.
Native helper/control image-start/end observations retain their actual process identity.

The new collector exposes open, bootParent, createLaunch, intent, registerImage,
capture, beforeExposure, afterDrain, recordEmergency, close, snapshot and finalize.
A ready checkpoint is not complete native evidence. Finalize is single-use and
requires completed transport closure; missing role/checkpoint/source evidence refuses
consistency. Late file validation cannot borrow native cleanup time.

This integrates APIs into the collector, not into the old physical campaign default.
createLaunch still requires the caller's scoped lifecycle hooks; it does not fabricate
helper, broker or PostgreSQL ownership/exit proofs. The next source task is an additive
live-cell/lifecycle assembly that routes its actual command/birth/exit callbacks and
all early failure cleanup through this collector and the authorized coordinator.
The fake-worker integration test uses explicit fake lifecycle hooks and proves port
composition, not that this complete physical assembly already exists.

## Verification and retained failures

- 14 new tests; 80 related tests passed together. Tests cover full fourteen-row
  principal replay plus the observer, ordinary commands, early parent and both worker
  ports, foreign births/identities, timeout and late validation, changed module bytes,
  unknown paths, source loss/EOF gaps, original-cutoff fencing and replay tampering.
- 12 syntax-valid source fault variants detected, no timeout in the corrected run.
  An initial mutation mirror omitted two required JSON fixture files; those failures
  are explicitly invalid evidence and are retained separately. The corrected mirror
  first passes its healthy baseline. Eleven witnesses are assertion failures; removing
  the observer role fails the intended positive path with PGCPU1_DEFERRED_IMAGE.
- Initial new-test errors were fixture errors: a frozen parent-clock binding replaced
  the mutable fake clock, and the fake parent importer omitted its package-resolution
  callback. Both were corrected only in these new tests. Initial logs remain retained.
  Only the task-owned failed test process was stopped; the final narrow process check
  found no matching test processes. No user app/service was stopped.
- Seven syntax checks pass. All 22 prior source/contract pins remain identical.
  The original 64-file R3 packet verifies read-only, measurementAuthorized:false,
  nativeExecuted:false. Existing tests were not edited.
- Offline AST prefix discovery: 3 roots, 22 files, zero unresolved eager imports.
  This is eager-prefix evidence, not a refreshed executable/static/runtime inventory.

Seven new source/test/tool files are listed in the source manifest, all uncommitted.
Audit: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-live-v2-20261205.

## Remaining qualification boundary

After the source assembly, refresh and review complete inventories/exposure and an
exact inactive execution package, with separate implementation review. Review the
new observer instrumentation/native-role boundary and exact device aliases. System-wide
ETW collection requires explicit physical scope disclosure and separate authorization.
Physical ABI, clock/device mapping, complete provenance, native race/cleanup behavior
and observation overhead still need evidence under unchanged gates. No native binary
was built or executed here, no real Worker/trace/PostgreSQL/SQL/preflight ran, and no
receipt, registration or attempt was activated. No commit, push or production switch.
