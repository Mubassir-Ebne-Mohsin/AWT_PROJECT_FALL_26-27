# Exact V3 INV-03 packet review — 2026-12-13

**Verdict: CHANGES_REQUIRED. Original R1–R5 corrections accepted source-only; two additional launcher gaps block execution authorization.**

Exact packet SHA-256: d207c4bbc65f5597c8de995d4c8a6db02769dfb18be4489b1cdf9d75d0c1e7e6. All 465 registered pins and four frozen baseline protocol hashes remain intact. Inactive receipt/registration unchanged; no active receipt, consumed marker or qualification run exists. Solo review, no subagents. No implementation/test edits, compiler/Worker workload, Docker/PG/Redis/native preflight, physical qualification, commit or push occurred. Audit artifacts/shared docs are uncommitted.

## Corrections verified

R1 empty argv is preserved by actual PowerShell 5.1 serialization. R2 Docker teardown enters a single fixed cleanup deadline, rejects expired cleanup and preserves the original workload cutoff in that helper. R3 exclusive BOM-free writes interoperate with the exact Node handshake readers. R4 actual backend comparison/foundation remains unchanged; different DNS policy is an allowed policy experiment with comparable=false and null deltas, while matching foundation/seed remains comparable. R5 intended identity is recorded before create; ambiguous absence, unavailable daemon inventory, foreign label and replaced immutable identity remain unresolved rather than verified zero. These five source corrections are not being reopened.

Offline rerun: 25/25 Node readiness/launcher tests PASS, including 15 protocol mutations and four injected launcher faults; the PS5 baseline records 37 behavioral checks. Prior 27-test/four-suite backend and TypeScript evidence is retained by the corrected packet. This review did not rerun physical E2E or a simulation. Remaining gaps are in the host compiler/Jest lifecycle beyond those five focused regressions.

## V3-R6 — P1: compilation can exceed the original invocation deadline

Location: Run-M6BackendAndContainment.ps1:151–156. The launcher starts compilation without checking remaining invocation time and then waits a fixed 240000 ms. It checks the 900-second invocation deadline only after that wait returns. Near the original cutoff, a compiler may therefore continue for almost another four minutes; Docker helper deadline enforcement does not cover this path.

The exact source block, evaluated with a fake process, requested 240000 ms while only approximately 4815 ms remained. No real wait or compiler occurred. A subsequent deadline error detects lateness but does not enforce the registered cutoff.

Required correction: refuse launch at an expired cutoff and cap the wait to the smaller of its phase limit and remaining original budget. Expiration must initiate owned-tree cleanup within the separate fixed cleanup allowance, granting no extra workload time. Add near-deadline, zero-budget and slow-compiler regressions. Do not change the 900-second registered budget to accommodate the omission.

## V3-R7 — P1: host process descendants are not owned or verified during cleanup

Locations: Run-M6BackendAndContainment.ps1:134,154; compile-isolated-dist.mjs:5. Compiler timeout calls the wrapper's parameterless Kill and waits only for that process. The wrapper launches tsc using execFileSync without its own timeout/owned-tree boundary. Terminating that wrapper does not establish termination of tsc. Run-Jest similarly kills only the Jest process on failure/deadline even though E2E cases fork real workers, including a spin fixture. Linux Phase C containment does not contain these Windows host processes.

The final teardown inventories containers and listening ports, not host process descendants. In the injected process-tree model, the wrapper is killed while its compiler descendant remains alive, yet the exact finally body records zero containers and ownershipReconciled=true. This is an offline counterexample to the claimed complete cleanup accounting; it is not a physical orphan observation.

Microsoft documents that parameterless Process.Kill targets the associated process; descendant-tree termination is a separate operation: [Process.Kill](https://learn.microsoft.com/en-us/dotnet/api/system.diagnostics.process.kill?view=netframework-4.8.1). Do not infer subtree cleanup from wrapper ExitCode/WaitForExit alone.

Required correction: bound and own the host process trees, including failure/interruption cleanup, and verify descendant exit before recording successful teardown. Reuse an already reviewed containment mechanism where feasible or remove runtime compilation by prospectively freezing its output; either approach must also address Jest's forked children. Never kill by broad image name or unverified PID. Unknown cleanup must remain incomplete. Add fake-tree regressions for compiler and Jest timeout and parent interruption before preparing a fresh inactive packet.

## Evidence and disposition

Audit: docs/audit/s9-m6-inv03-v3-review-20261213/

- pins.log: exact packet/source/baseline verification.
- regressions.log: 25/25 fresh offline tests, including PS5 baseline/fault checks.
- compiler-probes.ps1 / compiler-probes.json: exact compiler and finally source blocks with injected processes, containers and port queries; no real children or services started.
- Review probe initial/intermediate scripts are retained. The initial harness needed explicit path binding inside Invoke-Expression, then statement-body extraction to execute rather than return the finally block; corrected evidence is the final JSON. Registered code was never altered.
- review-summary.json: original-finding closures, remaining blockers and inactive attempt state.

Next: correct V3-R6/V3-R7, add behavioral coverage and freeze a fresh inactive packet for narrow re-review. Do not activate V3 or request execution authorization yet. Stage 8 remains COMPLETE; M4-G2/M6 remain OPEN; Stage 9 remains INCOMPLETE. Planned INV-03/04/05 plus MAN-01 remain the same; review findings are source-preparation tasks, not additional physical runs.
