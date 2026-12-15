# Region Lab S9-M4 — supervision, host/resource checks and lifecycle projection

2026-12-10 (Asia/Dhaka). Solo implementation and author verification. All work remains uncommitted.

**M4 ACTIVE; Stage 9 INCOMPLETE. Execution packet BLOCKED.** This source/offline integration does not establish physical accuracy or readiness to execute. No physical host preflight, live HTTP listener/request, power query, native compilation/execution, PostgreSQL, real workload Worker, fitting, physical receipt activation, commit or push occurred. Tests use fake host/process/HTTP dependencies and manual clocks. The previously frozen Stage 8 controlled evidence and `productionCalibrated:false` remain unchanged.

## Implemented integration

| New module | Behavior |
|---|---|
| `campaign-supervisor.mjs` | Separate control clock, fixed acquisition/run/absolute cutoffs, one provider acquisition, published ownership, host checks before acquisition and at completion, cancellation on invalid host samples, bounded normal stop with reserved emergency time, joined workload/host accounting and explicit persistence failure. Unverified or conflicting ownership cannot release capacity. |
| `host-resource-monitor.mjs` | Continuous, bounded single-flight samples; RAM/CPU/AC/RSS/process-identity/provenance checks; sample timeout and gap checks; latched invalidity that recovery cannot erase. Stop attempts probe cleanup even if timer cancellation fails and retains unclosed accounting. |
| `system-host-probe.mjs` | Private-permit-gated Windows power-query source with fixed PowerShell command, hidden/no-shell direct child, executable hash, 1 KiB output cap, 1.2s child timeout, child ownership and close joining. Reads Node process RSS and host memory/CPU only when the gated physical source is invoked. Offline tests inject all system I/O. |
| `lifecycle-projection.mjs` | Independent raw-journal projection of pool, breaker, retry, scaling and DNS counters, original-root measurement inclusion, transition-window clipping, warmup carry, stale-answer semantics, exact model field binding and explicit incomplete coverage. Unknown/malformed events and missing model fields reject. |
| `supervised-live-cell.mjs` | Connects the consumed private permit, exact mapping/prediction, independent control/workload clocks, system probe/monitor, live provider, asynchronous root capture, reference evidence and exclusive byte-bounded/raw-hashed persistence. Requires exact source closure, configuration and binary pins. Has no launcher or activation CLI. |

Six additive test files include the actual all-five source integration. The integration drives all 1,000 planned roots through the independent reference and asynchronous capture, joins host/workload cleanup and preserves the numerical counter failure; it never converts that failure into qualification.

Host policy is a **prospective Stage 9 source declaration**, not an activated execution registration: minimum 2,048 MiB available RAM; four logical CPUs; verified AC; collector-process RSS at most 256 MiB; 1,000ms sample interval, 1,500ms sample timeout and 2,500ms maximum sample gap. Acquisition is bounded to 5,000ms; cleanup to 5,000ms with at most 1,000ms normal-stop time. The exact packet must register these values and the observer binary/instrumentation before owner authorization. No existing Stage 8 limit or approved receipt was changed.

These monitors detect resource violations; they do not impose OS memory/process containment. The control clock remains in the Node event loop and cannot preempt a blocked event loop. A qualified external watchdog/containment and emergency descendant-closure path remain required before any physical execution package can be accepted. Power-probe overhead, real Windows assembly/binary behavior and timer/HTTP behavior have not been qualified on hardware.

## Numerical blockers found by the new checks

Source tests can pass while correctly detecting a real numerical mismatch. The seven-family ideal-clock diagnosis is retained separately from the test report. Its counters use exact equality (with only floating-point epsilon), as an offline diagnostic; these are not newly approved measured acceptance thresholds.

**Three families have counter disagreements:**

