# Stage 9 M4 — V22 Controlled-Extension Acceptance (`INV-01`) Run1 Saved-Evidence Review

- **Date:** 2026-12-13
- **Run ID:** `s9-m4-controlled-acceptance-v22-20261213-run1`
- **Packet SHA-256:** `fc7a78233bec6001ee5ee2c551af24fe74fca3da6f09b15fbde291df0c41cda5` (`51/51` pins verified)
- **Active Receipt SHA-256:** `f0f15385e2687776e916260b5eb5844298f473484567f581fb5fbed673b7b53a` (matches saved `receipt.json` byte-for-byte; inactive receipt `ff2fa9ce...` preserved untouched)
- **Attempt Status:** **CONSUMED (`1/1` attempt, `1` manual measure invocation; do NOT retry or splice)**
- **Official Verdict:** **`FAILED_OR_INCOMPLETE`** (`controlledExtensionAccepted: false`, `acceptance: false`, `productionCalibrated: false`, Stage 9 `INCOMPLETE`)
- **Strict Offline Verifier (`verifyPhysicalAcceptanceRunV22`):** Fails closed as required (`ACCEPTANCE_MANIFEST_MISSING:case-7-intent.json`)
- **Audit Artifacts:**
  - `docs/audit/s9-m4-v22-run1-result-20261213/result-verification.json` (`f4be6daa3dd44d42f4e0b7ae1a0c3291d47889787f78bc899314fbe9b219415d`)
  - `docs/audit/s9-m4-v22-run1-result-20261213/artifact-inventory.json` (`d65ceadd611b491376bb14b7a197166efbc214bd4b8fe8b3df9c0de7dc606ab7`, `44` saved files inventoried & preserved untouched)

---

## 1. Executive Summary

The separately authorized single-use V22 physical campaign executed **`7` of `14` cells** (all 7 distinct reference families on repetition 1) over **`161.89 s`** on the 8 GiB Windows laptop before stopping fail-fast on cell 6 (`all-five-rep1`):

- **Major physical milestone verified on real hardware:**
  - **All 5 V22 physical-clock fixes worked cleanly across all 7 families:** `0` fallback wakeups across all 7 cells, peak wakeup registrations `8,401` (30x below the `250,000` ceiling), `0` provider faults, `0` capture problems, `0` pending capture timers.
  - **`6/7` cells PASSED 100%** of every aggregate, lifecycle, conservation, generator-timing, host, and native Job Object closure gate (`pool-healthy-rep1`, `pool-pressure-rep1`, `breaker-retry-rep1`, `autoscale-ramp-rep1`, `dns-no-fallback-rep1`, `dns-fallback-rep1`).
  - **All `7/7` cells PASSED 100% of required aggregate checks (`22/22`)**, including `all-five-rep1` (`20.05` vs `19.60` RPS; `0.7995` vs `0.8040` error rate).
  - **`134/136` lifecycle checks PASSED** across all 7 executed cells (`33/35` on `all-five-rep1`).
  - **Sub-millisecond physical generator precision:** worst `generatorP99Ms = 0.4859 ms` (`<= 5 ms` gate, 10x headroom) and worst `generatorMaxMs = 7.2649 ms` (`<= 50 ms` gate, 7x headroom).
  - **Host RAM, CPU, AC power, and async monitoring were completely healthy:** `2,194` resource samples, min available RAM **`3,152.14 MiB`** (`+1,104.14 MiB` above the `2,048 MiB` gate, max `3,321.63 MiB`), `12` CPUs, `174/174` AC `Online` proofs, max resource gap **`309.09 ms`** (`<= 1,000 ms`), max power gap **`1,018.00 ms`** (`<= 2,000 ms`), max power helper **`43.97 ms`**.
  - **Native Job Object containment & cleanup 100% clean on all `7/7` cells:** `verified: true`, `activeProcesses: 0`, `rootExited: true`, `readersJoined: true`, `scopeClosed: true`, `forceUsed: false`, shim exit `0`.
  - **All integrity & historical baselines preserved:** `41/41` manifest hashes verified (`47,735,602` bytes), `25` durable async writes + `7` cooperative raw replays recorded, `7/7` cell bindings/terminals/replays/evaluations recomputed bit-for-bit identically, Stage 8 frozen protocol (`1baef714...`), V20 qualified baseline (`50643b7d...`), and V21 failed run1 (`13/13` files) untouched.

