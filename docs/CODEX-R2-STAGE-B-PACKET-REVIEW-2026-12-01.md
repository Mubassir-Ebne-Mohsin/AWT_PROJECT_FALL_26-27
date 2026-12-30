# Codex Stage B proposal review

2026-12-01. **CHANGES REQUIRED before compilation/native-execution approval.** Stage A V3 acceptance remains intact. Antigravity remains sole implementation owner. Exact proposed packet67f42749540d6f1e7f4524229e1e81f7b909a1727996461ba49f07e9307e7c74 and guide32b1144c38f83f3de205898185ca25ab440145e60d11ff8d4d06f199e88f0848 reviewed.

## R1 [P1] Implement and review the isolated-native validation driver before authorizing execution

The proposal pins two C# sources/build commands and describes native phases, but does not provide a versioned, reviewed/pinned executable validation runner or minimal broker transport/sampler binding for those phases. Accepted timing-r2-harness.mjs is explicitly a callback seam; without callback it refuses STAGE_B_NATIVE_RUNTIME_NOT_YET_AUTHORIZED. Packet calls physical broker client/coordinator integration future engineering, but a small real transport/ownership layer is already necessary to execute Stage B's full host-sampler lifecycle and cleanup checks. Existing Stage A regex/synthetic C# contract tests and packet assertions are not an executable native harness.

Before requesting native approval, author the MINIMAL Stage B runner/transport/build wrapper in source-only engineering, with fake broker/compiler dependencies and assertion fault tests. It must enforce actual one-build/exclusive-output/source/compiler/helper pins, exact phase order/invocation counts, mode isolation, sample identities/clock domains, timer and byte bounds, watchdogs, resource/power gates, immutable cleanup budget and preservation of failed/partial evidence. Include exact invocation commands plus source closure/hashes in a NEW packet. Do not require the entire Stage C nine-cell implementation yet; that is separate future work.

## R2 [P2] Phase1 schedule cannot run through the accepted sampler unchanged

Phase1 specifies30 samples at ticks0..29000ms within one session. OwnedHostSamplerR2.sample currently permits only0..14000ms and requires preflight tick0 before periodic sampling. Independent zero-native call at tick15000 throws TIMING_R2_HOST_TICK before any launch. Packet does not define another reviewed sampler path or an explicit30-sample mapping.

Specify and synthetically prove how the isolated Stage B driver produces exactly30 meaningful complete lifecycles, preserves its defined first-session sample and later samples, respects unique tick/scope/generation identity and does not silently insert extra preflights or bypass freshness/cleanup. Avoid globally weakening the Stage C15s tick contract to satisfy this diagnostic. Version/pin any source delta and return for review before compilation.

## Clarifications before registering Stage B

Guide cold condition says<600ms while packet field phase1ColdSample0MaxMs=600 does not state its comparison operator. Make the exact600ms boundary explicit and consistent; similarly specify every comparator in executable decision tests. Define when180s total budget begins (including/excluding builds), cold/warm means session-first versus subsequent NEW-process invocations (not guaranteed OS/CLR-cache-cold/warm), and exact fixture invocation counts per grouped Phase3 check. Expected fail-closed fixture outcomes are test successes, not automatic operational aborts; distinguish them.

## Positively verified

Read exact packet and guide; source-defined broker profiles exist for listed fixtures. Replayed read-only packet checker into exclusive output, byte-matching fe0d87c8369979a2df968df02f764ae9ec7f7479d37ba8d57e6567c886568528.7/7 document-object mutations caught,22 Stage A pins and18-module closure match,44 frozen V4 pins/13 consumed run files preserved. No compiled R2 binaries or R2 ledger exists. All limits and separate Stage C permission remain; no unmeasured helper latency promise. Packet's chosen margin thresholds are prospective readiness criteria, not an existing result or approved gate.

## Next Antigravity task

Prepare the minimal isolated-native runner/transport and source-only synthetic verification under existing R2 engineering scope, resolve phase1/comparator ambiguities, then submit a NEW exact Stage B packet and pinned harness for Codex review. No compilation/native/preflight/measurement/receipt activation/ledger change/old-source edit/commit/push. Preserve current packet67f42749..., checker evidence and accepted Stage A snapshots. Any broader method change requires separate prospective approval; Stage B execution remains unauthorized.

Evidence: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-packet-codex-review-20261201/independent-evidence.json and packet-verification-replay.json. Review uncommitted; claim released.

## Stage8 progress reconciliation

- Existing Region Lab features and calibration tooling exist; Stage8 numerical acceptance remains unachieved.
- Original R1 timing screen consumed; inconclusive at first-cell monitoring overlap. Eight later cells not executed.
- Corrected diagnosis V2 and R2 Stage A V3 accepted (77 synthetic tests/18 faults); R2 helper and broker SOURCES ready at source-only checkpoint, binaries unbuilt.
- CURRENT: Stage B native-validation proposal needs the executable harness/schedule corrections above.
- REMAINING: reviewed/approved Stage B build+native evidence; full R2 physical client/coordinator/worker/collector integration plus synthetic review/freeze; final approved R2 Stage C package and fresh9-cell timing screen; corrected PostgreSQL diagnostic engineering and separately approved fresh18-cell diagnostic; occupancy/PG/cache/cohort/sampling/capacity model corrections with suitable new evidence; fresh registered fitting/heldout full acceptance protocol and authorized campaign; every operational/numerical gate plus final Codex review/closure.
- Last full reported simulator accuracy remains29pass/9fail/4inconclusive of42. Timing/helper success alone cannot complete Stage8. No percentage or guarantee assigned.
