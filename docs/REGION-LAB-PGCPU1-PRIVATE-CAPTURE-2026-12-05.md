# PG-CPU1 private host/transport and early hooks — 2026-12-05

The requested **source-level connection is implemented and tested with injected
components**, working alone. It is not a live Windows verification or a completed
Stage 8. M4 remains active; measured accuracy remains 29 passed / 9 failed /
4 inconclusive of 42. No physical attempt, trace, real worker or SQL ran.

## Connected paths

- Private observation grants require the genuine cell authority and additional
  pinned observation configuration, host/source and module inputs. Old packages
  missing these roles are refused. Views are deeply frozen; copied public grant
  objects cannot mint permission. Test-only authority cannot use native spawn or
  real loader hooks; custom readers/installers/spawners are test-only overrides.
- A new C#5 Windows x64 host uses anonymous stdin/stdout pipes, checks its OS
  parent PID and own binary hash, and creates a unique Job Object with a one
  process limit and kill-on-close. It calls the additive ETW library V2. The
  frozen V1 collector and frozen broker/helper binaries remain unchanged.
  V2 adds a join for already-owned failure tails; it does not retry or grant a
  fresh acceptance budget. System-wide acquisition remains explicit opt-in.
- The JavaScript transport binds nonce/run/cell/generation/scope/session, checks
  the host PID/job handshake, intersects three clock-probe bounds with the hello
  bound, retains the raw event stream and checks its transcript hash. Event and
  framing caps are enforced. Expired wrappers remain failures even if replies
  arrive later. Completion requires native EOF/loss/close proof **and** observed
  process exit and drained stdio under the original caller cutoff.
- Early entry bootstraps install pinned synchronous resolve/load observation
  before dynamically importing the target. A missing observed entry, changed
  source, unregistered resolution, incomplete eager prefix or closed cell fails.
  Declared prelude source/package paths are checked against the pinned source
  manifest's eager dependency graph. This is not a fallback cache scan.
- The worker bootstrap verifies the existing child ticket before observation
  setup, then imports the unchanged authorized thread entry and forwards the
  activation message. The new launch adapter routes both SQL/resource workers
  through that pinned bootstrap and transfers a separate private observation
  port. Worker execArgv is explicitly empty to prevent inherited preload hooks;
  this revised launch must be included in physical instrumentation qualification.
- The parent bootstrap has a private observation port too. Snapshot/close RPCs
  check scope, identity, nonce, sequence, byte caps and deadlines. Disconnects
  deregister the observer. Cleanup does not wait out the entire remaining budget
  on an observation RPC before terminating an owned worker.

## Verification

See the saved validation summary and command logs for final test totals. New
coverage includes the host handshake and three probes; scope denial; loss,
missing EOF and transcript mismatch; sticky timeout and no-exit cases; early
entry ordering and transformed bytes; worker/parent private ports; both fake
workers using the bootstrap; premature exit before stdout drain; missing PID;
disconnect cleanup; clock intersection; resolution metadata; timer failure;
eager closure; and late fulfilled RPCs remaining invalid.

All host, loader and worker bodies in these tests are explicit engineering fakes.
Real loader hooks are not installed. Real MessageChannels are used for the port
checks. The C# host is compiled with warnings as errors into the allowed staging
folder, but never executed or promoted as a registered binary.

Twelve syntax-valid JavaScript source fault variants are tested through targeted
cases, avoiding repeated full-suite cost. The first run had eleven detections
and one timed-out port-nonce case: a failing assertion skipped test-owned port
cleanup. The test now closes those ports in finally; the initial timeout and
logs remain retained. The final run detects all twelve without timeout. No
matching leftover mutation-test process remained when checked; no user process
was stopped. Native C# behavior has not been mutation-tested or physically run.

Offline eager-prefix AST discovery: **2 roots, 15 files, 0 unresolved eager
imports**. Parser version/hash and source/tool hashes are saved. It parses
candidates without importing them. Its output describes eager edges, not a
complete executable dependency inventory; guarded lazy target imports remain
part of the separate complete source closure. Package metadata is included.
The runtime graph check relies on that separately reviewed/frozen manifest;
it does not independently reparse source during hook installation.

Nine earlier source/contract pins remain byte-identical, and the original R3
64-file packet verifies read-only with measurementAuthorized:false and
nativeExecuted:false. No old tests were edited. The thirteen new source/test/tool
files are listed with byte counts/hashes. Work is uncommitted.

## Remaining before physical execution

1. Integrate these APIs into the **versioned live cell/lifecycle/timely collector**
   rather than the frozen old live factory; map native device paths and raw QPC
   records into deferred journal records. Preserve all native command and helper
   lifetimes and the observer's own records (the transport retains those too).
2. Merge the fresh eager graph into complete static/runtime inventories, review
   the instrumentation/tool-image boundary, refresh exposure and freeze the exact
   package/configuration/binary. Prefix discovery alone does not close that work.
3. Separate implementation review and explicit physical authorization, including
   the system-wide provider disclosure. No such physical scope was granted here.
4. Physically verify native ABI/Job behavior, process/stdio shutdown, path/clock
   mappings, complete coverage and overhead under unchanged gates. Compiler and
   fake tests cannot establish any of these properties.

The production application and frozen qualification launcher have not been
silently switched to the new adapter. These are explicit, opt-in source paths;
no executable receipt or registration was written or activated. No fitting,
rebuild of frozen binaries, commit, push, deployment, network listener, paid API,
user-app termination or environment-secret read occurred. No subagent was used;
solo self-review is not claimed as independent implementation review.

Evidence: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-private-capture-20261205.