- **Why the run stopped on cell 6 (`all-five-rep1`):**
  - Strictly **two lifecycle tolerance checks** failed on `all-five-rep1`:
    1. `LIFECYCLE_TOLERANCE:dns.cacheMisses` (`observed: 11`, `predicted: 5`, `tolerance: 5`)
    2. `LIFECYCLE_TOLERANCE:retry.endTokens` (`observed: 10`, `predicted: 3.0`, `tolerance: 2`)
  - Forensic analysis of `cell-6-raw.json` and `acceptance-campaign.proposed.json` proves **neither failure is a simulator accuracy defect, host resource issue, or harness bug**. Both are **evaluator metric-definition / boundary-aliasing artifacts** in the newly authored V21/V22 acceptance rules.

---

## 2. Per-Cell Physical Results (Cells 0–6 of 14)

| # | Cell ID | Tier | Agg. | Lifecycle | Throughput (Obs / Pred) | Error Rate (Obs / Pred) | p50 / p95 ms (Obs vs Pred) | Gen p99 / max ms | Wakeup Regs (FB) | Job Closure | Result |
|---:|---|---|---:|---:|---|---|---|---|---:|---|---|
| 0 | `pool-healthy-rep1` | FULL | 4/4 | 12/12 | 100.00 / 100.00 | 0.0000 / 0.0000 | 6.33 / 6.68 vs 6 / 6 | 0.299 / 6.828 | 8,401 (0) | Clean (0) | **PASS** |
| 1 | `pool-pressure-rep1` | SAT | 2/2 | 12/12 | 24.95 / 24.95 | 0.7339 / 0.7339 | 132.01 / 140.57 (diag) | 0.486 / 6.961 | 7,447 (0) | Clean (0) | **PASS** |
| 2 | `breaker-retry-rep1` | SAT | 2/2 | 24/24 | 20.30 / 20.35 | 0.7835 / 0.7829 | 121.97 / 222.58 (diag) | 0.467 / 7.265 | 7,349 (0) | Clean (0) | **PASS** |
| 3 | `autoscale-ramp-rep1` | FULL | 4/4 | 17/17 | 100.00 / 100.00 | 0.0000 / 0.0000 | 25.37 / 25.95 vs 25 / 25 | 0.461 / 5.565 | 7,765 (0) | Clean (0) | **PASS** |
| 4 | `dns-no-fallback-rep1` | FULL | 4/4 | 18/18 | 84.85 / 84.90 | 0.1515 / 0.1510 | 6.38 / 6.73 vs 6 / 6 | 0.295 / 4.149 | 7,828 (0) | Clean (0) | **PASS** |
| 5 | `dns-fallback-rep1` | FULL | 4/4 | 18/18 | 96.95 / 96.95 | 0.0305 / 0.0305 | 6.36 / 6.70 vs 6 / 6 | 0.232 / 5.570 | 8,316 (0) | Clean (0) | **PASS** |
| 6 | `all-five-rep1` | SAT | 2/2 | 33/35 | 20.05 / 19.60 | 0.7995 / 0.8040 | 153.47 / 159.97 (diag) | 0.319 / 4.852 | 5,685 (0) | Clean (0) | **FAIL (2 lifecycle)** |

Cells 7–13 (repetition 2 of all 7 families) were not executed due to fail-fast stop after cell 6.

---

## 3. Forensic Root-Cause Diagnosis of the 2 Failing Checks on `all-five-rep1`

### Root Cause 1 — `LIFECYCLE_TOLERANCE:dns.cacheMisses` (`observed: 11`, `predicted: 5`, `tolerance: 5`)

