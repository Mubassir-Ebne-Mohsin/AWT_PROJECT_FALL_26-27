# PG-CPU1 qualification review package — 2026-12-04

Status: BLOCKED REVIEW DRAFT. This is an exact, byte-pinned review package and an inactive private-binding specification. It is NOT a completed executable physical campaign or activation plan. M4 remains active; Stage 8 remains incomplete. The historical 29 passed / 9 failed / 4 inconclusive accuracy result is unchanged.

## Review targets

- Packet: calibration/region-lab/pgcpu1-qualification-review1.proposed.json
- Packet SHA256: e081aab59a394b5053698ab5c24378ae58abad46be70af54de613f14191a22e4
- Pending private binding: calibration/region-lab/pgcpu1-qualification-review1.binding.pending.json
- Binding SHA256: f60de399147e8fe79a6e137999ae47de39961334f652d91ff23e1c13c1f9d98c
- Plans: calibration/region-lab/pgcpu1-qualification-review1.plans.json
- Run identity reserved for review only: pgcpu1-qualification-20261204-review1. Do not treat it as an approved physical run.

102 source/runtime/data pins include the prior 89-file static closure, exact method/protocol/topology, discovery/parser, historical refusal, verifier/tests/CLI, plans and inactive binding. Static dependency pins do not certify dynamic loaded modules or OS DLLs. No historical exposure collision-free claim is made. An externally supplied packet hash is required; a hash is an integrity check, not owner authorization or a secret. No credentials or environment values are included.

## Exact scope

Nine cells retain the proposed 8/64/256 RPS order and seeds 82009, 82037, 82073. There are 68,431 frozen offered roots across the nine cells; per-cell counts and cohort counts are recorded. One deterministic Poisson stream per cell covers warmup [0,10000) and measurement [10000,70000). All warmup work remains evidence. Fixed drain ends at 73000 ms; later cleanup cannot rescue invalid work. The 702000 ms scheduled workload excludes preparation and must not be presented as a guaranteed wall-clock duration.

Two persistent genuine PostgreSQL clients, fixed CPU query/checksum/settings, FIFO capacity128, client deadline1000ms, server timeout2000ms and all unchanged method gates remain required. 108 stability contrasts and the pinned dependence checks are mandatory. Missing/invalid evidence stops remaining cells and remains inconclusive; any failed screen remains a refusal. A successful qualification would mean candidate_for_fresh_fitting_only, never accuracy acceptance or permission to fit.

## Private binding boundary

The source verifier creates deeply immutable, process-private WeakSet-branded REVIEW objects after exact-byte and rule verification. A serialized clone cannot acquire the brand. Even a genuine review object is rejected by assertQualificationExecution. This is deliberate: no executable parent/child authority bridge is claimed. The CLI implements only --verify-review; no activation, preflight, build or measurement command exists. Pending JSON grants zero attempts. No active receipt/registration, ledger or output path was created. Historical consumed receipts confer no permission.

A future separately reviewed binding must consume an exclusive attempt ledger BEFORE embedded native preflight; failures after that point consume the attempt. This is prospective semantics, not an activated permission. No activation plan is supplied because the following blockers remain.

## Blocking work before an activation-ready replacement

1. Implement fixed warmup/measurement/drain/cooldown lifecycle and measured-cohort derivation without early termination or raw-evidence exclusion. Settle whether cleanup and cooldown overlap; preserve the original five-second cleanup cutoff.
2. Implement fresh private parent/child authority through additive worker entry, managed cluster, broker and launch paths; preserve existing always-refusing defaults and consumed receipts. Bind exact package/registration/ledger identity before any side effect.
3. Compose full nine-cell physical qualification analysis; the current typed mapper is not this analyzer. Preserve all 108 contrasts and required dependence checks.
4. Complete and freeze the full historical exposure registry/collision audit. Frozen seeds alone are not evidence of nonexposure.
5. Qualify physical scheduling and runtime loaded dependencies, including any high-resolution timer required; repin additions and independently review the new package.

These are concrete implementation/validation gaps, not requests to weaken RAM, timing, cleanup, accuracy or sample gates. No owner execution approval should be requested for this draft.

## Read-only PowerShell verification

Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node calibration/region-lab/pgcpu1-qualification-review-v1.mjs --verify-review calibration/region-lab/pgcpu1-qualification-review1.proposed.json e081aab59a394b5053698ab5c24378ae58abad46be70af54de613f14191a22e4

This only verifies saved bytes. It does not inspect power, start native processes, create a PostgreSQL cluster, execute SQL or consume an attempt.

## Validation

17 focused and 214 combined source/injected-fake tests passed; six actual-source in-memory fault checks detected; 89 accepted snapshot pins and official 64-pin R3 verification unchanged. One initial syntax error in a new task-owned file was corrected and retained in initial-failure.json. No existing tests were edited. Tests use normal Node child processes only for CLI refusal checks, never native executables or PostgreSQL. Independent review is recorded separately in the audit directory. Work is uncommitted.
