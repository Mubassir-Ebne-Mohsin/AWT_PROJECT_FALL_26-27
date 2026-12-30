# Timing r1: injected owned host sampler checkpoint

2026-11-30. Second sequential engineering task under exact approved packet d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a. Synthetic injected adapter and tests only; native process containment is NOT implemented or physically verified.

## Implemented

New timing-r1-host-sampler.mjs provides an engineering-only injected adapter. Default/physical mode refuses before memory/process/timer side effects. Dependencies supply memory snapshots and an owned query scope; the module imports no child_process, OS, worker or native measurement API. Factory contract requires a unique scope identity, PID, whole-tree containment promise, completion, owned-tree termination and exit proof. Native implementation must independently establish those promises; synthetic flags do not prove OS containment.

The fixed command matches old readHost's Windows PowerShell workload and is hidden, shell-free, output-limited1024bytes and timeout-bounded5000ms. Memory capture precedes async power completion; returned observations older than2000ms are invalid, with equality2000ms accepted.2048MiB preflight/1536MiB during and4CPU gates unchanged. True/false/null power is retained; readable preflight AC becoming unknown invalidates. Non-Windows power remains explicitly unverified and creates no Windows query.

One read active per sampler; overlapping/skipped ticks and duplicates cannot be silently replaced. Output failures are latched even against synchronous completion races; unexpected streams, nonzero exit, timeouts and memory failures cannot become successful unknown-power samples. Settled samples are snapshots; late output is a separate lifecycle fault. Whole-cell validator must consume sampler faults, not just close.cleanupComplete.

Cleanup invokes only methods on the scope returned by the factory, never arbitrary PID/global process-name kill. Descendants remaining after root exit require owned-tree termination and invalidate the sample. Unkillable, unresolved or malformed scopes remain incomplete. Unverified factory returns/throws are quarantined rather than guessed safe. Closing an active sampler aborts only its own work. Every cleanup continuation is checked against its immutable5s deadline, preventing new termination actions when late exit proof arrives.

## Verification

34 tests pass:16 unchanged timer/core tests plus18 new sampler tests. Six targeted in-memory faults fail with intended AssertionError: accepting stale memory, allowing overlaps, skipping owned timeout termination, dropping output cap, allowing late cleanup continuation and removing physical-mode refusal. New module/test syntax and scoped lint clean.10 registered source/22 measured artifact hashes and all prior reviewed/core candidate hashes unchanged. Existing tests/source, receipts, packet, profile and evidence untouched. Antigravity's reserved CPU implementation files untouched.

Initial failures retained in audit: new late-proof test reproduced one extra termination after cleanup deadline (1 != 0), corrected with continuation guards and same assertion; first PowerShell replacement had a parser error before editing; audit runner's CommonJS module variable collision and lint-string rename were corrected before final green run. No production gate or test weakened.

Audit: docs/audit/region-lab-calibration-2026-11-28/timing-r1-host-sampler-checks.json. Reproduce from repository: node docs/audit/region-lab-calibration-2026-11-28/check-timing-r1-host-sampler.cjs <absolute-repo> <new-absolute-output-json>. Output writes exclusively; do not overwrite historical audit. Runner generates full result without manual success fields.

## Remaining approved engineering

- Native owned process-tree containment backend: explicit handle/descendant ownership, fixed command/scrubbed environment and safe bounded termination/exit proof. Native wrapper must not infer ownership from a PID alone. Keep physical authorization gate closed.
- Resource/echo worker and control RPC integration; common monitoring schedule/freshness across clock coordinates and identical observer cost in all modes.
- Whole-cell lifecycle/resource/timer/root validation including missed samples, unresolved RPC and final raw byte budget.
- Exclusive source-pinned campaign registration/consumption ledger, CLI and final synthetic/fault/integration checks. Physical measurement requires separate authorization after reviewed evidence.

No actual memory/power measurement, PowerShell child, Node worker, SQL, physical probe, OS/service changes, commit or push occurred. All changes local/uncommitted. Sampler contract completion does not mean the full probe is ready; Stage8 remains incomplete.