- `dns-no-fallback` and `dns-fallback`: authoritative changes are reference **2**, model **4**. Source inspection shows the model maintains an answer per origin/operation routing rule, including the unused EU-origin rule; the reference has one published authoritative answer. This is an actual scope mismatch. The observed counter was not multiplied or relabelled to conceal it.
- `all-five`: breaker rejected-open calls are **320 vs 324**; retry requested **519 vs 534**, granted **184 vs 192**, suppressed by budget **335 vs 342**, suppressed by policy **489 vs 482**; DNS resolutions **1,184 vs 1,192**, hits **1,182 vs 1,190**, and authoritative changes **2 vs 4**. The retry/breaker sequencing cause is not yet isolated. Matching aggregate root successes does not resolve these differences.

The other four families have no disagreement in the projected counter subset. They still remain **inconclusive** because coverage is explicitly incomplete. Pool occupancy/distributions/peaks/boundary states/evictions, retry token extrema/end balance and derived amplification, controller extrema/boundary populations, per-cohort DNS detail and exact bounded timelines still require projection and qualification. Missing fields are never defaulted to zero or accepted by averaging.

Initial and final numerical diagnosis JSON/logs are preserved. None of the prior 34 sources/tests was changed to remove the failures. The exact sample floor and historical numerical gates remain intact.

## Verification and limitations

Full source/offline suite **165/165 across 20 test files**; **45/45 ESM syntax checks**; **20/20 syntax-valid assertion-detected source faults** after a passing baseline. All **34/34 previous source/test pins**, **315/315 model/runtime pins** and the frozen **17-source Stage 8 protocol** verify unchanged. The independent ideal-counter diagnosis has **127 comparisons: 117 match and 10 fail**, across the three families listed above; all seven remain unqualified because full coverage is incomplete. Source-test success is not numerical acceptance.

The strict source-fault run starts from a passing baseline, requires syntax-valid mutants, and counts a fault detected only when the resulting failures are assertions. Covered faults include preflight bypass, unverified cleanup, ownership conflict, deadline extension, lost persistence errors, lowered resource gates, unknown AC, ignored sampling gaps/latches, warmup contamination, retry-policy count confusion, stale-answer confusion, inclusive end boundaries, incomplete coverage declared passing, missing counters defaulted to zero, widened power output and removed execution binding.

The new physical entry's unapproved-call denial and prospective declaration are tested offline. Its authorized native/system execution path and artifact persistence on the real execution host are not hardware-qualified. Fake process accounting is not OS proof. Physical collection and acceptance remain false in all saved checkpoint claims.

## Next work before final packet review

1. Correct the independent reference's per-origin DNS control-plane scope in a new version and isolate the all-five retry/breaker lifecycle divergence with causal event evidence. Preserve these failing fixtures and results.
2. Finish full lifecycle coverage and sufficient-sample matrix registration, including warmup/end/drain conventions and timeline budgets; then pass all required offline numerical checks.
3. Complete/qualify external execution containment/watchdog, descendant cleanup, actual power/runtime/HTTP observer behavior and complete binary/configuration provenance. Source monitoring is not proof of hardware enforcement.
4. Only after those gates: assemble the exact inactive execution packet, matrix/repetitions/budget, receipt/ledger/PowerShell launcher, review it and seek separate owner authorization. No automatic retry or lower resource requirement.

M4 real-backend workflow acceptance, M5 measured performance/full accessibility, M6 security/reliability/OS enforcement and M7 production rehearsal/release remain under the unchanged seven-milestone ledger.

Audit: [verification](audit/region-lab-stage9-m4-supervision-20261210/verification.json), [numerical diagnosis](audit/region-lab-stage9-m4-supervision-20261210/m4-lifecycle-diagnosis-final.json), [fault checks](audit/region-lab-stage9-m4-supervision-20261210/fault-results-final.json). Inactive source-review packet SHA-256: `9522509859c52a00bb2909f1a87b7767edbea2695f4e05eb5ba6a4c4ca1600bb`.
