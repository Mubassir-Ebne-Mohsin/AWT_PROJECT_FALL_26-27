# Stage 9 M4 Controlled-Extension Numerical Acceptance Protocol & Inactive V21 Packet (`OFF-01`)

Date: 2026-12-13 (Asia/Dhaka). **ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION (SOURCE-ONLY PREPARATION COMPLETE).**
**Stage 8:** `COMPLETE` (`productionCalibrated: false`, frozen protocol `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0` verified live).
**V20 Runtime/Load Prerequisite:** `CONSUMED & RUNTIME_LOAD_QUALIFIED` (`s9-m4-workload-v20-20261213-screen1`, packet `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb` — preserved untouched, NOT repeated).
**M4:** `ACTIVE` | **Stage 9:** `INCOMPLETE` | **Physical Execution Performed:** `false` | **Receipt Activated:** `false` | **Attempts Consumed:** `0`.

---

## 1. Exact Registration & Provenance Identities

| Item | Verified Value / SHA-256 |
| --- | --- |
| Revision / Format | `S9_M4_ACCEPTANCE_V21` / `S9_M4_ACCEPTANCE_V21_PROPOSAL` |
| Run ID | `s9-m4-controlled-acceptance-v21-20261213-run1` |
| Inactive Packet (`acceptance-campaign.proposed.json`, `3,781,970` B) | `abe8ae5b105c23a675498bf8e8dd79bd9dadcb2cc20ff8c56176f3441f52258f` |
| Activation Plan (`activation-plan.proposed.json`) | `d0282c253c8df4f01def6af1fafe36cb17b02aaf6a5196728ebe7c54434761b6` |
| Inactive Receipt (`approval.inactive.json`) | `58d66da4e7bea913e365bb8987821698dc6130179c768372b0686134b82d957b` |
| Live V2 Engine Binding (`modelSha256`) | `cd4227aa8b38d341cb55cbf3c1640915dccc6392c75d5bc74258fed4a3ba8e41` |
| Frozen Stage 8 Protocol (`protocolSha256`) | `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0` |
| Qualified V20 Prerequisite Packet (`v20QualifiedPacketSha256`) | `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb` |
| Pinned Native Shim (`WindowsWireShimV8Build2`, unchanged — zero rebuild) | `e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f` |
| Pinned Files / Runtime Closures | `49` pins; parent closure `26` modules (`acceptance-v21/cli.mjs`); child closure `20` modules (`19` deps `<= 32`, `acceptance-v21/child.mjs`) |
| Child Production-Engine Independence | **`true`** (zero imports from `nest-boilerplate`, `regional-engine-v2.ts`, `prediction-adapter.mjs`, `shared-arrival-binding.mjs`, `exact-family-mapping`, `typescript`, or `zod`) |

Audit directory: `docs/audit/s9-m4-controlled-acceptance-20261213/` (`acceptance-campaign.proposed.json`, `activation-plan.proposed.json`, `approval.inactive.json`, `package-verification.json`, `exact-review.json`, `retention.json`, `faults.json`, `syntax.json`, `source-tests.log`, `packet-tests.log`, `standalone-review-only.log`, `Run-ControlledAcceptance.ps1`).

---

## 2. Frozen 7-Family Protocol & `OD-01` Baseline Design

- **Fitting policy (`OD-01` baseline):** `ZERO_FITTING_NO_TUNING_PRE_REGISTERED` (`fittingPerformed: false`). All 14 deterministic simulator predictions (`prediction`, `predictedSummary`, `predictedExtensions`) are computed and frozen in the packet before any physical observation. If physical results later show systematic model discrepancy requiring fitting, that requires a separately reviewed and authorized disjoint fitting + held-out campaign (`INV-01B`).
- **Fixed 14-cell serial matrix (`7` families × `2` fresh-seed repetitions):**
  - Window per cell: `rps: 100`, `warmupSeconds: 1`, `durationSeconds: 20`, `drainSeconds: 1`, `deadlineMs: 500`, `setupMs: 5,000`, `measurementMs: 21,000`, `drainMs: 1,000`, `cleanupMs: 5,000`, `normalMs: 1,000` (single-cell native absolute cutoff `32,000 ms <= 60,000 ms` V8 shim hard limit).
  - Seeds: Rep 1 `4721..4727`, Rep 2 `5831..5837` (`14` distinct fresh seeds, `14` distinct profile nonces).
  - Budgets: checked serial cell budget `448,000 ms` (`7.47 min`), hard campaign deadline `480,000 ms` (`8.00 min`), modeled virtual elapsed time `339.03 s` (`~5.65 min`).
