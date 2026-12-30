# Region Lab Stage8 — measured calibration and registered acceptance

**Attempt consumed — 2026-11-29:** The v4 campaign completed all112 cells with valid collections but overall FAIL (29 pass/9 fail/4 inconclusive individual heldout comparisons). Do not rerun the historical launcher instructions below. See [measured result](REGION-LAB-V4-RESULT.md). Stage8 accuracy acceptance remains incomplete; diagnosis and fresh authorization are required before another attempt.

**Execution update — 2026-11-29:** One fresh v4 measured attempt is now authorized and unused. RAM preflight refuses (521MiB available;2048MiB required); no registration, services or traffic started. See [standalone readiness and command](REGION-LAB-V4-RUN-READINESS.md). Earlier engineering-only deferral statements below describe the prior verification checkpoint.

**Current status — 2026-11-29:** Exact v4 engineering approved and verified with244 tooling checks. Bounded transport, fitting/campaign/analysis/CLI integration and deferred launcher are implemented; measurements remain deferred and no v4 run exists. See [v4 integration evidence](REGION-LAB-V4-INTEGRATION.md). Earlier proposal-only and v3 execution statements below are historical.

**Execution update — 2026-11-29:** One fresh v3 measured attempt is now authorized and unused. Preflight refuses on memory (630MiB available;2048MiB required). No registration, services or measurement traffic started. See [run readiness](REGION-LAB-V3-RUN-READINESS.md) for the standalone command and receipt-history explanation. Earlier deferred statements below describe the integration checkpoint.

**Current status — 2026-11-29:** V3 integration verified:204 tooling and135 unchanged numerical tests pass; build/types/lint passed. Corrected exact protocol approved; measurement execution deferred. See [v3 integration](REGION-LAB-V3-INTEGRATION.md) for active files, guard sequence, limitations and next authorization. The v2 measured campaign remains FAIL; Stage8 acceptance is incomplete. The original dated v1 plan below is retained as history, not the current execution receipt.

Date: 2026-11-28. Status: exact protocol approved; tooling verified locally; measurement execution subsequently authorized, but fitting and acceptance remain unrun because the host has insufficient available RAM. Stage7 code/evidence was pushed at f22701d. This stage does not authorize deployment or a Stage9 release claim.

## Approved frozen protocol

Machine-readable proposal: calibration/region-lab/protocol.proposed.json. SHA256: 26cd4e9bc306e2450415ff4c83670c7c040a9219f55d2d806795946c3e96dbb2. The owner approved this exact digest. approval.json preserves the original deferral and now records measurementExecution=explicitly_authorized from the owner's subsequent resumption. Resource gates remain mandatory.

Seven measured controlled families: single CPU service, two replicas, genuine PostgreSQL connection pool, prewarmed cache hits/misses, finite asynchronous queue/workers, local external-provider token bucket, and application-proxy-delayed failure/detection/switch/recovery. Each has a separate fitting load and two held-out loads; held-out seeds101/202/303 (three repetitions) are disjoint from fit seed11. All actual service demand samples and source/profile hashes freeze before held-out execution; no post-result refitting. The approved matrix is104 cells:8 fitting exposures,42 held-out cells and54 short saturation cells. Allow roughly50 minutes plus startup, physical drain and analysis; acceptance is sequential.

Approved pass limits: completed-within-window throughput10%; p50 max(15%,1ms); p95 max(20%,2ms); error ratio max(20% relative,1 percentage point absolute); bracketed saturation15%; phase durations max(5%,50ms). p95 requires1000 successful observations, p99 requires10000 and is descriptive. Each valid held-out repetition must pass; missing/invalid/under-sampled data is inconclusive, and any valid failed case fails the report. Saturation must have actual lower/upper observed rungs; no invented interpolation. All failures stay in the report.

Every request retains its scheduled arrival, actual send, terminal outcome/time and root identity. Open-loop issuance and scheduled-time latency avoid load-generator omission. Measured-arrival-cohort completions inside the window and drained cohort counts are separate; drained cohort throughput is not a capacity estimate. Warmup10s, measured30s, deadline1s, drain3s. Short saturation warmup5s/test10s. Latency is successful-only and always accompanied by the complete error/timeout fraction.

## Validity and execution gates

