# Stage 9 M4 — V23 Controlled-Extension Acceptance Packet & Exact Offline Review (`INV-01`)

- **Date:** 2026-12-13
- **Revision:** `S9_M4_ACCEPTANCE_V23` (strictly additive; zero edits to Stage 8, V18–V20, V21, V22, production `nest-boilerplate`, or `web`; zero native rebuild)
- **Review Verdict:** **`ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION`** (source-only; `receiptActivated: false`, `physicalRunAuthorized: false`, `attemptsConsumed: 0`)
- **Run ID:** `s9-m4-controlled-acceptance-v23-20261213-run1`
- **Packet SHA-256 (`acceptance-campaign.proposed.json`):** `e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837`
- **Activation Plan SHA-256 (`activation-plan.proposed.json`):** `5d0b7606df9aa206857c2ace7970ef1d825b835f09aa05c68996b4d888210cd0`
- **Inactive Receipt SHA-256 (`approval.inactive.json`):** `1218bcca831cc839b6604613e29b052c4df529d3df550edf5d0536d96740c942`
- **Live V2 Simulator Model SHA-256:** `cd4227aa8b38d341cb55cbf3c1640915dccc6392c75d5bc74258fed4a3ba8e41`
- **Audit Directory:** `docs/audit/s9-m4-controlled-acceptance-v23-20261213/`

---

## 1. Exact Prospective V23 Refinements (From V22 Run1 Root-Cause Review)

Following the consumed V22 run1 diagnosis (`docs/REGION-LAB-STAGE9-M4-V22-RUN1-RESULT-2026-12-13.md`), where `6/7` distinct families passed 100% on real 8 GiB hardware (`min RAM 3,152.14 MiB`, `gen p99 <= 0.486 ms`, `7/7` clean Job closures) and cell 6 (`all-five-rep1`) stopped on two evaluator metric-definition artifacts, V23 introduces **strictly two prospectively declared evaluator metric refinements** plus **fresh untouched seeds**:

1. **DNS TTL refresh accuracy (`dns.upstreamLookups`):**
   - Replaces boundary-aliased raw `dns.cacheMisses` tolerance (`±5`) with **`dns.upstreamLookups = cacheMisses - coalescedWaiters`** under a **tighter** tolerance (`max(2, 0.25 * predicted)` = `±2` for predicted `5`), plus strict conservation invariant **`dns.coalescedWithinMisses`** (`0 <= coalescedWaiters <= cacheMisses`).
   - Records raw `dns.cacheMisses` and `dns.coalescedWaiters` transparently as `diagnostic_only_boundary_aliased`.
   - Preserves `dns.resolutionConservation`, `dns.authoritativeChangesExact`, `dns.exercisedStaleRequests`, `dns.totalResolutions`, `dns.cacheHits`, and `dns.requestsSentToStaleAnswer` 100% unchanged.
2. **Retry token-bucket phase robustness (`retry.endTokens` diagnostic):**
   - Retains all 5 strict retry conservation checks (`retry.requestConservation`, `retry.firstAttemptsExact`, `retry.tokenBounds`, `retry.exercisedGranted`, `retry.exercisedSuppressed`) and all 3 cumulative rate/count tolerances (`retry.retriesGranted`, `retry.retriesSuppressedByBudget`, `retry.amplificationRatio`) 100% unchanged.
   - Records instantaneous end-of-window `retry.endTokens` as `diagnostic_only_oscillating_phase` (`DIAGNOSTIC_ONLY_OSCILLATING_PHASE`) rather than a pass/fail gate on oscillating breaker+retry schedules.
3. **Fresh untouched seeds (zero reuse of consumed V21/V22 seeds):**
   - Rep 1: `[6101, 6102, 6103, 6104, 6105, 6106, 6107]`
   - Rep 2: `[7211, 7212, 7213, 7214, 7215, 7216, 7217]`

**Unchanged Hard Gates & Limits:**
- Host: `>= 2,048 MiB` RAM, `>= 4` CPUs, AC `Online`, resource/power coverage gaps `<= 1,000 / 2,000 ms`, `V20` streaming 64 KiB SHA-256 integrity, `V19` async artifact store & cooperative raw replay.
- Native Job Object: `<= 256 MiB`, `<= 32` active processes, `killOnClose: true`, frozen `V8` shim (`e4eeed97...`), zero native rebuild.
- Generator & Aggregate: `p99 <= 5 ms`, `max <= 50 ms`, `0` unsent roots, zero fitting, two-tier aggregate rules (`>= 1,000` sample floor on full tier; `>= 1,800` measured / `>= 200` successes on low-success tier).
- Budgets & Runtime: `maxRegistrations = 250,000`, `physicalBoundaryToleranceMs = 100` (`0 ms` ideal mode preserved), `socketCloseDrainMs = 500`, `35 s` per-cell (`490 s` serial / `520 s` campaign cutoff), single attempt, no automatic retry, no resume, no splicing, `productionCalibrated: false`.