- **Prospectively declared two-tier aggregate metric rules** (reconciled with `REGION-LAB-STAGE9-M4-QUALIFICATION-FOUNDATION-2026-12-09.md` without weakening the `1,000`-sample percentile floor):
  1. **`FULL_WITH_PERCENTILES`** (`pool-healthy`, `autoscale-ramp`, `dns-no-fallback`, `dns-fallback` — `1,698`–`2,000` predicted successes at `20 s`):
     - Requires `successfulSampleCount >= 1,000`, `throughputRps <= 10%` rel, `errorRate <= max(20% rel, 1 pp)`, `p50Ms <= max(15% rel, 1 ms)`, `p95Ms <= max(20% rel, 2 ms)`.
  2. **`SATURATED_LOW_SUCCESS_RATES_AND_LIFECYCLE`** (`pool-pressure`, `breaker-retry`, `all-five` — intentionally saturated `1`-connection × `40 ms` DB = `25 RPS` physical ceiling, `392`–`499` predicted successes at `20 s`, simulator `predP95 = null`):
     - Requires `measured >= 1,800`, `successfulSampleCount >= 200`, `throughputRps <= 10%` rel, `errorRate <= max(20% rel, 1 pp)`, plus full independent extension lifecycle verification; `p50Ms`/`p95Ms` are recorded as `diagnostic_only_low_success_tier` rather than claiming percentile acceptance below `1,000` samples.
- **Mandatory independent extension lifecycle verification (all 14 cells):**
  - Child runs ONLY independent reference primitives over ephemeral `127.0.0.1` loopback HTTP using `precision-wakeup-v18.mjs` (`maxSockets: 64`, `maxRequests: 64`), writes bounded raw roots + full independent lifecycle journal to `cell-<index>-raw.json` (`flag: 'wx'` + `fsyncSync`, `< 16 MiB`), and authenticates it via SHA-256 inside its compact V8-wire stdout `summary` + `done` digest (`< 4 KiB` stdout).
  - Parent verifies `cell-<index>-raw.json` via V20 64 KiB streaming SHA-256, projects complete telemetry via `projectFullReferenceLifecycle`, enforces **exact zero-tolerance conservation invariants** (pool call/population/post-drain drain, breaker `transitionsToOpen >= 1` & `transitionsToHalfOpen >= 1`, retry `retriesRequested === granted + budgetSuppressed + deadlineSuppressed` & token bounds & exercised grants/suppressions, autoscaler replica bounds & `scaleUpDecisions >= 1`, DNS hit/miss conservation & exact `authoritativeAnswerChanges` & `requestsSentToStaleAnswer >= 1`), enforces prospective physical-clock lifecycle tolerances, and enforces cross-family `dns-fallback` error-rate dominance over `dns-no-fallback` in both repetitions.
- **Unchanged safety, host, native, and discipline gates:**
  - `>= 2,048 MiB` available RAM, `>= 4` logical CPUs, AC power online, resource max gap `<= 1,000 ms`, power max gap `<= 2,000 ms`, power helper `<= 1,000 ms`, post-proof AFTER durable terminal + cooperative replay + raw verification + case persistence.
  - Generator lag `p99 <= 5 ms`, `max <= 50 ms`, `0` unsent roots, `0` late-marked-success.
  - Native Windows Job Object `256 MiB` commit / `32` processes / `killOnClose: true` / `breakawayAllowed: false` / `jobHandleInheritable: false`.
  - Artifact caps `<= 16 MiB` per file / `<= 256 MiB` total (`128` max files).
  - Fail-fast execution, `1` authorized attempt consumed before embedded host checks, zero automatic retry/resume/evidence splicing/best-run selection.
  - Even if all 14 physical cells pass, `productionCalibrated` stays **`false`** (controlled-extension acceptance is not production calibration).

---

## 3. Offline Verification Evidence & Recorded Corrections

- **Source & Parity Suite (`source-tests.log`):** **10/10 passed** (`0` failed, `0` skipped), including:
  - **14/14** independent reference cells achieving exact `1e-8` ideal-clock aggregate & full-lifecycle parity against the live V2 TypeScript engine (`regional-engine-v2.ts`), peak in-flight `<= 64`, zero leaked timers.
  - Full 14-cell injected V21 campaign with `1,500 ms` slow terminal + `1,500 ms` slow case fsync passing all checks, host coverage (`max gaps 100 / 1,000 ms`), and monitoring journal (`46` parent durable writes + `14` replays).
  - Fail-fast RAM dip `< 2,048 MiB` during slow sync, fail-fast child raw SHA-256 mismatch, evaluator negative/boundary tests, precision scheduler clock-reversal test, loopback provider ownership tests, host gate tests, and CLI/parent runtime checks.
