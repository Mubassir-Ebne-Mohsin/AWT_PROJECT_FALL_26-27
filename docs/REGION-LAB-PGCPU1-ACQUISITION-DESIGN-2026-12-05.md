# PG-CPU1 acquisition handshake and emergency exercise — 2026-12-05

Status: DESIGN ONLY; REQUIRES EXACT OWNER METHOD APPROVAL. M4 remains ACTIVE;
Stage 8 remains INCOMPLETE. No native/runtime implementation, compilation, process,
trace, PostgreSQL/SQL, physical preflight, receipt activation, fitting or measurement
is authorized or performed by this design. Work is solo; no subagents or independent
implementation-acceptance claim. Existing measured accuracy remains 29/9/4 of 42.

Exact proposal: calibration/region-lab/pgcpu1-acquisition.v1.proposed.json
SHA256: 127c496bef86709cd47ebe6484340bad46f412dd0558a355bf4c784b6df3f589

## 1. Decision and compatibility

Recommend a private versioned launch broker plus the separate native observer,
joined by one pinned logical launch graph. Keep the current pg_ctl startup topology,
SQL, two-client fixture, warmup/measurement/drain, RPS plans and acceptance limits.
Do not replace PostgreSQL with a timer, change its query or launch it through an
unreviewed alternative daemon topology.

This design resolves the readiness review's R2/R3/R4 *at the proposal level*.
R1 real providers and R5 the exact configuration/package are subsequent work.
No finding is marked physically resolved by an offline example.

| Boundary | Existing behavior | Proposed explicit change |
|---|---|---|
| Future parent | Numeric active parent required before intent | Declare an exact logical parent slot before creation; later bind the actual PID/birth without PID substitution |
| New-process baseline | Live Process.Modules lookup while child must still exist | Held executable identity plus acquisition armed before creation and complete lifetime native history at seal |
| Descendants | One exact numeric-parent intent per child | Narrow declared PostgreSQL edges with strong full ancestry, containment and exact image pins |
| Emergency proof | Legacy originalUnavailable plus an actual fallback | Explicit planned capability-fence proof; original file remains present and unchanged |
| Final completeness | Deferred native seal under original cutoff | Unchanged; readiness, process exit and job notifications cannot substitute for it |

The first four rows materially change acquisition/evidence semantics. The previously
approved efae13cb... completion method remains frozen. Approval to *design* this
proposal is not approval to implement those changes, build a binary or run a campaign.
Never project the new emergency exercise into a fictitious legacy file-failure proof.

## 2. Components and containment

- Parent controller owns the genuine cell authority, immutable launch plan and the
  sole original cleanup cutoff. All messages bind run/cell/generation/scope/plan hash,
  session, nonce and a monotonic message ID. Stale/replayed/foreign messages refuse.
- A **new versioned launch broker** owns process/thread/image/job handles and the
  fixed tool profiles. It accepts no arbitrary executable, command, path, SQL or
  network target. All handles are registered for cleanup before any awaited callback.
- The **native observer remains separate**, with its current one-process self-job.
  It must not be repurposed to spawn workload children under that limit. The new
  broker bootstrap/parent-loss behavior needs its own source and native qualification;
  no extended-launch capability is inferred from the frozen V5 binary's earlier pass.
- No debugger attachment, stop-the-world suspension of an already-running process,
  privilege changes, user-session attachment, process-name killing or breakaway fallback.

For directly launched tools, require creation-time association with an owned job via
the supported job-list creation attribute, plus CREATE_SUSPENDED. Unsupported native
capability or nesting refuses the profile; do not silently use a weaker create/assign
race. Public API documentation describes the job-list attribute and suspended primary
thread behavior, not a universal caller-death guarantee. Qualify the bootstrap,
creation-in-progress loss and nested-job cases explicitly.
[Job-list attribute](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute),
[suspended creation](https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags).

## 3. Direct-root handshake

1. DECLARED: freeze launch key, role, exact image/file/hash, arguments, environment
   allowlist, working directory, named containment lease, parent slot and deadline.
   Pre-pin dependencies; never enumerate a favorable native module set after a run.
2. PLAN_ARMED: observer acknowledges its own acquisition and exact plan *before*
   CreateProcess. This is ownership/acquisition readiness, complete:false and
   nativePending:true, not a live complete-event watermark.
3. CREATED_SUSPENDED_CONTAINED: broker creates the exact tool with the owned job
   association and restricted explicit handle inheritance. Retain process/thread
   handles immediately. Unknown partial creation enters INVALID_STOPPING and retains
   the owned container; it cannot be represented as “nothing started.”
4. IDENTITY_BOUND: query the held process identity, birth, full image and file identity;
   join image pin, parent identity, launch key, job membership and effective limits.
   Never reopen by PID after exit to invent a creation identity.
5. OWNERSHIP_READY: observer accepts that binding against the prearmed plan. It may
   still have unconsumed events. No live DLL enumeration is required for a new child,
   and no flag claims that all DLLs are already known while its thread is suspended.
