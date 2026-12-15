# Stage 9 M4 — V23 Controlled-Extension Acceptance (`INV-01`) Run1 Saved-Evidence Review: ACCEPTED

- **Date:** 2026-12-13
- **Run ID:** `s9-m4-controlled-acceptance-v23-20261213-run1`
- **Packet SHA-256:** `e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837` (`53/53` pins verified)
- **Active Receipt SHA-256:** `220d97ea2364936fca29199eb21b2aaf45ec95d1f82c854c76f3e508a9f24c06` (matches saved `receipt.json` byte-for-byte; inactive receipt `1218bcca...` preserved untouched)
- **Attempt Status:** **CONSUMED (`1/1` attempt, `1` manual measure invocation; do NOT rerun)**
- **Official Verdict:** **`CONTROLLED_EXTENSION_ACCEPTED_NOT_PRODUCTION_CALIBRATED`**
  - `verified: true`
  - `controlledExtensionAccepted: true`
  - `acceptance: true`
  - `productionCalibrated: false` (controlled local loopback reference harness only — NOT production calibration)
  - `INV-01` / `M4-G1`: **CLOSED** (`S9-M4` remains **ACTIVE** pending `M4-G2` real-backend workflows; Stage 9 remains **INCOMPLETE**)
- **Audit Artifacts:**
  - `docs/audit/s9-m4-v23-run1-result-20261213/result-verification.json` (`b63deaa3ba595c3f68c489214842f7652488178084adc8d7ed4c0d42ad210067`)
  - `docs/audit/s9-m4-v23-run1-result-20261213/artifact-inventory.json` (`3688437778370ff961bac10e3a710ab94ac63bf5032ed3022dce9320d85ac01b`, `79` saved files = `93,682,884` B inventoried & preserved untouched)

---

## 1. Executive Summary

The separately authorized single-use **V23 `INV-01`** standalone physical campaign completed all **`14/14` cells** (`7` independent reference families × `2` fresh untouched seeds `[6101..6107]` / `[7211..7217]`) over **`323.18 s` (`5.39 min`)** on the 8 GiB Windows laptop with **zero failures** (`Measure exit: 0`, offline CLI `--verify-run` `exitCode: 0`):

- **100% Numerical & Lifecycle Acceptance Across All 14 Physical Cells:**
  - **`44/44` required aggregate checks PASS** (`throughputRps`, `errorRate`, and `p50Ms`/`p95Ms` on all 8 full-tier cells with `>= 1,000` sample floor; `throughputRps` & `errorRate` with `>= 1,800` measured / `>= 200` success floor on all 6 saturated-tier cells).
  - **`274/274` required lifecycle checks PASS** across all 5 Stage 9 V2 extensions (`connection_pool`, `circuit_breaker`, `retry_budget`, `autoscale_controller`, `dns_failover`), plus `16` diagnostic records transparently retained.
  - **`2/2` DNS fallback dominance checks PASS:** Rep 1 (`0.0305 < 0.1515`) and Rep 2 (`0.0305 < 0.1515`).
  - **DNS TTL refresh accuracy (`dns.upstreamLookups`):** **EXACT `5 / 5` (`0.00%` error) on all `6/6` physical DNS cells** (`dns-no-fallback`, `dns-fallback`, `all-five` × 2 reps).
- **Sub-Millisecond Generator Timing & Bounded Wakeup Scheduler:**
  - Worst `generatorP99Ms`: **`0.4839 ms`** (`<= 5 ms` gate — 10x margin).
  - Worst `generatorMaxMs`: **`9.9080 ms`** (`<= 50 ms` gate — 5x margin).
  - Peak wakeup registrations: **`8,403`** (`<= 250,000` cap — 30x margin), **`0` fallback wakeups** across all 14 cells.
- **Host Coverage, Native Job Containment & Integrity (Zero Relaxations):**
  - `4,382` resource samples, `348/348` AC `Online` proofs (`allPowerOnline: true`).
  - Minimum available RAM: **`2,852.52 MiB`** (`+804.52 MiB` above the `2,048 MiB` gate; max `3,130.81 MiB`), `12` CPUs.
  - Max resource gap: **`298.10 ms`** (`<= 1,000 ms`); max power gap: **`1,018.11 ms`** (`<= 2,000 ms`); max power helper: **`66.06 ms`** (`<= 1,000 ms`); `hostFailureField: null`.
  - **`14/14` Windows Job Object closures CLEAN:** `verified: true`, `activeProcesses: 0`, `rootExited: true`, `readersJoined: true`, `scopeClosed: true`, `forceUsed: false`, shim exit `0`.
  - **`76/76` manifest hashes verified (`93,673,381` B = `89.33 MiB` `<< 256 MiB`)**, `46` durable async writes + `14` cooperative raw replays verified.
  - **All historical baselines preserved untouched:** Stage 8 (`1baef714...`), V20 (`50643b7d...`), V21 (`13/13` files), V22 (`44/44` files).

---

## 2. Complete 14-Cell Physical Results Table

