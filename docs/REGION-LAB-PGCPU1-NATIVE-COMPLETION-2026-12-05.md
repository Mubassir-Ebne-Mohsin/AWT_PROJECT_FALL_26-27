# PG-CPU1 native completion contract review — 2026-12-05

## Outcome and decision required

The concrete Windows event backend is **not implemented**. Before implementing
one, source inspection and independent review found a substantive mismatch in
the current native journal's completion contract. This checkpoint prepares an
exact, non-executable method proposal rather than silently changing that gate.
M4 remains active; Stage 8 remains incomplete. Last measured accuracy remains
29 passed, 9 failed, 4 inconclusive of 42. No new physical evidence exists.

Proposal: `calibration/region-lab/pgcpu1-native-completion.v2.proposed.json`.
SHA256: `efae13cb84d92b6e1170c069b06151a5221b5da9e7d81378811fb5304885ddb3`.

Approve these exact bytes for engineering only if accepting the explicit change:
before exposure, native acquisition/baseline/identity readiness must be verified,
but history completeness remains pending until sealed-trace reconciliation.
Every original checkpoint still needs a complete, immutable, loss-free,
identity-bound native slice before the original absolute cleanup deadline.
Pending is never success. A failed seal invalidates the entire cell.

This is an instrumentation methodology change. The existing v4 protocol's
`approval` field requires exact owner approval and a new method version before
engineering activation; its change policy requires a new proposal SHA/approval
for protocol changes. This checkpoint does not activate that change. Approval
would permit engineering only, including compiler-only checks of new sources;
it would not authorize native tracing, a workload, preflight, fitting or a run.
An executable packet and separate physical authorization would still be needed.

If retaining live completeness before exposure, reject the deferred path and
first establish a defensible live watermark. No currently implemented Windows
backend satisfies that requirement. Do not treat this proposal as qualification.

## Why the existing adapter cannot be wired directly

1. The native journal requires `complete:true` and an exact delivered sequence at
   each live `barrier()`. An ETW flush acknowledgement alone does not establish
   that all prior events have reached the consumer.
2. `close()` marks the journal closed before calling the source. Events arriving
   during final buffer drain are currently rejected, not incorporated.
3. Lifecycle/runtime capture immediately fails incomplete checkpoints and
   finalizes previously captured rows. A trace sealed later cannot retrospectively
   repair those rows under the current contract.
4. Windows event thread IDs and Node worker IDs are different identities. DLL
   events are process-wide; a versioned explicit lifetime/role binding is needed.
5. Ordinary short-lived PostgreSQL control tools need the same birth/module/exit
   evidence as emergency tools. Attaching after start cannot claim full lifetime.

Microsoft documents that [ControlTrace FLUSH flushes active buffers](https://learn.microsoft.com/en-us/windows/win32/api/evntrace/nf-evntrace-controltracew),
while [ProcessTrace consumes trace buffers/events](https://learn.microsoft.com/en-us/windows/win32/etw/consuming-events).
The conclusion that a bare flush is insufficient for this application's complete
watermark is an engineering inference from these separate controller/consumer
operations, not a quoted Windows ordering guarantee.

[DebugActiveProcess](https://learn.microsoft.com/en-us/windows/win32/api/debugapi/nf-debugapi-debugactiveprocess)
attaches to an existing process and suspends its threads while initial state is
reported. It is not selected as a silent fallback for before-creation evidence.

## Proposed implementation sequence after exact approval

1. Add an actual ETW controller/consumer/TDH decoder using verified installed
   provider schemas. Determine collection/filter scope and privileges first;
   disclose and separately obtain approval for any unavoidable collection of
   unrelated process metadata before execution. No global privilege changes.
2. Add versioned native journal and lifecycle/runtime modules. Preserve original
   checkpoint boundaries independently of later decode/validation timestamps;
   allow bounded pending native records and final-drain delivery until seal.
3. Join process birth identities, shared-PID Node roles, ordinary control tools
   and helpers. Install early pinned Node hooks/private observation transport.
4. Stop/consume/seal/validate and close the owned observer within the unchanged
   five-second cutoff, without skipping owned teardown on any capture failure.
   No timeout extension or qualification success without complete evidence.
5. Test actual-source faults and failure paths; independently review new sources;
   refresh static/exposure inventories and prepare a new exact execution package.
6. Seek separate physical authorization. Instrumentation feasibility and the
   unchanged timing gates can only be established by that physical evidence.

## Engineering evidence (not OS validation)

New file: `calibration/region-lab/test/pgcpu1-native-completion-boundary-v1.test.mjs`.
Eight tests exercise the existing journal's incompatible boundaries with injected
engineering fakes. Together with the existing live-producer and observed-cluster
tests: **33 passed, 0 failed, 0 skipped**.

Six syntax-valid mutations of actual journal source were each detected: bypass
watermark completeness, bypass before-create arm, ignore worker/thread mismatch,
accept events during current close, bypass ephemeral lifetime, ignore loss.
Mutated copies and logs remain isolated under the audit directory; the original
journal was not edited. These checks neither test ETW nor prove native delivery,
clock conversion, coverage, loss statistics or instrumentation overhead.

Five directly relevant protected source/contract hashes remain unchanged. This
is a narrow check, not a refreshed full execution inventory or exposure audit.
No frozen source, existing test, workload, threshold, receipt or prior evidence
was modified. No compilation, native trace, physical experiment, PostgreSQL
launch, fitting, commit or push occurred. New files remain uncommitted.

Independent review/evidence: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-native-boundary-20261205/`.
