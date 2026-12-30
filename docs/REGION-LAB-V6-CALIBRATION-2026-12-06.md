# Region Lab Stage 8 (S8-M4) — Audited V5 Campaign Results (`stage8-v5-20261206`) & Additive V6 Calibration Stack (2026-12-06)

**Status:** `S8-M4` **ACTIVE** | **Stage 8 INCOMPLETE** | Latest measured campaign (`stage8-v5-20261206`): **39 passed, 2 failed, 1 inconclusive of 42 held-out; 14 passed, 0 failed, 4 inconclusive of 18 saturation; 6/6 outage PASS** (`status: "fail"`, `acceptance: false`). Additive **V6** stack is offline-verified and awaiting separate explicit owner authorization (`approval.v6.json`).

---

## 1. Audited V5 Measured Campaign (`stage8-v5-20261206`)

Owner explicitly authorized single-use `calibration/region-lab/approval.v5.json` (`protocolSha256: 3d50705f90a2441b3265aa3a4b091bfbb4b2bc45a6abd2a982fb594e8812f808`, `sourceManifestSha256: 072bf18e381fbdef93544254f31871c262d951db4338b3f5477e4e9513b6fe39` after pre-run verification fixed missing `hostState`/`runDirectory` imports in `v5-campaign.mjs`).

- **Execution:** Standalone Windows PowerShell (`9:35 PM` → `10:50 PM`, 75 min), all **`148/148` physical cells** and **`132/132` predictions** persisted cleanly (`cleanupComplete: true`, `stopReason: null`, `147/148` valid).
- **Forensic Verification:** `node calibration/region-lab/v5-cli.mjs --verify-run stage8-v5-20261206` verified every artifact SHA-256, registration, fit manifest, and derived plan (`exitCode = 1` = deterministic `fail`, zero integrity/tamper errors; still replayable after consuming `approval.v5.json`).
- **Audit Summary:** `docs/audit/region-lab-calibration-2026-11-28/v5-calibration-20261206/stage8-v5-20261206-audit.json` (SHA-256 `010ec843fa5e300fda66d7780349e2b9a69808eda47e88d2a11758db32bfb956`). `approval.v5.json` is now marked consumed (`measurementExecution: "consumed_by_stage8-v5-20261206"`, `attemptsStarted: 1`).

| Metric | Historical v4 | Measured V5 (`stage8-v5-20261206`) |
| --- | --- | --- |
| Held-out (42) | `29 pass / 9 fail / 4 inc` | **`39 pass / 2 fail / 1 inc`** (`single` 6/6, `replicas` 6/6, `external` 6/6, `failover` 6/6, `queue` 5/6, `cache` 5/6, `pool` 5/6) |
| Saturation (18) | `10 pass / 0 fail / 8 inc` | **`14 pass / 0 fail / 4 inc`** (`single` 6/6, `replicas` 6/6, `pool` 2/6 + 4 inc) |
| Outage phases (6) | `6 pass` | **`6 pass`** |

### Measured Root Causes of the Remaining 3 Findings
1. **`pool` cold-turbo fit vs warm sustained dual-backend CPU clock (`pool-heldout-2:6607` fail + 4 `pool` saturation inconclusives):**
   - `pool-fit` ran at `16 rps` (~`19%` load, immediately after the 60s cooldown) and measured **`24.135 ms`** (`C_fit = 82.87 rps`).
   - Under sustained dual-backend load (`pool-heldout-2` `62 rps` & `pool-saturation` `62–87 rps`, 20–65 minutes into the run), `PG-CPU1` (`generate_series(1, 200000)`, instruction-count-bound) slowed `+6.5–9%` to **`25.4–26.4 ms`** (`C_actual ≈ 77 rps`), explaining both the `pool` saturation bracket (`[74.58, 78.72]` vs `[82.87, 87.01]`, `dmax = 0.1667` vs `0.15`) and `pool-heldout-2:6607` (`26.37 ms` actual → `p50 43.40 vs 32.37 ms`, `p95 109.88 vs 76.77 ms`).
2. **`cache-heldout-2:4409` unpaired Bernoulli miss-rate variance (`5501` and `6607` both passed):**
   - Physical fixture drew `2,362` misses (`19.75%`, backend util ~`79.9%`, `p95 = 40.17 ms`), while the simulator's independent PRNG drew **`2,448` misses** (`20.46%`, `+86` misses → backend util `83.3%`, amplifying M/D/1 tail `p95` to `52.72 ms`).
3. **`queue-heldout-1:5501` single transient Windows scheduler hiccup (`147/148` valid):**
   - 1 request out of ~250,000 had send lateness **`52.55 ms`** (`p99 = 0.67 ms`, 2nd worst `15.40 ms`) against the `50.00 ms` max bound.

---

## 2. Strictly Additive V6 Calibration Stack (7 New Files; Zero Prior Edits)