| # | Cell ID | Seed | Tier | Agg | Life | Throughput (Obs / Pred) | Error Rate (Obs / Pred) | p50 / p95 ms | Gen p99 / max ms | DNS Upstr | Wakeups (FB) | Job | Result |
|---:|---|---:|---|---:|---:|---|---|---|---|---:|---:|---|---|
| 0 | `pool-healthy-rep1` | 6101 | FULL | 4/4 | 12/12 | 100.00 / 100.00 | 0.0000 / 0.0000 | 6.34 / 6.66 | 0.263 / 3.953 | — | 8,403 (0) | Clean | **PASS** |
| 1 | `pool-pressure-rep1` | 6102 | SAT | 2/2 | 12/12 | 24.95 / 24.95 | 0.7339 / 0.7339 | 131.98 / 140.80 (d) | 0.415 / 7.837 | — | 7,450 (0) | Clean | **PASS** |
| 2 | `breaker-retry-rep1` | 6103 | SAT | 2/2 | 23/23 | 20.30 / 20.35 | 0.7835 / 0.7829 | 122.39 / 222.70 (d) | 0.484 / 7.294 | — | 7,354 (0) | Clean | **PASS** |
| 3 | `autoscale-ramp-rep1` | 6104 | FULL | 4/4 | 17/17 | 100.00 / 100.00 | 0.0000 / 0.0000 | 25.35 / 25.87 | 0.370 / 2.318 | — | 7,765 (0) | Clean | **PASS** |
| 4 | `dns-no-fallback-rep1` | 6105 | FULL | 4/4 | 19/19 | 84.85 / 84.90 | 0.1515 / 0.1510 | 6.38 / 6.73 | 0.284 / 4.393 | 5 / 5 | 7,828 (0) | Clean | **PASS** |
| 5 | `dns-fallback-rep1` | 6106 | FULL | 4/4 | 19/19 | 96.95 / 96.95 | 0.0305 / 0.0305 | 6.36 / 6.72 | 0.347 / 4.029 | 5 / 5 | 8,312 (0) | Clean | **PASS** |
| 6 | `all-five-rep1` | 6107 | SAT | 2/2 | 35/35 | 20.10 / 19.60 | 0.7990 / 0.8040 | 154.09 / 159.74 (d) | 0.388 / 6.134 | 5 / 5 | 5,686 (0) | Clean | **PASS** |
| 7 | `pool-healthy-rep2` | 7211 | FULL | 4/4 | 12/12 | 100.00 / 100.00 | 0.0000 / 0.0000 | 6.34 / 6.71 | 0.304 / 3.773 | — | 8,401 (0) | Clean | **PASS** |
| 8 | `pool-pressure-rep2` | 7212 | SAT | 2/2 | 12/12 | 24.95 / 24.95 | 0.7339 / 0.7339 | 129.12 / 140.81 (d) | 0.443 / 9.908 | — | 7,448 (0) | Clean | **PASS** |
| 9 | `breaker-retry-rep2` | 7213 | SAT | 2/2 | 23/23 | 20.30 / 20.35 | 0.7835 / 0.7829 | 121.63 / 222.97 (d) | 0.355 / 7.633 | — | 7,351 (0) | Clean | **PASS** |
| 10 | `autoscale-ramp-rep2` | 7214 | FULL | 4/4 | 17/17 | 100.00 / 100.00 | 0.0000 / 0.0000 | 25.34 / 25.87 | 0.385 / 1.752 | — | 7,765 (0) | Clean | **PASS** |
| 11 | `dns-no-fallback-rep2` | 7215 | FULL | 4/4 | 19/19 | 84.85 / 84.90 | 0.1515 / 0.1510 | 6.43 / 6.75 | 0.179 / 3.952 | 5 / 5 | 7,828 (0) | Clean | **PASS** |
| 12 | `dns-fallback-rep2` | 7216 | FULL | 4/4 | 19/19 | 96.95 / 96.95 | 0.0305 / 0.0305 | 6.38 / 6.78 | 0.319 / 5.501 | 5 / 5 | 8,312 (0) | Clean | **PASS** |
| 13 | `all-five-rep2` | 7217 | SAT | 2/2 | 35/35 | 19.45 / 19.60 | 0.8055 / 0.8040 | 153.39 / 159.31 (d) | 0.326 / 3.921 | 5 / 5 | 5,687 (0) | Clean | **PASS** |

---

## 3. Scope Boundary & Remaining Stage 9 Plan

- **Closed by this run:** `INV-01` / `M4-G1` (controlled-extension numerical & lifecycle acceptance for `connection_pool`, `circuit_breaker`, `retry_budget`, `autoscale_controller`, and `dns_failover`).
- **Explicitly NOT closed by this run:**
  - Production calibration (`productionCalibrated: false` retained).
  - `M4-G2`: Real isolated-backend Region Lab V2 workflows, topology-result linkage, comparisons, and exports (`OFF-02`/`OFF-03` -> `INV-03`/`INV-05`).
  - `S9-M5` (`M5-G1`, `M5-G2`): Measured canvas interaction performance & full accessibility/responsive/state verification (`OFF-02` -> `INV-02` + `MAN-01`).
  - `S9-M6` (`M6-G1..M6-G3`): Security, durability, and release-target per-job OS worker containment (`OFF-03` -> `INV-03`).
  - `S9-M7` (`M7-G1..M7-G4`): Serial production builds, isolated HTTPS rehearsal, runbooks, and final release decision (`OFF-04`/`OFF-05` -> `INV-04`/`INV-05`).
- **Remaining Planned Standalone Invocations (First-Attempt Success):** **`4`** (`INV-02`, `INV-03`, `INV-04`, `INV-05`).
- **Next Recommended Workstream:** **`OFF-02` (source-only)** — M4 UI topology-result linkage, M5 preregistered representative + `36`-node/`120`-edge canvas perf fixtures & thresholds, remaining ARIA/contrast/UI-state fixes, expanded Playwright perf/a11y suite, and standalone `INV-02` launcher (review-only tested offline).
