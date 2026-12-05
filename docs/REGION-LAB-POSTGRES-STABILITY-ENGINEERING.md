# PostgreSQL stability diagnostic: engineering checkpoint

2026-11-29. Exact postgres-stability-r1 packet approved for engineering only. Implementation proceeded sequentially without subagents.

## Implemented

- lib/pg-stability-core.mjs: exact packet/plan binding, fixed paired Poisson schedules, resource/authorization gates, acquisition/query/release evidence validation, cohort statistics, chronological lag1 correlation, all-case contrasts and three-way diagnostic classification.
- lib/pg-stability-pool.mjs and pg-stability-worker.mjs: bounded130-job admission, distinct two-client prewarm, fixed SQL, acquisition event/continuation identities, release bounds, per-generation connection records, immutable query outcomes and a worker entry that refuses engineering-only measurement authorization before creating a Pool.
- lib/pg-stability-collector.mjs: parent open-loop scheduler, immutable client terminals with separate late SQL records, memory/clock/lateness/byte limits, cell/global abort propagation and bounded worker cleanup.
- lib/pg-stability-native.mjs: guarded disposable PostgreSQL55470/sf_pgdiag_r1 adapter, exact ownership marker/path checks, runtime/source fingerprints, AC/memory checks and bounded owned-only shutdown.
- lib/pg-stability-campaign.mjs: exclusive registration and plan/raw/result manifests, one measured-attempt ledger only after separate authorization, exact18-cell ordering/cooldowns, source drift detection, explicit not-executed entries and cleanup evidence. Malformed raw stays indexed; missing source files leave a saved inconclusive report.
- postgres-stability.mjs: standalone help/preflight/hash-verification/guarded-measure commands with a192MiB collector heap cap and scrubbed relaunch environment.

All paths above are under calibration/region-lab. Existing v4, occupied-CPU, hosted API and user services remain unchanged. The acquisition-to-release interval is reported as lower/upper ownership bounds; synchronous handoff within the release call is valid. No precise server CPU demand or exact pool occupancy is inferred from those bounds.

## Verification

25 focused tests pass.24 use synthetic SQL/clock/resource/cluster fixtures; one real Node worker guard test refuses authorization before constructing a live Pool. Eight deliberate faults were caught in disposable copies: wrong query boundary, incorrect release overlap rule, success-only SQL cohort, missing-evidence pass, authorization bypass, timeout overwrite, source drift and saved-hash bypass. Actual implementation files were not mutated for faults.

All10 new JavaScript files pass syntax/import execution and scoped lint checks. No new package or transpiled backend build is needed for these ESM tools. Full old suites were not needlessly repeated. All94 registered v4 source hashes and323 artifact hashes verified unchanged, along with old report/measurements and exact approved packet. Existing numerical accuracy gates remain intact.

The compiled/live native database path is NOT verified by these synthetic tests. No real PostgreSQL cluster, SQL workload, hardware timing measurement, profile fitting or prediction replay occurred. The saved synthetic campaign is labelled synthetic and cannot be submitted as measured evidence.

## Run commands and permission boundary

From STRESSFORGE root:

    node --max-old-space-size=192 --test --test-concurrency=1 calibration/region-lab/test/pg-stability.test.mjs calibration/region-lab/test/pg-stability-campaign.test.mjs
    node calibration/region-lab/postgres-stability.mjs --preflight
    node calibration/region-lab/postgres-stability.mjs --verify <saved-diagnostic-directory>

The measured command is implemented but must not run until the separate measurement receipt is authorized:

    node calibration/region-lab/postgres-stability.mjs --measure pg-stability-<unique-run-id>

The current engineering receipt remains measurementExecution=deferred_by_owner and attemptsAuthorized=0. Actual CLI preflight refused with no run directory created. It also reported insufficient free RAM; the unchanged2048MiB pre-cell/1536MiB during-run requirements remain binding. No owner apps were stopped to make room.

The fixed diagnostic schedules409s (about6min49s), plus bounded setup/cleanup; it is not the full simulator acceptance campaign. One18-cell attempt needs separate owner authorization after engineering review, an otherwise quiet plugged-in machine and passing resource gates. A consumed attempt cannot rerun automatically or pick replacement cells.

## Evidence and next step

Audit folder: docs/audit/region-lab-calibration-2026-11-28/. Files: pg-stability-engineering-checks.json, pg-stability-source-candidate.json, pg-stability-fault-checks.json, pg-stability-cli-checks.json and replay helpers. Source candidate SHA256: 00c12eeefe0644653744da56b3f17d680fff821158941bad327655d9b44f46fe.

The next step is a separately authorized measured diagnostic when resource gates pass. Its real results must determine whether a single stationary PostgreSQL distribution is supported, unsupported or inconclusive; no replacement mean or model is selected in advance. Stochastic cache/routing behavior, latency sufficiency, saturation resolution, fresh full calibration and final acceptance remain later work. Stage8 remains incomplete; v4 stays FAIL. All changes local/uncommitted, no push.
