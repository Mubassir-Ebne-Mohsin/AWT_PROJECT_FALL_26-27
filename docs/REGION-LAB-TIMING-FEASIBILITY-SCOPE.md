# Timer feasibility: proposed scope, not execution authorization

2026-11-29. Draft planning document. No executable protocol, new collector, physical probe or measured run is authorized by this document. Preserve the consumed PostgreSQL attempt and all prior candidate/source hashes.

## Question

Can the corrected deadline scheduler satisfy the unchanged5ms p99/50ms maximum dispatch limits on the intended host, and which added activity changes its timing? This is diagnostic feasibility, not PostgreSQL stationarity, simulator accuracy or Stage8 acceptance.

## Proposed isolation matrix

Compare40/80/220rps with one frozen fresh Poisson seed9103, paired arrival plans across three modes: baseline timer dispatch; timer dispatch plus resource-monitoring work; timer dispatch plus monitoring and bounded synthetic worker messaging. No PostgreSQL, SQL, HTTP, AI or OS changes. Worker messages do not emulate CPU service, database demand or real HTTP transport.

Provisional9-cell order: baseline40, monitoring80, messaging220, baseline80, monitoring220, messaging40, baseline220, monitoring40, messaging80. Each cell3s warmup+10s observation+2s drain,2s cooldown between cells =151s scheduled plus bounded setup/cleanup. One repetition is a screening probe only; fixed order and host variation prevent causal claims or general timing guarantees. Any repetition policy must be frozen before execution, not added after seeing favorable or unfavorable results.

Retain min2048MiB before each cell,1536MiB during, minimum4 logical CPUs and AC when readable. Resolve common monitoring explicitly before writing an exact packet: all modes need the same validity safeguards, and their cost must be disclosed. A timer-only mode cannot silently omit resource checks; a common isolated sampler itself introduces observation overhead. Added parent-monitoring work is a separate experimental factor. Do not label the baseline an overhead-free OS measurement.

## Required declared observations

For every immutable scheduled root: arm time, requested delay, callback-entry time, rearm count, final dispatch observation, terminal outcome/time. Record raw times without clipping or backdating. Distinguish callback wakeup lateness from synchronous callback-to-dispatch work. Reuse single-event observation semantics, external timeout-handle cancellation and checked drain deadlines. Record all timer callbacks, cancelled handles and aggregate work within fixed byte/count caps. MonitorEventLoopDelay and eventLoopUtilization are optional instrumentation factors that must be enabled identically or declared as a separate mode; do not silently add them only to the busiest mode.

Report phase-specific and full-cell dispatch distributions, early sends, unsent/expired roots, IPC peaks, resource samples, cleanup and sample adequacy. Preserve every invalid cell; fixed fail-stop policy must be declared. Never subtract monitoring/IPC cost to manufacture a passing p99. Saved trace modulo analysis is descriptive and does not establish OS timer resolution.

## Engineering and approval sequence

1. Finish exact common-monitoring design, transport/trace caps, fresh-seed derivation, fixed order, sample rules, watchdogs, source list and fail-stop behavior in a versioned packet.
2. Review exact method before implementing the physical probe. Keep the V2 synthetic candidate physically inaccessible.
3. Implement a separate engineering harness and deterministic resource/early/late/cleanup/fault tests; record reproducible hashes and measured authorization default off.
4. Obtain separate explicit one-attempt physical authorization after reviewing engineering evidence. No inherited receipt or retry rights.
5. Interpret valid results narrowly. Failure/inconclusive means host/method not demonstrated ready; a passing screen does not authorize or replace the18-cell diagnostic, new fitting or accuracy acceptance.

## Parallel coordination

Codex owns this timer proposal, all pg-stability correction/probe work and shared docs. Antigravity is assigned a read-only occupied-CPU audit; no tests, builds, measurements, edits or shared-status writes. It returns file/line findings and a physical-integration gap checklist in chat. Codex triages findings sequentially; review does not advance a milestone or authorize physical integration. No other agent is launched automatically.
