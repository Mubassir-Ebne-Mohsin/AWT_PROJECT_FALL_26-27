# PG-CPU1 native acquisition producer source checkpoint — 2026-12-05

M4 ACTIVE; Stage 8 INCOMPLETE. Solo engineering work, no subagents or independent
acceptance. The owner's Proceed continued approved source engineering under method
127c496bef86709cd47ebe6484340bad46f412dd0558a355bf4c784b6df3f589.
No build, native execution, receipt activation or measurement was authorized here.

## Added source

`calibration/region-lab/native/pgcpu1-acquisition-kernel-v1.cs` is a new C# library
primitive with no Main or RPC/receipt loader. It does not modify the frozen broker.
It declares fixed profile names and pinned image/argument/environment inputs,
opens a held executable lease, retains owner-registry entries before creation,
uses a kill-on-close Job and creation-time Job-list attribute, and creates a
suspended child with handle inheritance disabled. Unsupported attributes refuse;
there is no assign-after-create or breakaway fallback.

Held process/thread handles are registered before branch/query/wait. Birth and
image path are queried through the held process; the held executable is checked
by size, hash and file ID. Resume is serialized, identity-bound and single-use,
with the original launch deadline. Root exit does not dispose the startup Job.
Raw Job accounting remains raw; terminated-process counts are not fabricated as
zero limit violations. Cleanup retains its original cutoff, preserves close faults
and failed handles in the owner registry, and does not manufacture handle-close
success. Returned OS thread IDs are distinct from Node worker IDs. The synchronous
kernel primitive retains all resources before returning to a future host.

Creation flags and Job-list semantics follow the Microsoft contracts:
[Job-list creation attribute](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute),
[suspended creation](https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags).
Those documents do not qualify this uncompiled implementation or its bootstrap.

`calibration/region-lab/lib/pgcpu1-acquisition-engineering-driver-v1.mjs` is explicitly
injected engineering orchestration, not a native provider factory. It requires the
private plan/journal, arms observation before creation, registers a synchronous
owned lease before awaiting creation, binds held identity and pending observer ACK,
then permits one resume and a matching held exit. Every awaited stage is fenced
against close/failure. Resume commit QPC is distinct from response-arrival QPC,
allowing a short-lived exit without inventing a later issue time.

Cleanup starts termination for all owned scopes before awaiting any one, shares
one unextendable cutoff, joins accounting and attempts every handle close despite
earlier failures. Concurrent close callers join the same promise. Timeout and late
creation cannot trigger resume. Emergency/safety launch is refused by this ordinary
engineering driver until its separately bound protocol is wired. Complete remains
false and nativePending true; engineering callbacks do not grant execution authority.

## Verification and evidence

18 new injected-behavior tests and two native TEXT inspection tests pass.
Together with the unchanged 73 prior acquisition tests, 93 offline checks pass.
Ten syntax-valid JavaScript source faults are detected by behavioral assertions;
four native source-text variants are detected by inspection assertions. The latter
are not C# syntax, ABI or runtime tests. Five new JavaScript files pass syntax checks.

The first native-text fault pass detected only three of four changes: an absent
registry anchor produced index -1, which satisfied a naive ordering check. The new
task-owned assertion now requires both anchors to exist and be ordered. Original
fault evidence is retained; final four of four are detected. No existing test edited.

Approved proposal, 46 baseline pins, three references and all eight previous
integration files remain unchanged. Six additive source/test/tool files and this
report/audit/shared-doc work remain uncommitted. No frozen binary/source changes.
Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-native-producer-20261205/`.
It contains source inventory, separate behavioral/text fault results, initial/final
logs, repository regression log and a non-executable authorization-scope record.

## Remaining boundary and next step

The new C# source has NOT been compiled, loaded or executed. Win32 structure layout,
atomic creation, nested Jobs, loader/file-path identity races, disposal failures and
child/parent-loss cases are not physically verified. There is no authenticated
private command host or owner-loss watchdog yet. A blocked native creation call
cannot be treated as a completed cleanup; the future independent host/owner-loss
watchdog must cover that case. Held executable/path checks do not certify directory
rename/reparse races; owned-bundle path and native event correlation still require
implementation/review and physical qualification.

The injected driver is not connected to C#; live-cell factories/defaults remain
unchanged. Next: private host/transport and genuine permit-bound provider wiring,
process-event/decoder and clock integration, then complete DLL-lifetime replay and
failure teardown review. Actual command output/helper inheritance support, verified
Job-limit event coverage and emergency exercise host routing remain part of that
integration. No system trace or bootstrap feasibility is implied by this source.

Refresh inventories/exposure and review the exact inactive qualification package
before separately authorized applicable build/freeze and physical runs. No native
build/process, real Worker, PostgreSQL/SQL, trace, preflight, receipt, fitting,
measurement, commit or push occurred. Zero physical attempts consumed. Measured
accuracy remains 29 passed / 9 failed / 4 inconclusive of 42.