6. RESUME_COMMITTED: resume once, only with matching ownership acknowledgement and
   original deadline still open. Unknown/late binding terminates only the retained
   owned scope. Resuming before binding or retrying resume invalidates the attempt.
7. EXIT_OBSERVED: retain exit code and signaled held-handle evidence; preserve native
   exit occurrence separately from observation/pipe-delivery time. No complete claim.
8. TRACE_SEALED → VALIDATED: after owned cleanup, stop/consume/decode the entire own
   session and join all raw identities/module events/loss counters/accounting before
   the original cutoff. Only then may native completeness become true.

Process/thread handles returned on creation can remain valid after termination;
that supports retained-handle exit checks. It does not justify treating a PID as a
persistent identity. [Microsoft process-handle contract](https://learn.microsoft.com/en-us/windows/win32/procthread/process-handles-and-identifiers).

~~~mermaid
flowchart LR
  A[Declared plan] --> B[Acquisition armed]
  B --> C[Created suspended in owned job]
  C --> D[Held identity bound]
  D --> E[Ownership ready; native pending]
  E --> F[Resume once]
  F --> G[Exit observed]
  G --> H[Stop and consume trace]
  H --> I[Validate before original cutoff]
  C --> X[Failure: owned teardown; invalid evidence]
  D --> X
  E --> X
  H --> X
~~~

## 4. Future-parent graph and PostgreSQL descendants

Predeclare root profiles for initdb, pg_ctl start, createdb, power helpers and the
emergency stop. The pg_ctl-start slot permits exactly one postmaster of the pinned
pg-postgres image. Its concrete parent is bound to the actual pg_ctl PID *and birth*;
the Node owner's PID is never substituted. Keep the startup job handle after pg_ctl
exits because its PostgreSQL descendants still belong to that containment lifetime.

A narrow postgres-descendant rule permits only the pinned pg-postgres image beneath
the verified postmaster or an already verified descendant in that same job domain.
There is no generic “anything beneath an owner,” image-name-only or wildcard rule.
All such images remain native auxiliaries with complete modules/lifetimes; the seven
principal roles remain present. The existing global 1,024-image/8,192-event/8 MiB caps
still apply, including queued undecidable records. Unknown edges or overflow invalidate.

Native records can arrive before a parent slot is bound. Retain bounded selected raw
records and reconcile their strong birth/ancestry graph after seal. Keep original QPC
strings/uncertainty; do not rewrite event time to binding time. A qualified pinned
schema must supply sufficient creation identity. Missing fields, PID reuse ambiguity,
missing parent birth/exit or uncertain lifetime order stays inconclusive. No post-exit
PID lookup or assumed schema is a substitute. Do not pause arbitrary descendants.

Containment proof combines retained job/root identity, effective no-breakaway rules,
documented inheritance under the qualified profile, the exact native ancestry, final
job/process-accounting joins and zero active members. Completion-port messages are
only diagnostics: their ordinary delivery is not guaranteed. Job accounting aggregates
can include failed associations, so limit violations/accounting mismatches invalidate;
never subtract unexplained counts or use an empty job as proof of module completeness.
[Job inheritance/notifications](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects),
[accounting semantics](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_accounting_information).

## 5. Baselines, schemas and real providers

Pre-existing Node/observer roots keep their live pinned baselines. For a genuinely new
process born after prearming, the new explicit baseline kind is held-executable-plus-
prearmed-lifetime-trace. It is not baselineComplete:true for an enumerated DLL list.
Every DLL mapped since creation, including transient/unloaded modules and cleanup-only
loads, must appear in the final validated native history. Required pinned image/path
sets still apply; no module exclusion or empty successful baseline is introduced.

Early Node parent/worker hooks and per-thread JS/package observations remain timely
under their original checkpoints. Shared-PID native evidence does not turn an OS TID
into a Node worker ID. The owned parent bootstrap must still expose ports/hooks before
import awaits; a pending import remains invalid even if its resources are closed.

| Provider | Proposed authoritative source | Refusal boundary |
|---|---|---|
| identifyImage | Held native broker binding for roots; qualified native birth/ancestry for descendants; private Node identities for shared-PID threads | No fabricated birth or post-exit PID lookup |
| resolveNativeIntent | Exact frozen logical profile/edge registry; bind concrete parent at the correct phase | No future numeric PID guessing or unbounded wait before launch |
| verifyControlExit | Signaled retained handle/exit code, matching birth/container, owned cluster stop proof, and final native lifetime join | An observed exit callback is not complete native history |

Use strict versioned DTOs so ownership-ready, handle-exited and native-complete are
separate states. The old verifier, collector and native broker remain frozen; new
versions must validate these semantics without upgrading old evidence.

Provider GUID/event/version, field types, full-path format, creation identity and QPC
conversion are qualification prerequisites. No provider availability or native ABI
compatibility is claimed by this design. ETW must be stopped and fully consumed;
a flush, a quiet interval or a job notification cannot certify completeness.
[Microsoft ETW consumption](https://learn.microsoft.com/en-us/windows/win32/etw/consuming-events).

## 6. Legitimate emergency-control exercise

Before traffic, prepare an owned emergency bundle: a verified pg_ctl copy with the
same pinned executable hash, necessary pinned dependency resolution, exact allowed
arguments and the disposable cluster marker/data directory. Keep the original tool
present and unchanged; do not alter PATH or user installations to provoke failure.
Qualify the copied tool's actual behavior and loaded module set separately.

After the fixed drain, lock the original cleanup cutoff and perform one explicit
FENCE_NORMAL_CONTROL transition. A private dispatcher must then deny the normal stop
capability, record that denial and show zero actual normal stop children after the
fence. This is a planned authority exercise, not a claim that the original file failed.

Launch the owned copy through the same contained handshake. Record its real PID/birth,
job, image hash, exit/status and the target postmaster's identity. Require the verified
owned marker, actual cluster stop, absent PID file, absent listener and empty owned
scopes. Plan exactly one exercise per cell; no later successful attempt erases an
initial failure. The postmaster identity must match the actual startup graph.

New proof format: pgcpu1-planned-emergency-exercise-proof-v2, with reason
EXERCISE_NORMAL_CONTROL_CAPABILITY_FENCED; originalFileUnavailable:false. Preserve
original before/after hashes, copy hash, denied request, capability state, zero normal
stop invocations, actual emergency child events, cluster proof and original cutoff.
Do not manufacture legacy originalUnavailable:true or project this into the old v1
proof. A new verifier must explicitly handle the new semantics after method approval.

Failure makes the cell INVALID. Safety cleanup may terminate only retained owned jobs
or use the prospectively pinned safety-control profile within the same cutoff. Retain
all safety actions as auxiliary evidence. They cannot repair acceptance, reset the
clock or authorize an acceptance rerun. Multiple emergency attempts cannot be hidden.

## 7. Failure, scope and budget rules

- All root starts are closed by default; exact packet, profile, scope and ownership
  must agree before acquisition or launch. No free-form native command channel.
- Retain every acquired handle/job/port before yielding; partial startup cannot hide
  resources. No caller-death or in-system-call crash guarantee is assumed from an API
  flag alone. Crash/EOF and nested-job scenarios need separate native qualification.
- Parent loss never authorizes a replacement acceptance deadline. Begin owned safety
  teardown immediately; if the sole original cutoff/proof cannot be established,
  record invalid/unresolved evidence. A guardian safety lease cannot become a new
  successful cleanup budget.
- Stop all owned workload tiers before observer seal; include stop, EOF, decoding,
  validation and observation shutdown inside the same 5,000 ms cutoff. No new wait,
  polling retry, extra repetition or best-run selection is introduced.
- Preserve all workload, SQL, sample-count, RAM/CPU/AC, cadence, lateness and accuracy
  rules byte-for-byte from the linked method. Native losses/unknown schemas remain
  invalid; numerical agreement cannot excuse collection failure.
- Separate observer/launcher scopes, fresh task-owned names and private bounded pipes.
  No attaching to/stopping user sessions or terminating processes by name. System-wide
  provider buffers may contain unrelated metadata; disclosure and separate physical
  scope approval remain mandatory. Retain only declared fields and owned evidence;
  no environment values or unrelated command lines are needed by this contract.

## 8. Qualification and implementation order

1. Review and approve this exact proposal for source-only engineering. Do not interpret
   that approval as a receipt, build policy or physical authorization.
2. Implement additive private plan/DTO/graph and new verifier contracts first; test
   replay, stale generation, partial creation, PID reuse, wrong image/job and resume
   ordering with fakes and actual-source faults. Preserve existing tests unless their
   owner separately approves a necessary correction.
3. Implement the new native broker/observer bind APIs and real providers. Qualify exact
   schema/ABI, atomic job association, retained identity, descendants that exit before
   observation, same-image concurrency, inherited/nested jobs and parent/observer loss.
   No debugger or weaker fallback if a required capability is unavailable.
4. Implement the capability-fence emergency exercise with truthful versioned proofs,
   unchanged binaries, same-cutoff failure cleanup and explicit safety-action retention.
5. Refresh complete static/native/runtime inventories and historical exposure; freeze
   actual profiles, device aliases, DLLs, native binaries and budgets in an inactive
   package. Independent review and separate applicable build/physical authorization
   precede execution. Fake checks do not establish these capabilities or timing margins.
6. Only accepted physical qualification can unlock the separately authorized fresh
   fitting/held-out accuracy work. No Stage 8 completion is implied here.

## 9. Offline evidence and approval boundary

16 design consistency/counterexample tests pass. All 9 syntax-valid deliberate faults
in the *offline design checker* are detected; these are not native implementation
fault tests. The 46 frozen source/contract references and three additional reference
pins remain unchanged. No production source or existing test was edited.

Evidence: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-acquisition-design-20261205.
The machine-readable proposal has executable/implementation/build/native/fitting flags
false and zero attempts. All new design/audit/shared-status work remains uncommitted.
No native binary, process, database, trace, receipt, fitting or physical measurement
ran. The exact proposal SHA above is the approval target; material revisions require
new bytes and review. This is a concrete proposal, not an implemented acquisition API.
