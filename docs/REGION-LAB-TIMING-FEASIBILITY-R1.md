# Timing feasibility r1: exact engineering proposal

2026-11-29. Proposed only. No harness, permission receipt, run registration, physical timing measurement, SQL or acceptance execution has been created.

Packet: calibration/region-lab/timing-feasibility-r1.proposed.json
SHA256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a

## Requested decision

Approve this exact method for engineering only. After implementation, deterministic tests and fault verification, physical execution requires a separate one-attempt authorization with frozen source hashes. Earlier PostgreSQL authorization is consumed and cannot be reused. No paid service, model, OS tweak or user-service change is involved.

## Fixed workload

9 cells: baseline40, monitoring80, messaging220, baseline80, monitoring220, messaging40, baseline220, monitoring40, messaging80rps. Fresh seed9103, identical Poisson root plans across modes per rate; one repetition only. Each cell3s warmup+10s observation+2s drain;2s between cells.151s scheduled, plus bounded setup/cleanup, campaign watchdog300s.

Offline preview roots:40rps519 total/400 observation;80rps1063/816;220rps2819/2145. These are generated arrival plans, not executed observations. SHA-derived arrival formula is fixed in the packet; no reseeding or schedule substitution.

## Modes and observation overhead

All modes have the same two owned workers, common resource monitor, guards, trace recording and aggregate event-loop-utilization readings. Baseline locally settles timer dispatches; monitoring adds parent-side host sampling and worker-memory RPC; messaging adds a fixed64-byte root request/echo through the worker. No SQL, HTTP, service emulation or CPU load loop. Empty echo traffic is not representative database or application demand.

The baseline is not an overhead-free OS timer experiment. Common worker-side host samples and PowerShell child launches may affect the machine in every mode. Dedicated host adapter preserves the old readHost workload while exposing each spawned child and capture interval for cancellation. Old helper/source is unchanged and pinned for comparison; new adapter must be reviewed for semantic parity. Late host sampling or missing fresh data invalidates evidence, never masquerades as current free RAM.

## Immutable gates

2048MiB available before each cell,1536MiB during, minimum4 CPUs, readable AC must remain online. Missing monitoring, stale samples and power-status failures follow exact packet rules. Both full-arrival and observation-cohort dispatch p99 must be <=5ms; maximum<=50ms across all dispatched roots; no early/expired/unsent roots. At least200 observation roots per cell; all actual planned roots retained. No clipping, backdating or successful-client-only cohort.

Additional declared probe-only guard: at most128 rearms per logical dispatch, expiry or end timer chain. Crossing it invalidates instead of looping. It does not modify the approved PostgreSQL method. Raw64MiB/cell,400000records,1000outstanding roots, Node old-space192MiB and exact worker/child/watchdog bounds apply. These are instrumentation and safety limits, not a guarantee of total OS RSS.

Every callback entry and arm delay is recorded separately from the final dispatch instant; all client outcomes immutable; end deadline monotonic; settled timeouts cancelled. Parent/worker time origins remain separate. No monitorEventLoopDelay added to only one mode. Trace overhead is included, never subtracted to improve latency.

## Analysis and stopping

Operational invalidity stops later cells and retains all notExecuted entries. A p99-only miss continues the predeclared matrix for diagnosis; a >50ms dispatch aborts immediately under the inherited safeguard. Operationally valid timing misses yield timing_not_demonstrated. All9 operational/timing passes yield timing_screen_passed_on_this_host_once. Invalid/missing cells yield inconclusive. None marks acceptance, productionCalibrated or Stage8 complete. One fixed-order repetition cannot establish causal attribution, stable performance or deployable capacity.

## Engineering requirements

Separate modules and explicit source allowlist; no modification/activation of old diagnostics or V2 collector. Synthetic tests must cover early dispatch/expiry/end,128-rearm limit, immutable outcomes, timer cancellation, common-monitor freshness and child ownership, delayed/duplicate/foreign echoes, budgets, source drift and watchdog cleanup. A single reproduction runner must generate its entire audit from actual tests. New physical guard defaults closed and checks separate owner authorization before workers, files or child processes. Existing tests and archived evidence preserved.

## Verification performed now

16 proposal-contract checks pass, including5 deliberate incorrect packet variants: physical execution enabled, weakened timing limit, duplicate matrix cell, missing freshness rule and omitted full-cohort gate.10 registered diagnostic source hashes,22 measured artifact hashes and reviewed candidate hashes remain unchanged. No tests/builds/measurements for a physical harness were run because no harness exists. Proposal byte hash and deterministic plan previews are saved in timing-feasibility-r1-proposal-checks.json.

During drafting, cleanup design was corrected before freezing: the old readHost helper does not expose child handles, so an unchanged direct import could not meet owned-child cleanup. The proposal now explicitly declares a separate semantically matched owned adapter. Both cohorts now explicitly retain timing gates; new probe-only rearm guard is declared for owner review, not silently introduced.

Antigravity remains assigned read-only occupied-CPU review; Codex owns this packet and shared status. No occupied-CPU code is edited. All changes local/uncommitted; no commit/push.