- **Deliberate Syntax-Valid Source-Fault Suite (`faults.json`):** **12/12 detected** (`baselinePassed: true`, `repoBytesUnchanged: true`, run on disposable temp copies under `os.tmpdir()`).
  - **Initial failures preserved & corrected without weakening predicates:**
    1. Initial `evaluation.mjs` test run failed on `breaker-retry` because `retry.requestConservation` mistakenly included `retriesSuppressedByPolicy` in `retriesRequested`; fixed to match accepted M3c/V3 semantics (`retriesRequested === granted + budgetSuppressed + deadlineSuppressed`).
    2. Initial fault run caught a genuine test gap on `FAULT-01_RELAX_RAM_LIMIT` (mutated `acceptanceRulesV21.host.availableMiB`, while the initial test only checked `acceptanceLimitsV21.availableMiB`); strengthened `acceptance-v21.test.mjs` to assert `acceptanceRulesV21.host.{availableMiB,logicalCpus,acRequired}`.
    3. Second fault run caught a shadowed assertion on `FAULT-06_SKIP_BREAKER_OPEN_CHECK` (`breaker.timeOpenMs` also failed when `OPEN` transitions were stripped); strengthened test to assert `LIFECYCLE_CONSERVATION:breaker.exercisedOpen` explicitly.
- **Packet Verification & Mutation Suite (`packet-tests.log`):** **47/47 passed** (`0` failed, `0` skipped), including **40 mutated-packet rejections**, inactive receipt refusal, exact parent runtime checks, retention envelope checks, and PowerShell launcher pin checks.
- **Injected 14-Cell Slow-I/O Retention Audit (`retention.json`):** `61` files (`47` parent + `14` child raw), `16,021,744` B parent + `74,328,822` B child raw = `90,350,566` B total, max single file `6,373,141` B (`< 16 MiB`), modeled output envelope `94,440,769` B (`~90.07 MiB < 256 MiB`), max resource/power virtual gaps `100 / 1,000 ms`.
- **ESM Syntax & Review-Only Launcher:** **21/21** ESM syntax checks passed (`syntax.json`). PowerShell standalone launcher ran in default review-only mode (`standalone-review-only.log`: `verified: true`, zero host query, zero activation, zero attempt).
- **Exact Review (`exact-review.json`):** `verdict: ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION`; `approval.active.json`, `manual-invocation.json`, run directory, and attempt ledger are all absent.

---

## 4. Known Limitations

- Injected offline retention and ideal-clock parity do **not** prove physical Windows RSS/whole-Job peak, physical loopback latency jitter, or physical extension agreement on the 8 GiB RAM laptop.
- Controlled-extension acceptance (`INV-01`) tests the 7 controlled single-operation constant-service-time loopback families; it does **not** establish production calibration (`productionCalibrated: false`), M4 real-backend persistence/UI workflows (`M4-G2`), M5 performance/accessibility, M6 security/OS containment, or M7 production rehearsal.

---

## 5. Separate Physical Execution Authorization (Required Before `INV-01`)

`OFF-01` does **not** authorize activation or physical execution. If the owner chooses to authorize activating the single-use V21 receipt and running **one** standalone `INV-01` 14-cell controlled-extension acceptance campaign after independent review, the exact authorization statement is:

> I authorize activation of the reviewed V21 controlled-extension acceptance receipt/registration and exactly one 14-cell physical campaign (`INV-01`) for packet `abe8ae5b105c23a675498bf8e8dd79bd9dadcb2cc20ff8c56176f3441f52258f`, run `s9-m4-controlled-acceptance-v21-20261213-run1`, using activation plan `d0282c253c8df4f01def6af1fafe36cb17b02aaf6a5196728ebe7c54434761b6`. I approve the frozen V21 controlled-extension acceptance rules (`zero-fitting`, two-tier aggregate metrics, independent lifecycle checks, unchanged host/native/timing/safety limits). No native rebuild, automatic retry, gate relaxation, resumption, evidence splicing, or production-calibration claim. I understand the single attempt is consumed before embedded host checks, including if those checks fail.