**Exact mechanism (boundary aliasing at `arrivalPeriod === lookupLatencyMs === 10.0 ms`):**
- All three DNS families (`dns-no-fallback`, `dns-fallback`, `all-five`) send arrivals every **`10.0 ms`** (`100 RPS`) with DNS `ttlMs = 4,000 ms` and `lookupLatencyMs = 10.0 ms`.
- On the ideal discrete-event simulator clock, a cache miss at `t = 4005.000 ms` starts a `10.000 ms` lookup that resolves at exact `t = 4015.000 ms`, finishing **before** the next arrival at `t = 4015.000 ms` by tie-breaking order. Therefore the simulator predicts **`coalescedWaiters = 0`** and **`cacheMisses = 5`** (5 upstream refreshes at `4015, 8025, 12035, 16045, 20055 ms`).
- On the real Windows OS clock, each `10.0 ms` DNS lookup takes **`10.05–10.2 ms`**, finishing `0.05–0.2 ms` **after** the next scheduled arrival (`+10.0 ms`). Consequently, every cache refresh catches the immediately following arrival as a coalesced waiter (`coalesced: true`).
- Direct forensic extraction from `cell-6-raw.json` (`referenceEvidence.journal`, all 11 `hit: false` `dns-resolution` events):
  1. `r400_a1` @ `4005.385 ms` (`coalesced: false`) → `r401_a1` @ `4015.190 ms` (`coalesced: true`)
  2. `r802_a1` @ `8025.118 ms` (`coalesced: false`) → `r803_a1` @ `8035.179 ms` (`coalesced: true`)
  3. `r1204_a1` @ `12045.122 ms` (`coalesced: false`) → `r1205_a1` @ `12055.268 ms` (`coalesced: true`)
  4. `r1606_a1` @ `16065.168 ms` (`coalesced: false`) → retry `r1605_a2` @ `16065.244 ms` (`coalesced: true`) + `r1607_a1` @ `16075.172 ms` (`coalesced: true`)
  5. `r2008_a1` @ `20085.176 ms` (`coalesced: false`) → `r2009_a1` @ `20095.112 ms` (`coalesced: true`)
- **Upstream cache refreshes (`cacheMisses - coalescedWaiters`) across all 3 physical DNS cells:**
  - `dns-no-fallback-rep1`: observed `10 - 5 = 5` vs predicted `5 - 0 = 5` (**exact 0.0% error**)
  - `dns-fallback-rep1`: observed `10 - 5 = 5` vs predicted `5 - 0 = 5` (**exact 0.0% error**)
  - `all-five-rep1`: observed `11 - 6 = 5` vs predicted `5 - 0 = 5` (**exact 0.0% error**)
- Because `evaluation.mjs` checked raw `dns.cacheMisses` (which sums upstream refreshes and coalesced waiters) with tolerance `5`, `dns-no-fallback` and `dns-fallback` barely passed at the cliff edge (`|10 - 5| = 5 <= 5`) while a single coalesced retry (`r1605_a2`) in `all-five-rep1` pushed raw `cacheMisses` to `11` (`|11 - 5| = 6 > 5`).

### Root Cause 2 — `LIFECYCLE_TOLERANCE:retry.endTokens` (`observed: 10`, `predicted: 3.0`, `tolerance: 2`)

**Exact mechanism (instantaneous end-of-window phase sensitivity on an oscillating breaker+retry system):**
- In `all-five-rep1`, the circuit breaker oscillates with an **identical `720 ms` cycle** in both simulator and physical execution:
  - Simulator tail: `[20115, OPEN] → [20615, HALF_OPEN] → [20665, CLOSED] → [20835, OPEN]` (`20835 - 20115 = 720 ms`).
  - Physical tail: `[19745, OPEN] → [20245, HALF_OPEN] → [20295, CLOSED] → [20465, OPEN] → [20965, HALF_OPEN]` (`20465 - 19745 = 720 ms`).