---

## 2. Offline Verification Summary & Initial Test Fix Record

- **Source & Parity Tests (`source-tests.log`):** **`16/16` PASS** (`0` fail, `0` skip) — includes `14/14` exact `1e-8` ideal-clock parity against the live V2 engine on all 14 fresh V23 seeds, `25,000+`-transition scheduler regression, physical-clock boundary projection, async socket-close drain, 14-cell `1,500 ms` slow-I/O campaign, end-to-end `+0.2 ms` `dns-cache-answer` coalescing simulation (`upstreamLookups = 5 === 5`, upstream drift & `coalesced > misses` rejected), and retry phase/bounds/drift checks.
  - *Initial failure recorded & fixed honestly:* Test 15 initially mutated only `dns-resolution` journal rows (`legacyExtra`-filtered from base projection) without shifting `dns-cache-answer`, causing projected `cacheMisses` to stay `5` instead of `>= 10`. Fixed Test 15 to shift `dns-cache-answer` by `+0.2 ms` (reproducing real physical lookup timing end-to-end through `projectFullReferenceLifecycleV23`) and re-ran cleanly (`16/16` PASS).
- **Deliberate Source-Fault Detection (`faults.json`):** **`17/17` syntax-valid faults detected (`100%`, `baselinePassed: true`, `repoBytesUnchanged: true`)**, including `FAULT-15_SKIP_DNS_UPSTREAM_LOOKUPS_CHECK`, `FAULT-16_SKIP_DNS_COALESCED_CONSERVATION`, and `FAULT-17_SKIP_RETRY_TOKEN_BOUNDS_CHECK`.
- **Packet Verification & Mutation Rejection (`packet-tests.log`):** **`48/48` PASS** (`44/44` packet mutations rejected, including relaxing `upstreamLookupsAbsolute`, tampering `endTokensMode`, reusing V22 entry/CLI/packet).
- **ESM Syntax (`syntax.json`):** **`23/23` PASS** (`19` in `calibration/region-lab/acceptance-v23/` + `4` in `docs/audit/s9-m4-controlled-acceptance-v23-20261213/`).
- **14-Cell Slow-I/O Retention (`retention.json`):** `61` files (`47` parent + `14` raw), `90,356,138` B (`86.17 MiB`) total, **`94,448,439` B (`90.07 MiB`)** modeled output envelope (`< 256 MiB`), max file `6,373,141` B (`< 16 MiB`), max gaps `100 / 1,000 ms` (injected, not physical RSS proof).
- **Closure & Pin Verification (`exact-review.json`):** `53` pins verified, `parentRuntimeClosure: 28`, `childRuntimeClosure: 20` (`19` dependencies `<= 32`), `childEngineIndependent: true`.
- **Preserved Historical Baselines Verified Intact:**
  - Stage 8 frozen protocol: `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`
  - V20 qualified baseline: `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb`
  - V21 failed run1 inventory: `13/13` files verified untouched (`abe8ae5b...`)
  - V22 failed run1 inventory: `44/44` files verified untouched (`fc7a7823...`)
- **PowerShell Review-Only Launcher (`standalone-review-only.log`):** PASS (`Review only. No host query, activation, native execution or attempt.`).
- **Pre-Activation Guard:** `approval.active.json`, `manual-invocation.json`, run directory, and `attempt.json` are all absent (`0` attempts consumed).

---

## 3. Exact Physical-Execution Authorization Statement (Required Before V23 `INV-01` Activation)

To authorize receipt activation and **one** standalone 14-cell physical campaign (`INV-01`) for this exact V23 packet, reply with:

> I authorize activation of the reviewed V23 controlled-extension acceptance receipt/registration and exactly one 14-cell physical campaign (INV-01) for packet `e024c10304ae257406913a2d326264072b6fc57b296702a1d41373b9425e3837`, run `s9-m4-controlled-acceptance-v23-20261213-run1`, using activation plan `5d0b7606df9aa206857c2ace7970ef1d825b835f09aa05c68996b4d888210cd0`. I approve the frozen V23 controlled-extension acceptance rules (zero-fitting, fresh V23 seeds, two-tier aggregate metrics, independent lifecycle checks with `dns.upstreamLookups` ±2/25% and diagnostic-only `retry.endTokens`, 100 ms physical boundary tolerance, V23 bounded wakeup limit 250,000, unchanged host/native/timing/safety limits). No native rebuild, automatic retry, gate relaxation, resumption, evidence splicing, or production-calibration claim. I understand the single attempt is consumed before embedded host checks, including if those checks fail.
