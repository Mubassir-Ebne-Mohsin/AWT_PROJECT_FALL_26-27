# PG-CPU1 private host, provider and process-envelope decoder — 2026-12-05

Status: SOURCE PLUMBING CONNECTED; LIVE NATIVE BACKEND PARTIAL. M4 ACTIVE;
Stage 8 INCOMPLETE. Solo work without subagents or independent acceptance.
Owner requested connecting the private host, live provider and decoder. This
continues source engineering only: no native compilation, execution or measurement.

## Connected source

- `native/pgcpu1-acquisition-private-host-v1.cs`: new private-pipe executable source
  built in future with the unchanged acquisition kernel. It validates the actual
  parent PID and held parent birth, pins its own executable, starts an owner/deadline
  watchdog independent of the command thread, and creates a separate bootstrap Job.
  Operation deadlines also cover a blocked native call. No child is allowed until
  the exact plan and six pinned profile configurations bind. Host profile counts,
  scoped command sequence, frame bounds and fixed operations restrict launches.
  The host uses the kernel's held-handle methods; no shell or arbitrary command API.
- `lib/pgcpu1-acquisition-private-pipe-v1.mjs`: two-phase startup identifies the
  broker before freezing its child-launch plan, avoiding an invented future broker
  PID. Three clock probes establish a conservative mapping. Plan and profile byte
  pins, private context/nonce, exact response IDs, bounded canonical frames, one
  bind reservation, sticky faults, one close cutoff, process/stream exit and raw
  transcript retention are connected. The native factory requires genuine cell,
  observation and clock bindings, verifies new package input roles, prearms the
  observer's broker intent, records owned resources before bootstrap awaits, and
  starts only the pinned host with private pipes and an empty inherited environment.
  Failed bootstrap resources remain in an owned registry for explicit cleanup.
- `lib/pgcpu1-acquisition-host-provider-v1.mjs`: synchronous client-owned lease before
  creation awaits; typed create/identity/resume/poll/terminate/release commands are
  wired to the private host. Exit joins held-handle status with an independently
  received native exit event. Poll arrival time is never used as the exit timestamp.
  Native-pipe provenance and decoder-to-plan identity are private branded checks.
- `lib/pgcpu1-acquisition-process-decoder-v1.mjs`: validates scoped process envelopes,
  strong birth identities, schema/sequence/QPC fields, duplicate lifetimes and root
  image/parent joins; retains out-of-order records, module records and bounded
  refused bytes. Readiness and decoded results remain nativePending, never complete.

Two-phase bind includes Windows-compatible image/argument/environment DTOs. Command
bytes and UTF-16 environment bytes must match reviewed hashes before host bind.
No real host configuration or executable was generated; old factories/defaults and
all frozen native binaries/sources remain unchanged.

## Verification

24 new offline checks pass (23 JavaScript protocol/provider/decoder checks and one
native-source TEXT inspection). Combined with the unchanged prior 93 checks, 117
pass. Twelve syntax-valid JavaScript source faults are detected by assertions; three
native TEXT mutations are detected separately. These are not C# syntax/ABI/runtime
checks. Seven new JavaScript files pass syntax checks. Quoted static ESM import
scan: 13 files, zero unresolved imports; this is not a full runtime/exposure audit.

Approved method proposal, 46 baseline pins, three reference pins, six previous
producer files and eight previous descendant/integration files remain unchanged.
Eight new source/test/tool files plus this report, audit and shared status updates
are uncommitted. No existing test or implementation was edited.

Initial fixture failures are preserved: bootstrap was dropped by an absent drop
option; its fake process PID also disagreed with its identity. A bounded 3-second
reproduction and those logs are retained. The original stalled offline Node runner
and its child were identity-verified and stopped (3136/16760); unrelated processes
were preserved. Test timeout bounds were added. A task-owned configuration-fixture
assembly failure is also retained. No timeout or missing-import result is counted
as a detected source fault.

Audit: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-private-host-20261205/`.

## Remaining live-native boundary

The new host is uncompiled and unexecuted. Its pipe interoperability, native layout,
bootstrap/nested-Job behavior, watchdog, loader/path races and cleanup still need
native review and separately authorized build/physical verification.

The process decoder consumes already decoded identity-bound envelopes. It is NOT
a Windows TDH property decoder or a live ETW event producer. The qualified raw TDH
schema/feed adapter, birth/parent and device-path mapping into those envelopes are
still missing. Legacy observer records are not silently upgraded or treated as
providing the new identity/schema evidence.

Job accounting reports `limitEvidencePending:true`. The provider deliberately
refuses qualification rather than manufacturing zero limit violations. Its final
limit-event evidence join is not implemented, so even the ordinary native control
path cannot currently produce passing cleanup evidence. Emergency/safety host
routing and complete DLL lifetime replay also remain pending. The engineering-only
orchestrator does not become a production driver merely because a native pipe exists.
Existing live-cell/default entrypoints have not been switched.

Next: qualified TDH/process feed and Job-limit evidence join, then emergency/safety
routing, full DLL replay and live-cell/coordinator integration. Refresh full source,
native/runtime inventories and exposure audit; review an exact inactive package
before separately authorized applicable build/freeze and physical qualification.
No native host/broker executable, calibration Worker, SQL/PostgreSQL, trace,
preflight, receipt activation, fitting or measured campaign ran. Zero physical
attempts consumed. No commit/push. Accuracy remains 29/9/4 of 42.