- During each `500 ms` `OPEN` breaker interval, failures are `CIRCUIT_OPEN` (policy-suppressed, consuming `0` retry tokens) while `100 RPS × 0.5 s = 50` first-attempt arrivals deposit `+10.0` tokens, completely refilling the `burstAllowance = 10` token bucket from `0` to `10`.
- A `~350 ms` cumulative phase shift acquired during the `t = 5–12 s` DNS outage moves the fixed observation cutoff `t = 21,000 ms` from `165 ms` into an `OPEN` interval (simulator: `endTokens = 3.0`) to the end of a `500 ms` `OPEN` interval (physical: `endTokens = 10.0`).
- **Meanwhile, every cumulative retry and breaker counter over the full `20 s` window matches within `< 3.5%`:**
  - `retry.firstAttempts`: `2000` vs `2000` (`0.0%`)
  - `retry.retriesGranted`: `371` vs `380` (`-2.4%`)
  - `retry.retriesSuppressedByBudget`: `794` vs `773` (`+2.7%`)
  - `retry.amplificationRatio`: `1.1855` vs `1.1900` (`-0.38%`)
  - `retry.minTokensObserved`: `~0` vs `0` (exact)
  - `breaker.transitionsToOpen`: `9` vs `9` (exact)
  - `breaker.timeOpenMs`: `4500.2 ms` vs `4665 ms` (`-3.5%`)

---

## 4. Scientific Integrity & Recommended Next Task (Additive `V23`, Source-Only)

In strict compliance with Stage 9 governance:
- **V22 run1 stays permanently `FAILED_OR_INCOMPLETE` and consumed (`1/1`)**; all `44` saved files are preserved untouched and inventoried.
- **No silent or post-hoc threshold weakening** is performed.
- **Recommended single next task (source-only additive `V23`):**
  1. Create additive `calibration/region-lab/acceptance-v23/` (preserving Stage 8, V18–V20, V21, and V22 untouched; zero native rebuild; zero production `nest-boilerplate`/`web` edits).
  2. Apply **only two prospectively declared, scientifically sound evaluator metric refinements** in `acceptance-v23/evaluation.mjs` (keeping **every** aggregate tolerance, host RAM/CPU/AC/gap limit, generator timing limit, native Job closure gate, conservation invariant, and all other lifecycle tolerances 100% unchanged):
     - **DNS refresh check:** Replace boundary-aliased `dns.cacheMisses` tolerance check with **`dns.upstreamLookups = cacheMisses - coalescedWaiters`** (tolerance `max(2, 0.25 * predUpstreamLookups)` — actually **tighter** than V22's `±5`, testing true TTL refresh accuracy directly!), while preserving `dns.resolutionConservation`, `dns.totalResolutions`, `dns.cacheHits`, `dns.requestsSentToStaleAnswer`, `dns.authoritativeChangesExact`, and recording raw `cacheMisses` / `coalescedWaiters` as diagnostic fields.
     - **Retry token-bucket check:** Keep strict conservation checks (`retry.requestConservation`, `retry.firstAttemptsExact`, `retry.tokenBounds`, `retry.exercisedGranted`, `retry.exercisedSuppressed`) and cumulative rate/count tolerances (`retry.retriesGranted`, `retry.retriesSuppressedByBudget`, `retry.amplificationRatio`), and record instantaneous `retry.endTokens` as diagnostic-only (not a pass/fail tolerance gate on oscillating breaker+retry schedules where end-of-window sampling phase spans `[0, burstAllowance]`).
  3. Run full offline verification: source tests (including regression tests proving both V22 physical-clock failure modes are properly evaluated AND genuine DNS refresh errors / retry budget errors still fail closed), deliberate source-fault checks (`100%` detected), packet mutation tests, ESM syntax checks, 14-cell slow-I/O retention, and PowerShell review-only pass.
  4. Package a fresh **inactive** V23 `INV-01` packet + exact review report for separate exact owner physical-execution authorization.
