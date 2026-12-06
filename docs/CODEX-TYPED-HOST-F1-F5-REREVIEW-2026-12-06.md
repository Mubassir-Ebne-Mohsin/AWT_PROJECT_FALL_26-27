# Codex narrow re-review: F1–F5 corrections

2026-12-06, Asia/Dhaka. Independent solo review; no subagents.

**Verdict: CHANGES_REQUIRED.** Three original findings are closed in the reviewed source; two remain open because their corrections do not yet compose with the native acquisition and driver lifecycles. Do not advance to package acceptance, compilation or physical authorization. M4 remains ACTIVE; Stage 8 remains INCOMPLETE; historical accuracy remains 29 passed, 9 failed and 4 inconclusive of 42.

## Exact reviewed input

`docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-20261206/source-inventory-v2.json`

SHA-256: `10bf5628f5f26801acf990ce8d36fa900a22aacdcda02d1a1eca07a6a291918d`.

All **19** listed files match the supplied byte counts and hashes. No implementation or existing test file was edited during this review. The two task-owned assertion changes disclosed in Antigravity's report are included in that reviewed manifest; this review does not authorize further test changes.

## Original findings: disposition

| Original finding | Disposition | Evidence |
| --- | --- | --- |
| F1: cloned private source binding | CLOSED_SOURCE_ONLY | Genuine immutable binding is returned by identity and remains WeakSet-branded. Workload and session refuse a clone. Original counterexample no longer reproduces. |
| F2: PostgreSQL shutdown by Job termination | PARTIALLY_CORRECTED — P1 REMAINS | Normal `pg_ctl stop` now exists and dishonest success flags are rejected, but its new native process bypasses the declared acquisition/observation path and is disposed before registry evidence collection. See R1. |
| F3: unverified marker hash | CLOSED_SOURCE_ONLY | Native code builds non-self-referential bytes, checks their actual SHA-256, records FileId and rechecks content/identity at prepare, adopt and stop. Independent tampered-marker/file-ID probes are rejected. Native filesystem races/ABI remain unqualified. |
| F4: manufactured Worker exit/RPC success | PARTIALLY_CORRECTED — P1 REMAINS | Actual nested code 7 is retained and rejected; missing facts no longer become zero. The new checks nevertheless reject the real transport's expected close behavior. See R2. |
| F5: emergency verified without proof | CLOSED_SOURCE_ONLY | Absent evidence now stays pending/unverified and cleanup fails. Complete supplied evidence goes through the frozen validator using unmodified frames and supplied accounting; dirty accounting is rejected. This is saved-data consistency, not proof that a native emitter produced it. |

## R1 — P1: normal-stop helper bypasses acquisition and breaks later registry accounting

Primary location: `calibration/region-lab/native/pgcpu1-acquisition-kernel-v5.cs:423`.

`RunBoundedNormalShutdown` directly calls `CreateSuspended` for the derived `pgctl-stop` profile, then calls `ResumeOnce(..., true, ...)` and disposes the launch with a `using` statement. This process is never returned through the JavaScript `beginCreate`/arm/bind path, never appended to the acquisition journal or `Leases`, and never registered with the typed runtime collector before resume. The actual plan still declares the six fixed root profiles; `pgctl-stop` is not one of them. Merely sharing the control host does not satisfy the ordered acquisition contract.

There are two concrete consequences:

1. **Deterministic registry failure in the native source path.** `CreateSuspended` calls `registry.Track(owned)`; `OwnedLaunchRegistry.Snapshot()` retains every tracked object (`kernel-v5.cs:92–99`). The `using` at line 423 closes the stop launch's Job/process handles before it returns. Later `bootstrap-evidence` iterates **every** registry entry and calls `Accounting()` (`private-host-v5.cs:385`). `Accounting()` explicitly requires `!closed && job != IntPtr.Zero` (`kernel-v5.cs:441`). Thus the newly disposed stop-launch entry cannot pass that query; successful PostgreSQL shutdown still leaves finalization unable to produce its bootstrap evidence.
2. **Missing lifetime provenance.** The helper's actual start/module/exit events have no registered acquisition/runtime image. The typed collector rejects records without a registered PID/birth (`pgcpu1-typed-runtime-collector-v2.mjs:144`, `UNBOUND_RECORD`). Its Job history is also absent from the JavaScript lifecycle's per-lease evidence list. The normal-stop fake returns flags rather than representing this native helper, so the current offline replay does not exercise either failure.

Correction required: make the normal-stop helper a properly declared, armed, identity-bound, observed and retained launch within the same typed-host lifecycle. Collect and join its actual Job/lifetime evidence before releasing handles; no stale closed entries may remain subject to live accounting. Do not hide the helper's events, simply skip its failed accounting, fabricate ownership readiness, or add an undeclared profile without the required versioned contract/configuration review. Preserve the original cutoff and fallback behavior.

