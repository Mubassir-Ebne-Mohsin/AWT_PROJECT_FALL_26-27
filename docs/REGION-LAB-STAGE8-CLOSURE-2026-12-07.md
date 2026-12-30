# Region Lab Stage 8 (`S8-M4`) — Closure Report (2026-12-07)

**Status:** **`S8-M4` COMPLETE — STAGE 8 COMPLETE (`ACCEPTED`)**  
**Accepted Run ID:** `stage8-v6-20261206`  
**Scope Statement:** Controlled local HTTP/worker/PG-CPU1 physical fixtures only (`productionCalibrated: false`). Zero changes to `FROZEN_RULES` numerical tolerances, sample floors, or operational/resource gates. No production hardware, commercial CDN/database/provider, or geographic accuracy claim is made.

---

## 1. Final Accepted Verification Summary

| Gate / Criterion | Required | Measured (`stage8-v6-20261206`) | Verdict |
| --- | --- | --- | --- |
| Operational validity across all registered cells | `166 / 166` valid | **`166 / 166` valid** (`100%`) | **PASS** |
| Held-out accuracy (`completionWindowRps`, `p50Ms`, `p95Ms`, `errorRatio` under unchanged `FROZEN_RULES`) | `42 / 42` pass | **`42 / 42` pass** (`0` fail, `0` inconclusive) | **PASS** |
| Shared-reference registered saturation brackets (`<= 15%` conservative interval rule, `0.04`-step ladder `[0.76..1.20]`) | `18 / 18` pass | **`18 / 18` pass** (`0` fail, `0` inconclusive) | **PASS** |
| Failover outage & failback phases (`<= 50 ms` / `<= 5%`) | `6 / 6` pass | **`6 / 6` pass** (`0` fail, `0` inconclusive) | **PASS** |
| Independent forensic replay (`v6-cli.mjs --verify-run stage8-v6-20261206`) | `exitCode = 0` | **`exitCode = 0`** (verified before & after receipt consumption) | **PASS** |
| Cleanup & disposable PostgreSQL 17 isolation | `cleanupComplete: true`, `0` lingering `postgres` | **`cleanupComplete: true`**, `postmasterPidAbsent: true`, `0` `postgres` processes | **PASS** |
| Combined offline unit/regression suite | All explicit files pass | **`613 / 613` pass across 26 explicit files** (`0` fail, `0` skip) | **PASS** |

---

## 2. Accuracy Progression Across Stage 8

| Campaign | Held-out (42) | Saturation (18) | Outage (6) | Verdict |
| --- | --- | --- | --- | --- |
| Historical v4 (`2026-11-29`) | `29 pass / 9 fail / 4 inc` | `10 pass / 0 fail / 8 inc` | `6 pass` | `fail` (`acceptance: false`) |
| V5 (`stage8-v5-20261206`) | `39 pass / 2 fail / 1 inc` | `14 pass / 0 fail / 4 inc` | `6 pass` | `fail` (`acceptance: false`) |
| **V6 (`stage8-v6-20261206`)** | **`42 pass / 0 fail / 0 inc`** | **`18 pass / 0 fail / 0 inc`** | **`6 pass`** | **`pass` (`acceptance: true`)** |

---

## 3. Key Measured Results (`stage8-v6-20261206`)

### Fitted Stage Profiles (`fit-manifest.json`, fresh seeds `701` / `709`)
- `single-fit` (`worker-occupied-slot`): `app = 10.196 ms`
- `replicas-fit` (`worker-occupied-slot`): `app-1 = 10.188 ms`, `app-2 = 10.183 ms`
- `pool-fit` (`pg-cpu1-lease-upper`, warm `45 rps`, `30s` warmup + `30s` fit): `db = 23.591 ms`
- `cache-fit` (`worker-occupied-slot`): `backend = 10.200 ms`
- `queue-fit` (`worker-occupied-slot`): `worker = 10.220 ms`
- `external-fit` (`worker-occupied-slot`): `external = 10.199 ms`
- `failover-fit` / `failover-fallback-fit` (`worker-occupied-slot`): `primary = 10.190 ms`, `fallback = 10.198 ms`

### Saturation Brackets (All `18/18` PASS, `dmax <= 0.15` unchanged frozen tolerance)
- `single`: `dmax = 0.042` (`7703`), `0.037` (`8803`), `0.037` (`9901`) — exact bracket matches on all 3 seeds
- `replicas`: `dmax = 0.074` (`7703`), `0.038` (`8803`), `0.038` (`9901`)
- `pool`: `dmax = 0.087` (`7703`), `0.120` (`8803`), `0.077` (`9901`)

### Previously Hardest Held-Out Families (`pool` & `cache` — All 12/12 PASS)
- `pool-heldout-1`: `p50` `23.72 vs 23.40`, `23.70 vs 23.31`, `23.75 vs 23.37 ms`; `p95` `41.82 vs 39.65`, `43.62 vs 41.11`, `41.77 vs 40.05 ms`
- `pool-heldout-2`: `p50` `29.35 vs 27.25`, `29.17 vs 26.97`, `28.34 vs 27.26 ms`; `p95` `67.57 vs 60.18`, `68.66 vs 61.57`, `71.18 vs 65.90 ms`
- `cache-heldout-1`: `p50` `0.30 vs 0.35`, `0.32 vs 0.35`, `0.29 vs 0.35 ms`; `p95` `16.03 vs 15.21`, `15.84 vs 16.74`, `15.92 vs 14.90 ms`
- `cache-heldout-2`: `p50` `0.27 vs 0.35`, `0.26 vs 0.35`, `0.25 vs 0.35 ms`; `p95` `24.77 vs 23.93`, `23.44 vs 24.62`, `23.47 vs 23.34 ms`

---

## 4. Cryptographic Lineage & Consumed Receipts
- **Protocol:** `calibration/region-lab/protocol.v6.proposed.json` (`1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`)
- **Source Manifest (17 files):** `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`
- **Owner Approval Receipt:** `calibration/region-lab/approval.v6.json` (marked `consumed_by_stage8-v6-20261206`, `attemptsStarted: 1`, `outcome: "ACCEPTED_PASS_42_18_6"`)
- **Accepted Forensic Audit JSON:** `docs/audit/region-lab-calibration-2026-11-28/v6-calibration-20261206/stage8-v6-20261206-accepted-audit.json` (SHA-256 `e2018fb1bc111bf94376b380b637cb4d00e56d5ee6a92d4079220defe17f729a`)
- **Phase C Live Native Qualification Pin:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-exposure-20261204/native-qual-diag-20261206/phase-c-full-live-qual.json` (`be2e6e39953dfb03cfc4d875f1e740315b5e7128ec8104782a1c64149260b541`)

All Stage 8 milestones (`S8-M0`, `S8-M1`, `S8-M2`, `S8-M3`, `S8-M4`) are now **COMPLETE**.
