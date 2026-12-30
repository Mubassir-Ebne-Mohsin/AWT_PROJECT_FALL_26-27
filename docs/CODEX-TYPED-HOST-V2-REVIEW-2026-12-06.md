# Codex checkpoint review: same-host typed integration V2

2026-12-06, Asia/Dhaka. Independent solo review of Antigravity's implementation; no subagents or implementation changes.

**Verdict: CHANGES_REQUIRED. Do not advance to qualification-package acceptance, native compilation or physical execution.** The additive implementation is substantial, but the five findings below prevent accepting the reported source-complete checkpoint. M4 remains active; Stage 8 remains incomplete.

## Findings

### F1 — P1: descriptor cloning destroys the private source-closure binding

Location: `calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs:99`; consumer: `pgcpu1-typed-parent-entry-v2.mjs:347`.

`typedWorkloadDescriptor()` returns `structuredClone(sourceBinding)`. The source-closure verifier brands the original object in a WeakSet. Its clone is not a genuine binding, so the native workload factory always rejects the descriptor with `SOURCE_BINDING`, even when the supplied source closure is valid. The offline workload fixture passes its original binding through the test configuration, bypassing this native-factory boundary.

Counterexample reproduced using the actual session and closure predicate: original branded `true`, descriptor branded `false`, same object `false`.

Correction: preserve the genuine immutable binding or use an equivalently private access mechanism. Add a regression at the descriptor-to-native-workload configuration boundary, not merely the existing readiness shape check. Do not remove the private-source-closure check.

### F2 — P1: normal PostgreSQL stop uses Job termination, not normal shutdown

Location: `calibration/region-lab/native/pgcpu1-acquisition-private-host-v5.cs:291`; underlying action: `pgcpu1-acquisition-kernel-v5.cs:418`.

The normal `stop-postgres` operation calls `StopUntil`, which calls `TerminateJobObject`. It never runs normal `pg_ctl` shutdown. It then requires the existing `postmaster.pid` file to have disappeared. There is no normal shutdown invocation or owned PID-file cleanup in this path. Killing the processes is not evidence that PostgreSQL performed its normal shutdown and removed that file; a started cluster can therefore fail cleanup even after its processes are gone. The in-memory host fixture independently supplies successful PID-file/listener/exit flags and does not model these native actions.

Correction: implement a real bounded same-host normal shutdown capability, with safe fallback and actual held-exit/listener/PID-file checks at the original cutoff. Never delete an arbitrary PID file merely to manufacture success. Preserve the separate emergency exercise and evidence. This is a source finding; no PostgreSQL or native experiment was performed.

### F3 — P1: ownership-marker verification echoes an expected hash without hashing the marker

Location: `calibration/region-lab/native/pgcpu1-acquisition-private-host-v5.cs:241` and `:244`; later adoption prerequisite: `:249`.

The host constructs marker bytes containing the configured `markerSha256` as a field, writes them and returns that configured value as `ownerSha256` with `ownerMarkerVerified: true`. It never computes the hash of those bytes and compares it with the planned marker hash. Adoption checks only that the marker path still exists. Replacement or modification of the marker is not rejected by a byte/identity comparison, while the JavaScript layers accept the echoed hash as ownership evidence. Embedding the expected digest into the bytes being identified also fails to establish the asserted content hash.

Correction: define non-self-referential canonical owner bytes, pin/hash the actual bytes, and verify their held/canonical file identity and content at preparation, adoption and destructive cleanup. Keep exclusive creation and enforce owned-path/reparse protections. Add explicit mismatching-content and tampered-marker regressions; text checks for `FileMode.CreateNew` are insufficient.

### F4 — P1: the Worker adapter invents successful exit and zero-pending-RPC facts

Location: `calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs:124` through `:126`; actual result shape: `pgcpu1-typed-runtime-worker-v1.mjs:20`.

