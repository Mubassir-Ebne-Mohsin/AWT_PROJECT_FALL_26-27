# M3 physical timing-screen packet V2 (cleanup-proof correction) — 2026-12-03

**REVIEW RESULT: ACCEPTED — READY FOR SEPARATE EXPLICIT OWNER EXECUTION AUTHORIZATION. Not activated.** This non-executable V2 packet proposes one M3 nine-cell timing screen using the additive V2 cleanup-proof reconciliation validator; it neither authorizes execution nor completes M3 or Stage 8. Final independent decision is saved in `docs/audit/region-lab-calibration-2026-11-28/m3-cleanup-v2-20261203/independent-review-decision.json` (isolated fresh-context read-only subagent `cf0fc7e1-933f-4066-866e-c0c3e067f7ad`, transparently recorded as `notCodexReview: true`).

## Exact V2 identity

| Item | Value |
|---|---|
| V2 packet | `calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json` |
| V2 packet SHA256 | `0e9ed1c8cfefca6472d92187bdb031d84cb81e94d74f1892182b7fe1333aef4c` |
| Run ID | `timing-r2-m3-20261203-cleanup2-screen1` |
| Complete source/binary/provenance inventory | `60` entries; `26f29d2427297a377fee60796837ca4182ecd637f15b4e7e975fc8c121ea4858` (`30/30` transitive runtime imports pinned, `0` unpinned) |
| V2 engineering manifest | `calibration/region-lab/timing-r2-m3-engineering.v2.proposed.json` (`5eb7ba611787f4a3b631eed4f64557885cc7f99766a2e77d87a4ee9b7216f401`) |
| V2 pending registration | `calibration/region-lab/timing-r2-m3-registration.v2.pending.json` (`ce6c0bf2b1902e8a31ccaa77571fb60006a6ec04fdf87a7bb016c8253fcafa47`) |
| Inactive V2 activation plan SHA256 | `f35040684347a477da9e6f09e81fa1ecbe3a092b0f8b7e52b7d46f2a15870d70` (`DRAFT_NOT_AUTHORIZED_NOT_ACTIVE`) |
| V2 cleanup-proof validator | `calibration/region-lab/lib/timing-r2-m3-cleanup-proof-v2.mjs` (`e58950424aacbf14c2db91a286151320fc9ed531e2dbef1f6feffecf206323c4`) |
| Frozen Helper V2 | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` (reused, zero build) |
| Frozen Broker V5 | `4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83` (reused, zero build) |
| Runtime | `win32` / `x64` / Node `v24.14.1` (`58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f`) / OS `10.0.26300` |

## What V2 closes (prior V1 P2 blocker)

The rejected V1 packet (`93f1231f...`) had one P2 blocker: saved-evidence verification trusted aggregate cleanup success without independently reconciling detailed endpoint, sampler, containment, and broker proofs. V2 resolves this additively without mutating any frozen V1 file:

- Added `calibration/region-lab/lib/timing-r2-m3-cleanup-proof-v2.mjs` (`cleanupProofReasonsV2`, `validateTimingCellV3CleanupV2`) reconciling shared cutoff/budget/epoch, resource & echo worker endpoint proofs (closed, exited, non-timeout, zero unresolved RPC / late messages, close-reply generation, inner sampler cleanup), parent sampler cleanup, containment cleanup + shared cutoff, aggregate RPC count agreement, and physical parent-broker proof (shutdown exit 0, `inBudgetVerified`, `allVerifiedEmpty`, zero unresolved jobs/containers/pending requests/faults, `parentOwnedBrokerCount === 1`, `resourceWorkerBrokerCount === 0`, and mode-exact `endpointCleanup` proof hash equality). Synthetic raw records are rejected if they carry a broker proof.
- Wired `validateTimingCellV3CleanupV2` into both live collection (`timing-r2-m3-campaign-v2.mjs`) and offline saved-run verification (`timing-r2-m3-verifier-v2.mjs`), with distinct V2 binding/receipt/registration enforcement (`m3CleanupProofV2 === true`, `approval.timing-r2-m3-v2.json`, `timing-r2-m3-registration.v2.pending.json`) and V2 CLI (`timing-feasibility-r2-m3-v2.mjs`).

## Verification completed without native execution

- **Test suite:** `node --test calibration/region-lab/test/timing-r2-m3-cleanup-v2.test.mjs` — **32/32 PASS** (`M3-01`–`M3-24` + `CV2-01`–`CV2-08`, including all 4 V1 counterexamples rejected by V2, full physical-shaped contradiction matrix, baseline/monitoring/messaging endpoint shapes, hash-repaired saved-run contradiction rejection, and non-throwing malformed-evidence guards).
- **Mutation verification:** `docs/audit/region-lab-calibration-2026-11-28/m3-cleanup-v2-20261203/mutation-results.json` — **26/26 mutations caught** (`restoredExactBytes: true`, `nativeExecuted: false`), preserving initial mutation-gap history in `mutation-results.initial-gap.json`.
- **Offline packet & binding verification:** `docs/audit/region-lab-calibration-2026-11-28/m3-cleanup-v2-20261203/offline-verification.json` — **2 positive + 21 negative checks PASS** (including V1-style receipt without `m3CleanupProofV2`, `m3CleanupProofV2: false`, missing V2 validator pin, validator source drift, runtime drift, plan/limit/namespace/binary tampering).
- **Independent read-only review (`cf0fc7e1-933f-4066-866e-c0c3e067f7ad`, `notCodexReview: true`):** Verdict **`ACCEPTED`** (`0` P1, `0` P2, `3` non-blocking P3 notes recorded in `independent-review-decision.json`); independently verified `32/32` tests, `--verify-packet` / `--verify-engineering` exit `0`, `--measure` fail-closed exit `2`, `60/60` pins (`26f29d24...`), `30/30` transitive runtime imports, 20 adversarial in-memory probes, and byte-for-byte preservation of all 59 V1 files, rejected V1 packet (`93f1231f...`), frozen V1 manifest (`55b98148...`), V8 binaries, and absence of live M3 receipts, real R2 ledger, and V2 run directory.

## Workload, consumption & acceptance boundary (unchanged from R2)

- Nine cells (seed `9209`, 3 s warmup + 10 s observation + 2 s drain + eight 2 s cooldowns = 151 s scheduled, excluding startup/cleanup): `baseline40`, `monitoring80`, `messaging220`, `baseline80`, `monitoring220`, `messaging40`, `baseline220`, `monitoring40`, `messaging80`.
- Unchanged gates: `>= 2048 MiB` initial/preflight free RAM, `>= 4` logical CPUs, `>= 1536 MiB` during observation, AC `Online`, `<= 5 ms` p99 / `<= 50 ms` max send lateness, `<= 10 ms` begin handshake, `60 s` cell watchdog, `300 s` campaign watchdog, shared `<= 5000 ms` cleanup budget.
- **Consumption semantics:** Initial non-native RAM/CPU check refuses cleanly with zero consumption; once binding and initial RAM/CPU pass, the **single global R2 consumption ledger is written BEFORE the embedded native preflight**, so any native preflight failure, post-ledger RAM drop, drift, cleanup failure, or cell failure consumes the single attempt. Zero automatic retry, zero rebuild, zero 18-cell diagnostic included here.

## Commands (offline verification allowed now; `--measure` requires separate owner authorization)

~~~powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
# Offline verification (permitted now, zero native execution):
node calibration/region-lab/timing-feasibility-r2-m3-v2.mjs --verify-packet calibration/region-lab/timing-r2-m3-measurement.v2.proposed.json
# Do NOT run until the exact V2 receipt and registration are separately authorized and activated:
node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-m3-v2.mjs --measure
# Afterward, verify retained evidence without rerunning collection:
node calibration/region-lab/timing-feasibility-r2-m3-v2.mjs --verify-run calibration/region-lab/timing-feasibility-runs/timing-r2-m3-20261203-cleanup2-screen1
~~~

## Prospective owner authorization template — NOT YET AUTHORIZED

Only if the owner explicitly wishes to activate this reviewed V2 packet and run the single 9-cell timing screen:

> “I authorize activation of the reviewed M3 V2 receipt/registration and exactly one physical timing screen for packet `0e9ed1c8cfefca6472d92187bdb031d84cb81e94d74f1892182b7fe1333aef4c`, run `timing-r2-m3-20261203-cleanup2-screen1`, inventory `26f29d2427297a377fee60796837ca4182ecd637f15b4e7e975fc8c121ea4858`, using the exact inactive activation plan `f35040684347a477da9e6f09e81fa1ecbe3a092b0f8b7e52b7d46f2a15870d70`. Reuse frozen binaries; no rebuild, automatic retry, gate changes or 18-cell diagnostic. I understand the attempt is consumed before the embedded native preflight; native preflight failure consumes it.”

Zero native execution, compilation, receipt activation, real ledger creation, commit, or push occurred. `S8-M3` remains ACTIVE (awaiting separate owner authorization for timing-screen execution); `S8-M4` remains WAITING; Stage 8 remains INCOMPLETE (`29 passed, 9 failed, 4 inconclusive of 42`).