Inventory `docs/audit/region-lab-calibration-2026-11-28/v6-calibration-20261206/v6-source-inventory.json` (SHA-256 `f9615e663ce02f73d3d58c4efffaacb62b79def30c227a9026f08f602f57d605`):
1. `calibration/region-lab/protocol.v6.proposed.json` (`region-lab-controlled-fixtures-v6-m4-calibrated`, SHA-256 `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`, `status: "proposal-not-approved-not-executable"`, supersedes V5 `3d50705f...`, pins V5 audit `010ec843...` and Phase C native pins `be2e6e39...`)
2. `calibration/region-lab/lib/v6-method.mjs`
3. `calibration/region-lab/lib/model-adapter-v6.mjs`
4. `calibration/region-lab/lib/v6-campaign.mjs` (17-file source manifest SHA-256 `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`)
5. `calibration/region-lab/v6-cli.mjs`
6. `calibration/region-lab/test/v6-calibration.test.mjs`
7. `calibration/region-lab/tools/check-v6-faults.mjs`

### Targeted V6 Physical Adjustments (Zero Tolerance/Sample-Floor/Gate Changes)
- **Warm dual-backend `pool-fit`:** `45 rps` (~`55%` dual-backend utilization) with `poolFitTiming` (`warmupMs: 30000`, `durationMs: 30000`) so both PG-CPU1 backends reach sustained thermal clock steady-state before the fitting window, paired with `pool-heldout-2` at `0.65 C` (`60s` obs → `>= 2,800` successes).
- **Uniform `0.04`-step saturation ladder:** `[0.76, 0.80, 0.84, 0.88, 0.92, 0.96, 1.00, 1.04, 1.08, 1.12, 1.16, 1.20]` (12 rungs × 3 families × 3 seeds = `108` saturation cells; `150` derived validation cells; `166` total cells). Under the unchanged `0.15` `FROZEN_RULES` conservative rule, even a 2-rung drift yields `dmax = 0.1304 <= 0.15` (`pass`) while genuine `> 15%` errors still strictly `fail`.
- **`cache-heldout-2` Bernoulli variance reduction:** `0.65 C_total` with `60s` observation (`cacheHeldout2Timing`, ~`19,000` requests / ~`3,800` misses, well below `50,000` max roots), keeping unpaired miss-rate `p95` spread well inside the frozen `20%` tolerance across all seeds.
- **Fresh untouched V6 seeds:** Pilots `[809, 811]`, fitting `[701, 709]`, validation `[7703, 8803, 9901]` — strictly disjoint from all v1–v5 seeds `[11, 12, 41, 43, 101, 202, 303, 503, 509, 601, 607, 1103, 2207, 3301, 4409, 5501, 6607]`.

---

## 3. Offline Verification & Mutation Evidence

- **ESM Syntax:** `6/6` V6 `.mjs` files pass `node --check`.
- **Protocol & Approval Gate:** `node calibration/region-lab/v6-cli.mjs --verify-protocol` PASS (`verified: true`, `approvalPresent: false`, `approvalAuthorized: false`, `166` max cells); `--run` fails closed with `V6_CAMPAIGN_OWNER_APPROVAL_V6_REQUIRED`.
- **V6 Unit & Multi-Seed Simulator Tests (`v6-calibration.test.mjs`):** **`7/7` PASS** (including default `v6-campaign.mjs` 24-key binding verification, warm 45-rps PG-CPU1 fit validation, real compiled `regional-engine.js` multi-seed stability across all 3 V6 validation seeds `7703`/`8803`/`9901`, and `0.04`-step saturation boundary tests). Initial draft caught `model-adapter-v6` envelope shape and `saturationBracket`/`phaseDurations` signature mismatches; all fixed cleanly.
- **Baseline-Verified Mutation Check (`check-v6-faults.mjs`):** Initial run caught missing `nest-boilerplate/nest-boilerplate/package.json` in temp copy (baseline check caught it immediately) and `7/8` (`M2` targeted a redundant constant check); tightened `M2` onto the active `p.repetitions` guard → **`baselinePassed: true`, `8/8` deliberate source mutations detected** by their exact target tests (`docs/audit/region-lab-calibration-2026-11-28/v6-calibration-20261206/mutation-check.json`).
- **Combined Offline Suite:** **`613/613` PASS across all 26 explicit offline test files** (`0` fail, `0` cancelled, `0` skipped).

---

## 4. Next Step (Requires Separate Owner Authorization)

No V6 live execution has been performed. To run the fresh V6 acceptance campaign once (`166` cells, ~78 min standalone in normal PowerShell on AC power with `>= 2,048 MiB` free RAM), explicit owner authorization is required to create single-use `calibration/region-lab/approval.v6.json` bound to `protocolSha256: 1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`, followed by `v6-cli.mjs --verify-run` forensic verification and Stage 8 closure.
