# PG-CPU1 physical clock and resource bridge contract — 2026-12-04

Status: source-only candidate. M4 ACTIVE; Stage 8 INCOMPLETE. This document does not approve a physical method, activate a receipt, or qualify a machine. Existing approved packets, limits and rejected evidence retain their meanings.

## Clock domains and units

Every parent, SQL worker, sampler and native helper has a distinct clock-domain identity, generation and local origin. Use `process.hrtime.bigint()` and subtract the origin as BigInt before converting the bounded difference to milliseconds. Node documents its arbitrary origin, unrelated to wall time: [process.hrtime.bigint](https://nodejs.org/api/process.html#processhrtimebigint). This API choice does not prove hardware accuracy or resolution. Exact runtime, source and binary provenance and source-level conformance remain prerequisites for a physical packet.

Local deltas must be finite, nonnegative, ordered and within the declared range (at most 1e9 ms). Worker queue, lease and SQL spans use one worker domain. Parent response, timeout and cleanup enforcement use one parent domain. Wall-clock dates and `performance.timeOrigin` are not enforcement clocks. Node's [performance.now](https://nodejs.org/api/perf_hooks.html#performancenow) is process-relative; this candidate does not translate its values between processes.

No cross-domain subtraction, midpoint offset estimate, equal-rate assumption or inferred drift bound is accepted. The previous `pgcpu1-clock-v1` constant-offset model remains a synthetic test model, unchanged. This physical candidate is a separate versioned contract.

## Causal captures and monitoring

A parent request-send timestamp and matching parent reply-receive timestamp bound a remote capture. The remote handler must report receive, capture and send timestamps in its own domain, in that order. The parent interval is retained in full; it is not a point estimate. Run, generation, request, role, scope and binary identity must match. Sequences must advance exactly and remote send timestamps must not regress.

Resource samples preserve their full parent intervals. Each interval is at most 2000 ms wide. The worst possible gap, next upper bound minus previous lower bound, must be at most 2000 ms. A pre-exposure capture must be definitely before exposure; a post-exposure capture definitely after it, each within the same conservative gap allowance. Missing or ambiguous coverage is inconclusive. A scheduler and full exposure collector are not implemented by these pure validators.

RAM remains at least 2048 MiB at preflight and 1536 MiB during exposure; CPUs at least four; AC Online. Each power-helper result needs its pinned identity, correlated request, exited root, verified empty descendants and capture causality. These are assertions from injected fixtures until bound to authentic native evidence.

## Worker bridge

Only the fixed PG-CPU1 SQL, `200000` parameter, four session SETs, effective-settings query and oracle are allowed. Each persistent client has a distinct positive backend PID. Registered root and job identities are unique and retained through a raw RPC failure. Query traces bind client/backend/domain/sequence and ordered enqueue, reserve, SQL and release spans. Reserve/release brackets are at most 0.25 ms and client leases cannot overlap.

The bridge is a codec and ownership guard. It does not create a PostgreSQL driver, SQL worker, cluster or authentic allocator trace. The accepted synthetic allocator and bounded fake lifecycle remain separate modules. A future source-reviewed emitter must generate these records at the real boundaries and connect complete admission/exposure lineage before any qualification claim.

## Ownership and cleanup

The parent freezes one absolute cleanup cutoff before the first close or stop, including startup failure. All three bridges receive that same cutoff; no descendant gets a new five-second allowance. Normal work is fenced. Raw pending or malformed replies, clock faults, unresolved sampler queries or unclosed clients prevent a clean transport proof. Late replies remain evidence and cannot become in-budget success.

Containment verifies the exact externally registered role/PID/creation-token set, scope and proof request, broker exit code zero, empty descendants and absent listener. The ownership registry must be complete and derived from authentic launches; a caller-supplied incomplete registry is not physical proof. Stop and verify are joined once. Parent receipt after the cutoff is rejected even if an exit might have happened earlier.

RPCs expose raw source promises so the accepted lifecycle retains late ownership; its injected timers enforce wrapper deadlines. There are no default real timers, process launches or RPC transports. Trusted injected JavaScript is not a sandbox against synchronous blocking or malicious callbacks.

## Required integration before physical authorization

1. Implement and review emitters/shims for the actual frozen worker, sampler and containment native protocols; the current envelope is not claimed to be their existing wire format.
2. Bind full admission/exposure and ownership registries, source/binary/runtime hashes, clock origins and raw native proofs. Preserve raw failures and late work.
3. Integrate the scheduler, full monitoring coverage, lifecycle and qualification analysis with advancing-clock and failure tests. Resolve any remaining mapping or stochastic-method choices.
4. Freeze an exact non-executable packet and activation plan, independently review it, then request separate owner authorization for any physical SQL/preflight/measurement.

All current outputs retain `physicalExecutionAuthorized: false` and physical verification flags false. Historical accuracy remains 29 passed, nine failed and four inconclusive out of 42. No production calibration follows from these fake-only tests.