Before fitting/acceptance: explicit owner approval of the frozen SHA, unchanged sources, no fit/heldout overlap, at least2048MiB available RAM and4 logical CPUs. During each run require1536MiB available, p99 scheduled-send lateness<=5ms, maximum<=50ms, no outstanding/request loss or unresolved roots, bounded backlog, controlled fixture-begin handshake<=10ms and AC power where readable. Record machine/runtime, CPU/memory/timers and every invalid run. No selecting the best repetition or automatically rerunning a failed result. Ordinary paging counts remain diagnostic; the old calibration discovered that a page counter alone is not a stall detector.

Only task-owned loopback fixture processes and a separately initialized PostgreSQL cluster may be used. No owner services/data/environment values, live provider calls, cloud provisioning, arbitrary benchmark targets or new paid dependencies. Docker is currently stopped; the protocol uses installed Node/PostgreSQL and clearly labels application-level proxy delay rather than Linux packet-level network emulation. If required resources cannot be established, the corresponding measurement gate remains pending.

## Provenance and limits

A real measured toy/controlled fixture is evidence for that fixture and workload only. It does not validate all12 production component types, general hardware specifications, cloud regions, public-provider quotas, packet-level bandwidth, production failover or the whole hosting stack. Existing reference profiles remain uncalibrated; no automatic measured-profile registry promotion. Legacy calibration/data is not fitting/heldout data for Region Lab and is not overwritten. Stage9 release/security/OS-memory acceptance remains separate.

Primary methodological references: [wrk2 scheduled-time latency](https://github.com/giltene/wrk2), [Node performance APIs](https://nodejs.org/api/perf_hooks.html), [netem capabilities and timer limits](https://man7.org/linux/man-pages/man8/tc-netem.8.html). These explain instrumentation choices, not empirical evidence for this application.

## Protocol corrections incorporated before approval

The saturation grid is fixed at0.7/0.8/0.9/1.0/1.1/1.2 of one shared nominal reference, rather than the coarse initial grid. Compare worst/best feasible relative discrepancies over observed positive adjacent threshold intervals; overlap alone cannot prove accuracy. A separate healthy fallback fit supplies>=200 samples without borrowing validation data. CV fitting bounds, comparison denominators, inclusive equality, exact cohort/window estimand, missing monitoring, immutable source/approval artifacts and physical health-probe evidence are specified in the JSON. The resulting exact protocol was approved; no fitting or acceptance campaign has run.

## Tooling verification and remaining work

On 2026-11-28, 91 lightweight correctness checks pass across analysis, collector, frozen protocol, numerical adapter, CLI and isolated fixture lifecycle. Two deliberate test-only faults fail as expected; restored checks pass. These use synthetic vectors and short local smoke fixtures, not registered calibration exposures. Three authorized subagents supplied analysis, fixture implementation and independent static review. Formatting initially broke a whitespace-sensitive mutation target; its formatting-tolerant correction preserves both fault assertions, with initial failure retained.

Actual PostgreSQL campaign startup/cleanup, hardware timing, complete fitting-path capture under sustained traffic, all held-out repetitions, saturation brackets and physical outage phases remain unverified on the target host. Tooling tests do not establish numerical accuracy or production readiness. No application engine, reference profile or legacy measured dataset was changed. No owner services/migration/deployment, commit or push occurred.

See calibration/region-lab/README.md for commands and the measurement-resumption procedure. Evidence is under docs/audit/region-lab-calibration-2026-11-28/. Stage 8 remains partial until the separately authorized measured campaign has valid retained evidence and its report is reviewed.

## Local continuation under memory pressure — 2026-11-28

Owner requested continued local work and cannot free additional RAM. Sequential correctness verification with192MiB per-Node V8 heap passes93 checks. These are short smoke/synthetic checks, not the104-cell measurements. The CLI now distinguishes authorization, unmet prerequisites and not-yet-run acceptance; it no longer incorrectly reports an owner deferral. Deferred-owner tests use isolated receipt fixtures, and an additional authorized-memory test confirms no registration, fixture or database startup. Two deliberate faults are caught and restored checks pass. Latest host state is retained in low-memory-preflight.json. No build, fitting exposure or campaign was started. The approved2048MiB pre-run/1536MiB during-run limits remain unchanged; Stage8 remains partial.
