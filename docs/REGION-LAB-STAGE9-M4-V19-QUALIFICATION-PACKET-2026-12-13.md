# V19 qualification packet and exact review

Date: 2026-12-13, Asia/Dhaka.

**Verdict: ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION.** The inactive packet is prepared and reviewed. This closes the present packaging task, not runtime qualification or Stage 9. M4 remains ACTIVE and Stage 9 INCOMPLETE.

## Exact identities

| Item | Frozen identity |
| --- | --- |
| Packet | `3c8aa81c2470ea80c8dcb7edda927cf4d6b5175e787fc8d02fdb059af4a69296` |
| Activation plan | `a8935425a2043a9debc3d8af0205c90fd956710e8a6d356ff2863e9343596496` |
| Run | `s9-m4-workload-v19-20261213-screen1` |
| Source/binary/evidence pins | 370 |
| Legacy child/parent closure | 20 modules |
| V19 parent closure | 20 modules |
| Native shim | `e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f` |

Files are under [s9-m4-workload-v19-20261213](audit/s9-m4-workload-v19-20261213/). The packet is runtime-qualification.proposed.json, the inactive receipt is approval.inactive.json, and the activation plan is activation-plan.proposed.json. approval.active.json, manual-invocation.json, the run directory and attempt ledger are absent. The proposed one-attempt limit is not owner authorization.

## What changed and what stayed fixed

V19 changes the parent persistence/replay implementation. The new packet explicitly pins monitoringPolicy, parentCli and the exact transitive parentRuntimeClosure. Its standalone PowerShell launcher selects the pinned Node executable and V19 CLI, checks hashes, verifies the packet and returns without host queries unless -Execute is supplied. Execution also requires a separately activated matching receipt. There is exactly one measure invocation, exclusive manual-invocation marker creation, no retry, and a saved-run verification after successful collection. No parent heap flag, process/Worker topology, native compilation or binary replacement was introduced.

The compatible proposal/receipt envelope, child command protocol and native profiles remain V18/V8. This is deliberately a new parent-tooling registration, not a new simulator model. Both import closures happen to contain 20 files; their equal counts do not imply identical membership. All 14 profile run IDs/nonces and authority paths are fresh; all other native profile fields match the previous registration.

The cells, rules, limits, native policy, Node/shim/power identities and checked serial budget were compared in full against the preserved V18 screen2 packet. They are unchanged:

- 14 serial cells, three signed overhead pairs; fail-fast collection without resumption or splicing.
- At least 2,048 MiB available RAM, four CPUs and AC power. No low-memory qualification profile is inferred from the diagnostic.
- Resource coverage maximum gap 1,000 ms; power coverage maximum gap 2,000 ms; power helper maximum duration 1,000 ms.
- Generator p99 <= 5 ms and maximum <= 50 ms; signed paired overhead gates 2 ms / 1 ms.
- Native Job memory 256 MiB, at most 32 processes, kill-on-close, no breakaway or inherited Job handle.
- Existing per-case setup, execution, drain, heartbeat, cleanup and durability cutoffs; serial cell budget 408,000 ms and checked campaign budget 450,000 ms.
- Original per-file 16 MiB and total 256 MiB artifact budgets. V19 additionally fails closed at 128 store files and JSON depth 256.

Post-cell power evidence remains after terminal durability, raw replay and full case persistence. Case windows and actual observation timestamps are unchanged. Genuine stalls, pressure, lost power and durability errors still invalidate the screen. No historical failed screen is reclassified.

## Verification evidence

The final single serial invocation passed **87/87 tests across six files**: 49 unchanged V19 correction tests plus 38 new registration tests. The new tests include **30 exact packet mutation rejections** for gates, timing, native containment, ordering, closure, authority, workload, retries and premature acceptance. The prior correction's 12 deliberate source-fault detections remain pinned evidence; they were not rerun or counted as new tests. All 16 V19/package ESM files passed syntax checks. The PowerShell launcher parsed and its review-only path passed without host sampling, native workload execution, activation or attempt creation.

The full injected 14-cell retention run includes cooperative replay and 1,500 ms terminal plus 1,500 ms case fsync delays at the registered fixture target. It passed raw replay, host coverage, ordering, closure and monitoring-journal validation. It retained 47 files totaling **54,331,017 bytes**, maximum file **3,733,326 bytes**, including a **10,781-byte** monitoring journal. Virtual elapsed time was 251,104 ms. Maximum virtual resource gap was 100 ms and power gap 1,000 ms. The larger new registration plus explicit metadata allowances gives a modeled output envelope of **56,774,686 bytes**, below the unchanged total budget.

This is injected/static evidence. It does not establish a physical peak, a hard RSS bound, a guaranteed scheduling/latency result or a guaranteed I/O completion time. Async OS I/O can still stall; the run cannot qualify without successful durability and joins. Individual CPU/GC operations can still produce real gaps. Parent OS containment and the remaining production reliability gates stay open under M6. The retained-memory and cadence calculations are not reasons to weaken eligibility or accuracy thresholds.

Exact review separately recomputed both closure memberships, packet/plan/receipt hashes, all 370 pins, the 12 V19 source baseline hashes, all 346 prior packet pins, and all 67 saved failed-screen evidence hashes. The absent-authority loader and wrong-receipt-path checks reject before any attempt. This was a solo Codex source/package review; no second reviewer or subagent was used. See exact-review.json, package-verification.json, tests-final.log, syntax.json, retention.json and standalone-review-only.log.

## Initial draft correction retained

The first new registration test invocation passed 37/38. Its only failure was my incorrect assumption that the new parent import count must be greater than 20. Exact enumeration found 20; the assertion now checks exactly 20 and explicit parent CLI membership. No qualification gate changed. The initial inactive packet, plan, receipt, metadata, test source and review-only log are preserved in initial-draft/, with the original failure in initial-tests.log. A corrected inactive draft was then frozen to the hashes above. Neither draft was activated; this was not a retry of a physical attempt.

## Next authorization checkpoint

No execution has been authorized by the present preparation/review request. No active receipt, physical run, host preflight, native build, OS/app change, commit or push occurred. All work remains uncommitted and the task claim is released.

If the owner chooses to run this exact packet, the separate authorization statement is:

> I authorize activation of the reviewed V19 receipt/registration and exactly one 14-cell runtime/load qualification screen for packet `3c8aa81c2470ea80c8dcb7edda927cf4d6b5175e787fc8d02fdb059af4a69296`, run `s9-m4-workload-v19-20261213-screen1`, using activation plan `a8935425a2043a9debc3d8af0205c90fd956710e8a6d356ff2863e9343596496`. I approve the unchanged qualification rules. No rebuild, automatic retry, gate changes, resumption, evidence splicing or broader numerical acceptance campaign. I understand the attempt is consumed before embedded host checks, including if those checks fail.

Only after that authorization should the matching receipt be activated and reverified. The owner can then use the prepared standalone PowerShell launcher with Codex and unused apps closed, AC connected and adequate RAM. Do not reuse any consumed V18 launcher/receipt or rerun a failed attempt. Qualifying the runtime/load screen would still leave controlled numerical acceptance, real-backend workflows and M5–M7 release gates open.
