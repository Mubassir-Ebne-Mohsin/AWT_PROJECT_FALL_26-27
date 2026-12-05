# Stage8: PostgreSQL stability investigation proposal

Date:2026-11-29. Ready for engineering-only approval. No diagnostic implementation or measurement has started.

Packet: calibration/region-lab/postgres-stability-r1.proposed.json

SHA256: 1cec056df593e8dbd200391251bb274abb4e9f195ea59055ba815c1c0496974d

## Purpose

Find whether query timing and checked-out connection lifetime are stable enough across offered load for a single service distribution to be defensible. The v4 shift from17.77ms to approximately15.89–16.90ms is diagnostic motivation, not fitting data. This plan does not select a replacement mean, change a profile or establish a PostgreSQL/OS cause.

## Fixed design

| Factor | Planned value |
| --- | --- |
| Workload | Existing parameterized SELECT pg_sleep($1::double precision), parameter0.01; SELECT1 control |
| Rates |40,80,220 requests/s |
| Repetitions | Three fresh seeds6011/6029/6047 |
| Matrix |18 cells, all query/rate/seed combinations; explicit balanced order in packet |
| Each cell |5s warmup,10s measurement,3s drain |
| Between cells | Fixed5s cooldown |
| Scheduled time |409s (about6min49s), plus setup/teardown;15min total watchdog |
| Database | New marked disposable loopback PostgreSQL cluster, preferred55470; no owner database or .env values |
| Pool | Max2 connections, existing1s idle/1.5s connect/3s query and statement timeouts; new pool/two-client prewarm per cell |

Use a direct parent/isolated-worker/pg-Pool path, without HTTP or a browser. This reduces HTTP/controller confounding but differs from the v4 fixture: it is diagnostic evidence only and cannot replace the required acceptance campaign. All18 arrival plans are frozen before launch. Control and sleep use paired schedules at the same rate/seed. No retries, adaptive rates, longer collection, favorable seed replacement or best-of selection.

## What gets recorded

Keep every offered identity, immutable client outcome and admitted query's terminal/release status. Record queue admission, worker receipt, acquisition request/event/continuation, query start/end, release start/return and parent completion on their declared clocks. Preserve connection identities, creation/removal events, pool counts, chronological samples, errors, memory and cleanup evidence.

The installed pg-pool source emits acquire before the waiting callback resumes. It emits release before all release bookkeeping, which may hand the connection to another pending request before release() returns. Therefore:

- Checkout wait and query elapsed are distinct.
- Query elapsed is client-observed SQL round-trip duration, not pure server processing.
- Acquire-event to release-begin is a lower bound on ownership. Acquire-event to release-return is an upper bound.
- A next acquisition inside the previous release-call interval can be valid. Do not invent exact occupancy or reject that overlap.
- Never use the full worker round trip, which includes queue/acquisition/IPC, as database service demand.

No clocks are subtracted across origins without verified alignment. SQL jobs completing after client timeout stay in the query diagnostic cohort and never become client successes. Admitted query failures or missing spans invalidate that cell; rejected client requests remain accounted separately.

## Prospective decision rules

Require at least200 complete measured-arrival query spans in each cell. Compare80 and220rps with40rps separately for both queries and every repetition. Apply these predeclared screening limits independently to query elapsed and both connection-ownership bounds:

- Mean difference: at most max(5% of baseline,0.5ms).
- Query/ownership p95 difference: at most max(10% of baseline,1ms).
- Publish lag1 correlation globally (min200 samples) and by sufficiently populated connection (min100); absolute correlation above0.2 flags dependence. Constant sequences and insufficient groups are labelled explicitly.

These are diagnostic screening criteria, not changed simulator accuracy gates or confidence intervals. Diagnostic query p95 with200 spans must not be confused with the unchanged simulator requirement of1000 successful client requests. All raw observations, tails, contrasts and flagged cells remain visible.

The result is one of: stationary_candidate_only, stationary_distribution_not_supported or inconclusive. Missing/invalid evidence cannot pass. A candidate only supports a future model investigation; it does not establish independent production timings, determine cause, authorize fitting or close Stage8. No automatic profile/model selection is allowed.

## Limits and isolation

Keep2048MiB free before collection and1536MiB during,4 logical CPUs and readable AC-power/lateness/clock gates from v4. Up to130 admitted database jobs,1000 outstanding client observations,50000 roots/cell,400000 records/cell,192MiB Node old space,64MiB raw evidence/cell and2MiB summary/result. Per-cell watchdog60s; cleanup grace5s. Stop only marked owned workers/cluster if cleanup expires; preserve invalid evidence and never touch user processes. No missing installed PostgreSQL substitution, dependency install or port-conflict fallback.

Freeze exact diagnostic sources/runtime/binary versions and hashes, plans and approval receipts in an exclusive run directory before execution. Every raw/result artifact is hashed. Source changes invalidate the attempt. No implementation or run is authorized by writing the packet.

## Checks performed

Eleven proposal/reference checks pass: complete unique matrix, prior-seed separation, fixed time estimate, inherited resource gates, SQL identities, acquisition/release bounds, synchronous handoff counterexample, inclusive arithmetic and stable/unstable/inconclusive reference decisions. All94 registered v4 source hashes, parent protocol and failed report/measurements-manifest hashes match. These are proposal checks, not verified diagnostic software. Existing engineering suites were not needlessly rerun.

The initial Windows rg wildcard spelling and direct pnpm dependency resolution did not work; file-glob flags and realpath-based package resolution corrected those read-only inspection steps. No files or services were altered by those failures.

## Next sequence

1. Owner approves this exact SHA for engineering only.
2. Implement new private diagnostic modules, span validation, bounded scheduling/cleanup and synthetic tests; preserve current engine and v4 sources.
3. Verify deliberate faults, types/lint/build and attempt provenance.
4. Separately authorize one measured diagnostic attempt with resources available.
5. Review every result before choosing the next model method; then address remaining stochastic/evidence questions and propose the full fresh calibration protocol.

The approved v4 registration.changePolicy requires a new proposal SHA/owner approval for method changes; its execution boundary separates engineering approval from later measurement authorization. No receipt is created by this document. Stage8 remains incomplete and v4 remains FAIL.