The actual worker lease returns its observed exit as `res.exit.code`, not `res.exitCode`. The session wrapper defaults a missing top-level exit code to `0`, and missing `unresolvedRpc` to `0`. It derives `exitObserved` from cleanup booleans rather than requiring the matching actual exit record. The ownership verifier subsequently trusts these manufactured values.

Counterexample reproduced by changing only the in-memory worker's close response to the actual nested exit shape with code `7`: both reported thread exit codes became `0`, both unresolved counts became `0`, and workload cleanup returned `true`.

Correction: propagate and validate the real identity-bound exit record, including its observed code. Join actual driver/port pending-RPC state and authenticated exit settlement. Missing facts must remain unknown/invalid, never zero or successful by default. Add native-result-shape, abnormal-exit and unresolved-RPC regressions.

### F5 — P1: missing emergency proof is accepted as verified

Location: `calibration/region-lab/lib/pgcpu1-typed-parent-entry-v2.mjs:200` through `:218`; trusting consumer: `pgcpu1-typed-ownership-v2.mjs:65`.

When `emergency.descendants` or `emergency.window` is absent, cleanup bypasses `validateAcquisitionEmergencyProof` and emits `verified: true` from a hash of `emergencyRun`. The planned-proof branch also supplies constant successful result/accounting fields rather than joining all of them from source evidence. The existing emergency test performs cleanup without the required evidence and separately reconstructs a proof with adjusted timestamps/QPC values; that is not validation of the exact bytes accepted by the campaign.

Counterexample reproduced with unchanged implementation and fixture: `cleanup({ plannedEmergency: true })`, with no descendant/window evidence supplied, returned `cleanupComplete: true` and `scope.emergency.verified: true`.

Correction: absent or incomplete proof must remain pending/inconclusive or invalid. Validate exact unmodified raw journal, descendant, timing, result and Job-accounting evidence at the appropriate seal/join point. Do not synthesize successful accounting, retime evidence or substitute a summary hash for the frozen validator. Add a regression asserting that this current counterexample cannot be accepted.

## Verification accounting

- Independently reran the full scoped suite: **504/504 checks passed across 17 files**, zero failed or cancelled. Antigravity's saved 484-check/16-file run omitted the 20-check `pgcpu1-inactive-review-v3.test.mjs` suite. This omission does not explain away the findings: all 504 checks still pass with these defects present.
- Verified **164/164 prior source pins unchanged**, including the full prior inventory and concrete-parent checkpoint. The reported 118-pin subset was insufficient to establish preservation of the latest complete source checkpoint.
- Verified all **18/18 new source-inventory entries** still match Antigravity's recorded bytes/hashes.
- Read Antigravity's saved 20-fault evidence; it is not an independent native compilation/runtime qualification. Native TEXT checks cannot establish C# ABI/runtime behavior.
- Offline counterexamples for F1, F4 and F5 are saved with an executable review script. They alter no implementation, original test or receipt. The F4 variant exists only as an in-memory imported fixture copy; no real Worker runs.
- F2/F3 are direct source findings. Native compilation, PostgreSQL shutdown, filesystem-race behavior and Windows APIs were not physically tested.

Evidence: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-codex-review-20261206/`.

## Antigravity's next assignment

Stay in M4 and source-only scope. Correct F1–F5, add focused regressions and meaningful source-fault checks, then return for a narrow independent re-review. Do not assemble an accepted execution package or request physical-run authorization yet.

Preserve existing source/protocol pins and failed evidence. Follow AGENTS.md before editing already existing tests; add new regression files where possible. Keep the current implementation ownership with Antigravity. No subagents, native compilation/loading/execution, real Workers, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting, measurements or push are authorized by this review.

The remaining Stage 8 sequence is unchanged: source correction/re-review, exact configuration/catalog/source/build/exposure review, separately authorized build/freeze and qualification, all 108 stability comparisons, fresh fitting/residual and approved held-out accuracy campaign, then final acceptance/evidence closure. Historical accuracy remains **29 passed / 9 failed / 4 inconclusive of 42**.