This is a direct source finding, **not** a claim that native C# was compiled or executed. The relevant source call sequence is explicit and reproducible by inspection; native execution remains outside this review's authorization.

## R2 — P1: expected driver-port closure is treated as failed transport

Primary locations: `calibration/region-lab/lib/pgcpu1-typed-campaign-session-v3.mjs:246` and `pgcpu1-typed-parent-entry-v2.mjs:247`.

Both corrected cleanup checks require `transportFailed === false`. The concrete native worker still uses the pinned `PgCpu1MessageTransport` V1:

- Its port `close` handler always invokes `#fault()`, which sets `failed = true` (`pgcpu1-message-transport-v1.mjs:6–7`).
- Even `observeExit()` closes that port after settling an authenticated exit (`:17`), so the resulting close event marks it failed.
- The actual owned worker closes its driver ports during cleanup; it does not provide an expected-close classification or reconcile this state before the session consumes the snapshot (`pgcpu1-typed-runtime-worker-v1.mjs:20`).

**Counterexample reproduced without a real Worker or native code:** the actual `PgCpu1MessageTransport` class, attached to an in-memory EventEmitter port, starts with no pending requests and `failed: false`. Calling `observeExit()` produces `closed: true`, `pendingIds: []`, `records: []`, **`failed: true`**. A second in-memory fixture variant delivers that actual port-close behavior during the owned driver cleanup. Both valid nested exits are code **0**, both unresolved counts are **0**, but `transportFailed` becomes **true** for both and `cleanupComplete` is **false**.

The production port-close callback may also race the snapshot read. A result must not depend on whether that callback happens just before or after the wrapper samples it. The task-owned successful fixture instead returns `closed: true, failed: false` by construction, which is not the concrete transport's close behavior.

Correction required: integrate an explicit identity-bound expected-close/observed-exit lifecycle with the real transport and owned-worker adapter. Settle and account for actual outstanding/unconfirmed RPCs, retain genuine failures, and join port closure at the original deadline. A versioned adapter may be needed to preserve the pinned V1 implementation. Do not globally clear `failed`, ignore unexpected port closure, or restore zero/success defaults.

Add regressions using the actual transport class over in-memory ports for clean exit, unexpected closure, pending/unconfirmed requests and callback ordering; keep the abnormal-exit and missing-evidence regressions.

## Independent verification

- **8/8** focused correction tests passed independently.
- **512/512** scoped offline tests passed across **18** explicit files, including the inactive-review and typed-campaign session suites; zero failures or cancellations.
- **17/17** reviewed JavaScript files pass `node --check`.
- **28/28** fault definitions independently detected with the reviewed target sources/tests unchanged. The review adapter redirects output to a new directory, checks each of the **25 JavaScript mutants** with `node --check`, requires the full 31 target tests to load and a test-body failure, excludes import errors/timeouts/unhandled rejections, and retains each output. The remaining **3 native variants are TEXT assertions only**; they do not prove C# syntax, ABI or runtime correctness. Original Antigravity fault evidence was not overwritten.
- All **164** declared latest Codex baseline pins remain exact. REVIEW3 itself still hashes to `1b6d228723a7839c5f34afde883a9176ef02b7c7a73ba409e7614388b45921fe`, and all **114** listed REVIEW3 inputs match their pins.
- The summary-only **209** count has no enumerated member list. Independently selecting the declared current baseline, additional prior inventories and REVIEW3 plus its inputs produces **237 unique paths**, all unchanged; the exact membership and selection provenance are saved. The review therefore does not blindly certify the aggregate 209 number. A naive merge initially encountered one superseded historical journal pin; that historical row and its selected current baseline hash are preserved in the evidence notes.
- Original F1/F4/F5 counterexamples were retried against the corrected source, and are now denied as intended. Additional F2 dishonest-host and F3 marker/file-ID probes are rejected. R2 remains reproducible with the actual transport source despite all these passing tests. R1 is a source-level native lifecycle finding.

Evidence directory: `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-typed-host-codex-rereview-20261206/`.

`counterexamples.json` and `rereview-counterexamples.mjs` contain the offline reproductions. `combined-tests512.txt`, `correction-tests8.txt`, `pin-check-initial.json`, `prior-union.json` and `faults/` contain the independent checks. In-memory fixture variants exist only in the review script; no reviewed implementation or test bytes changed.

## Next assignment and milestone boundary

Antigravity remains implementation owner. Correct **R1/F2** first, then **R2/F4**, add regressions/source-fault coverage, and return a fresh exact source inventory for narrow re-review. Retain the now-closed F1/F3/F5 checks and all failed evidence. Do not reopen completed Stage 8 milestones or rename these engineering corrections as new milestones.

No package acceptance, native compilation/loading/execution, real Worker, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting, measurement, commit or push occurred or is authorized by this report. No physical attempt was consumed. Review-only changes remain uncommitted. M4 is still ACTIVE, Stage 8 INCOMPLETE, historical accuracy 29/9/4 unchanged.
