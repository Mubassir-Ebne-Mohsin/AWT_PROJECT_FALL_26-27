# StressForge Stage 9 M3c — Shared Retry Budgets Handoff (2026-12-08)

- **Milestone:** Stage 9 M3c — Shared Retry Budgets ONLY (`schemaVersion = 2`, `engineContract = "region-lab-event-v2-draft"`)
- **Status:** **IN PROGRESS** — awaiting Codex independent review (do not self-close M3c or start M3d)
- **Author:** Antigravity (solo, no subagents)
- **Authoritative Contract:** `docs/REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md` §4.3 (`01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9`) & `docs/REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md` (`ebbb50c5147cf8b3d5e3bb607fe2d0c39b685e26f1d19fe47f4d6c284b8c3192`)
- **Audit Evidence JSON:** `docs/audit/region-lab-stage9-m3c-20261208/m3c-verification.json`
- **Calibration Status:** `productionCalibrated: false` (uncalibrated discrete-event model; no physical measurements, live infrastructure, native compilation, deployment, commit, or push)
- **Disabled Scope:** M3d (`autoscaleControllers`) and M3e (`dnsFailover`) remain explicitly disabled and rejected with `EXTENSION_NOT_IMPLEMENTED`.

---

## 1. Summary of M3c Implementation

1. **Strict Schema & Semantic Validation (Backend + Web + Nest DTO Pipes):**
   - `retryBudgets` accepts up to `8` budgets per V2 scenario (`RETRY_MAX_COUNT_EXCEEDED`), enforcing unique `scope` keys (`RETRY_DUPLICATE_SCOPE`), active region membership (`RETRY_INACTIVE_REGION`), existing operation IDs (`RETRY_UNKNOWN_OPERATION`), `initialTokens <= burstAllowance` (`RETRY_INITIAL_EXCEEDS_BURST`), global ID uniqueness across nodes/edges/outage/breakers/budgets (`DUPLICATE_GLOBAL_ID`), bounded numbers (`maxRetryRatio` `0..1`, `burstAllowance`/`initialTokens` `0..10000`, `minRetriesPerSecond` `0..100`), and jitter enum (`"none" | "equal" | "full"`).
   - All validation rules are enforced on **all declared budgets including `enabled: false`**.
   - `CreateRegionDto`, `PatchRegionDto`, and `ValidateRegionDto` accept valid M3c V2 scenarios while keeping M3d (`autoscaleControllers`) and M3e (`dnsFailover`) explicitly rejected with `EXTENSION_NOT_IMPLEMENTED`.
   - Visual-only `label` fields are stripped in `stripVisualMetadataV2` (backend) and `stripVisualMetadata` (web) so renaming a budget preserves scenario hashes/fingerprints.

2. **Deterministic Token-Bucket Engine (`retry-budget.ts` + `regional-engine-v2.ts`):**
   - **R5 Floating-Point Tolerance:** `RETRY_TOKEN_EPS = 1e-12` (`tokens >= 1 - 1e-12`) prevents IEEE-754 drift (e.g., `10 * 0.1 = 0.9999999999999999`) from falsely denying earned retries while keeping `9 * 0.1 = 0.9` denied; deduction clamps at `Math.max(0, tokens - 1)`.
   - **Jitter Owner Precedence:** Matching enabled budgets are ordered strictly by specificity (`operation > region > global`). The single highest-specificity matching budget owns deterministic backoff jitter (`"none" | "equal" | "full"`) sampled from the isolated `"v2:retry-jitter"` stream via `uniform(seed, "v2:retry-jitter", rootKey, attempt)`.
   - **Check Ordering:** Policy suppression (`!idempotent || attempt >= maxAttempts || DEADLINE || CIRCUIT_OPEN` -> `retriesSuppressedByPolicy`) -> deadline check strictly **before** token consumption (`nowMs >= deadlineMs || retryAtMs >= deadlineMs` -> `retriesSuppressedByDeadline`, zero tokens consumed) -> atomic all-or-nothing multi-budget lazy refill & deduction (`retriesSuppressedByBudget` incremented only on failing budget(s); zero partial deduction on passing siblings).
   - **Zero-Timer Lazy Refill & Owner-Confirmed UD-05 Telemetry:**
     - `minRetriesPerSecond` is applied lazily via `advanceRefillSegment` with **zero added timer events** (`retryBudgetEvents = 0`; `estimateRegionalEventsV2` and `diagnostics.processedEvents` unchanged).
     - Token state carries continuously through warmup `[0, warmupMs)`.
     - Reported counters (`firstAttempts`, `retriesRequested`, `retriesGranted`, `retriesSuppressedByBudget`, `retriesSuppressedByDeadline`, `retriesSuppressedByPolicy`) cover measurement-window roots `[warmupMs, end)` only.
     - `minTokensObserved` initializes from the carried balance at `t = warmupMs` (applying lazy refill up to `warmupMs` first, triggered in the existing V1 warmup marker and lazily on first access `>= warmupMs`), tracks every balance update in `[warmupMs, end)`, and includes the exact `endTokens` balance at `t = end` (applying lazy refill up to `end` strictly before any post-`end` drain mutation). Warmup-only dips and post-`end` drain drops are excluded.

3. **Worker Validation, Results, Comparison, Exports, and Web UI:**
   - `worker/region-result.ts` enforces exact 12-key schema, `budgetId` bijection, exact `scopeKind`/`scopeTarget`, integer counters, `retriesGranted + retriesSuppressedByBudget + retriesSuppressedByDeadline <= retriesRequested`, exact `amplificationRatio`, `0 <= minTokensObserved <= endTokens <= burstAllowance`, disabled-budget zero/initial parity, and exact population conservation (`firstAttempts === pop.offeredRequests` and `firstAttempts + retriesGranted === pop.attempts`) against `summary` (`global`), `origins[r]` (`region`), or `operations[op]` (`operation`).
   - `region-policy.ts` includes `"v2/retry-budget"` in `codeDigest(2)` without changing `codeDigest(1)`.
   - `region-results.service.ts` adds `"retries"` to `inspect()`, includes enabled retry budgets in `foundation()` so policy experiments surface `policyExperimentDelta`, and renders an uncalibrated M3c section in PDF `report()`.
   - Web editor (`editor-model.ts`, `regional-canvas.tsx`, `region-lab.tsx`, `region-lab.css`) adds undoable `ADD_RETRY_BUDGET` / `UPDATE_RETRY_BUDGET` / `REMOVE_RETRY_BUDGET` commands, typed **Shared retry budgets (M3c)** editor controls, Run view `"retries"` recorded view + telemetry table, and narrows disabled extension placeholders from 3 to 2 (M3d–M3e).

---

## 2. Owner-Approved Pre-M3c Test Assertion Updates (6 Groups)

All existing coverage, invalid-schema checks, and M3d–M3e `EXTENSION_NOT_IMPLEMENTED` rejections were preserved; only obsolete assertions that listed `retryBudgets` / `retry_budget` as unimplemented were narrowed to M3d–M3e:

1. `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.spec.ts` (M3d–M3e rejection loop)
2. `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/circuit-breaker.spec.ts` (M3d–M3e rejection loop)
3. `web/tests/region-lab-m2-editor.test.cjs` (`M3_EXTENSION_PLACEHOLDERS.length`: `3 -> 2`)
4. `web/tests/browser/region-lab-m2-editor.spec.ts` (`.rl-palette-extensions button` count: `3 -> 2`)
5. `web/tests/region-lab-m3a-pool.test.cjs` (M3d–M3e rejections, 2 placeholders, SSR `"Unavailable until M3"` `6 -> 4`)
6. `web/tests/region-lab-m3b-breaker.test.cjs` (M3d–M3e rejections, 2 placeholders, SSR `"Unavailable until M3"` `6 -> 4`)

---

## 3. Reproducible Verification Results

| Check | Command | Result |
| --- | --- | --- |
| Backend TypeScript | `pnpm --dir nest-boilerplate/nest-boilerplate exec tsc -p tsconfig.build.json --noEmit` | **PASS** (exit 0) |
| Backend ESLint | `pnpm --dir nest-boilerplate/nest-boilerplate exec eslint --max-warnings 0 <8 M3c backend source files>` | **PASS** (0 errors, 0 warnings) |
| Backend Region Lab Jest | `pnpm --dir nest-boilerplate/nest-boilerplate exec jest --runInBand src/modules/region-lab/` | **PASS** (**10/10 suites, 188/188 tests**, incl. 9 M3c tests + R1 regressions) |
| Web TypeScript | `pnpm --dir web exec tsc --noEmit --incremental false` | **PASS** (exit 0) |
| Web ESLint | `pnpm --dir web exec eslint --max-warnings 0 <4 M3c web source files>` | **PASS** (0 errors, 0 warnings) |
| Web Unit Tests | `pnpm --dir web test` | **PASS** (**642/642 tests**, incl. 4 new M3c tests) |
| Stage 8 Protocol Pins | `node calibration/region-lab/v6-cli.mjs --verify-protocol` | **PASS** (`verified: true`, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`) |

---

## 4. Baseline-Gated Deliberate Source Fault Checks (8/8 Detected)

Executed with clean baselines passing first (`backend=0`, `web=0`), verifying runtime test failure (`isCompileError: false`) and byte-identical restoration (`sha256After === sha256Before`) for all 8 faults:

| Fault ID | Target File | Injected Fault | Exit | Compile Error | Detected | Restored |
| --- | --- | --- | --- | --- | --- | --- |
| `F1_EPSILON_BOUNDARY` | `engine/v2/retry-budget.ts` | Drop `RETRY_TOKEN_EPS` (`tokens >= 1`) | 1 | `false` | `true` | `true` |
| `F2_JITTER_PRECEDENCE` | `engine/v2/retry-budget.ts` | Invert jitter owner (`matching[length-1]`) | 1 | `false` | `true` | `true` |
| `F3_ATOMIC_DEDUCTION` | `engine/v2/retry-budget.ts` | Partial token deduction on passing sibling when vetoed | 1 | `false` | `true` | `true` |
| `F4_DEADLINE_BEFORE_TOKEN` | `engine/v2/retry-budget.ts` | Skip Check 4 deadline check before token consumption | 1 | `false` | `true` | `true` |
| `F5_UD05_WARMUP_DIP_LEAK` | `engine/v2/retry-budget.ts` | Leak warmup-only dip into `minTokensObserved` | 1 | `false` | `true` | `true` |
| `F6_UD05_DRAIN_LEAK` | `engine/v2/retry-budget.ts` | Leak post-`end` drain drop into `minTokensObserved` | 1 | `false` | `true` | `true` |
| `F7_WORKER_POPULATION_CONSERVATION` | `worker/region-result.ts` | Bypass `firstAttempts === pop.offeredRequests` check | 1 | `false` | `true` | `true` |
| `F8_WEB_DUPLICATE_SCOPE_CHECK` | `web/src/lib/region-lab/contract.ts` | Bypass `RETRY_DUPLICATE_SCOPE` validation | 1 | `false` | `true` | `true` |

---

## 5. Exact File SHA-256 Pins

### Created M3c Files
| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/retry-budget.ts` | 11652 | `7bd769ce81bfe79428cee87ea7c745f290cada14370037b62c31b48e3cccf381` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/retry-budget.spec.ts` | 56304 | `2310e736f3fdcece1e6ab0327b46816984a9deb43d30018b0c51340787dae902` |
| `web/tests/region-lab-m3c-retry.test.cjs` | 8527 | `e8e52bc07f6f7cbabf061cc7750d7a514debb6cf9de6509fa3cef87f8b6d165d` |

### Modified M3c Source Files
| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/scenario-v2.ts` | 50789 | `e64c674abd16e20b0b090dc4dd69f397a89ce275c79ea6aa6e3884dbaf49cf31` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/regional-engine-v2.ts` | 54563 | `0a909edea3acdd0ab415aac2c99be7f5098b1385b563570fb112051fb9f5590e` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.dto.ts` | 2347 | `2a9c988252d5fb7fbbf0a0519a9b55f99eb1fcc215451579faa81021a051b400` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region-policy.ts` | 10102 | `4f7710d85fd5c241c8015518c260458192bce884a041fb5ca6559920bcdfd76c` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-result.ts` | 33265 | `a88166e34105ebe6247dd4cf7cb08cc8a762244899a9a08a940f410183d10e62` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-result.dto.ts` | 2928 | `03616ab4df13e34baa30bd0390adb681942f875db8d67d8fb618d96d718fbf1b` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/results/region-results.service.ts` | 19900 | `eb9c9060784e155c944cebb6e984425fa01d88d2614fc82d984edacc08f360b8` |
| `web/src/lib/region-lab/contract.ts` | 58654 | `f81d3741e8e7c8f76d2819bdb99aa7bb31d2aa2ac37817dbccba9933447468e6` |
| `web/src/lib/region-lab/editor-model.ts` | 79042 | `736abb022552ed3ddde896f71ad07796323b8706e3a538f7675d259aa4a7bef5` |
| `web/src/components/region-lab/regional-canvas.tsx` | 39282 | `704ad8e094409dca5c4a8491216c895abebc1203c8f1dbc5fc5b90313bc3a284` |
| `web/src/components/region-lab/region-lab.tsx` | 83499 | `57f1c5e6f9cbf5ac4dc7c02ac4be13827430471549234902f90af51b64dfbf00` |
| `web/src/styles/region-lab.css` | 20436 | `4be825facc5432c7af72b9c5910ef1ab61b6d3aa6c0bf3de510266dcf5e2e233` |

### Owner-Approved Pre-M3c Test Updates
| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.spec.ts` | 49650 | `34b6c4020b9cf5798bb82770cdf54f00886846f2b243e79441202323786f82e6` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/circuit-breaker.spec.ts` | 70098 | `f93f9e06b64bee9f60b212488243b604bf2cf8adeb577364ce21e5a5b222a8a8` |
| `web/tests/region-lab-m2-editor.test.cjs` | 56612 | `0f0e79e106e124819ac062107f90bcc36ee6ad3467a6135bdc52b5295344e160` |
| `web/tests/browser/region-lab-m2-editor.spec.ts` | 30465 | `6a5c87f6cd66f73b60714ee4c902d68b312c06edca27d0ef2686ba1964dff914` |
| `web/tests/region-lab-m3a-pool.test.cjs` | 20532 | `62873f1620a162efa99a68e5ee451180ece6da35440d6ea266c63c1a8fe6e79e` |
| `web/tests/region-lab-m3b-breaker.test.cjs` | 14624 | `f7afcf4a3e55c3983b5e37ff560009950d17824597f4d98579d00af5bf403753` |

### Preserved Frozen / Prior-Milestone Pins (Unchanged)
| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `nest-boilerplate/nest-boilerplate/dist/modules/region-lab/engine/regional-engine.js` | 11227 | `ef637eddbef20e20cace9ff30a822f2e11cefc30dfe92b9c92cf9a138941e98e` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/regional-engine.ts` | 11403 | `405f78f69c463b5c344aac0972e5b7c7e204a77ddbe6a48a3f2a9a9170d8590d` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/connection-pool.ts` | 18760 | `2023fdf29a9e34d3d2066cddf9557ff3359e8192764cfab6a5bf20b7556e0b09` |
| `nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/circuit-breaker.ts` | 11480 | `b24aaf60cca0d00416e3c88d6119c2fd695bc2623a2a27e73583e0e3d07cc5a4` |

---

## 6. Explicit Limitations & Remaining Boundaries

- **Uncalibrated model (`productionCalibrated: false`):** Shared retry budgets model idealized deterministic token-bucket refill, scope precedence, and jitter strategies; they do not represent physical network retry storms, client SDK thread scheduling, or calibrated production hardware.
- **Offline source verification only:** No live browser Playwright execution, live PostgreSQL/Redis server runs, native compilation, deployment, commit, or push was performed under this authorization.
- **M3d–M3e disabled:** Autoscaling controllers (`M3d`) and DNS-aware failover (`M3e`) remain unimplemented and fail closed (`EXTENSION_NOT_IMPLEMENTED`).
- **Next step:** Independent review by Codex on M3c before marking M3c complete or starting M3d.

---

## 7. Narrow R1 Review Correction (2026-12-08)

Addressed Codex finding **R1 (P2)** from `docs/CODEX-STAGE9-M3C-REVIEW-2026-12-08.md` across **exactly 2 backend files** (all other 25/27 submitted pins remain byte-for-byte unchanged):

- **`nest-boilerplate/nest-boilerplate/src/modules/region-lab/worker/region-result.ts`** (`33265` B, SHA-256 `a88166e34105ebe6247dd4cf7cb08cc8a762244899a9a08a940f410183d10e62`):
  1. **Exact terminal-failure partition:** `rb.retriesSuppressedByPolicy + (rb.retriesRequested - rb.retriesGranted) === pop.failedRequests` across `global`, `region`, and `operation` scopes (holds identically for sole and overlapping enabled budgets, across drain, and on zero-population scopes, while preserving the deliberate veto-only rule on `retriesSuppressedByBudget`).
  2. **Non-retryable policy lower bound:** `rb.retriesSuppressedByPolicy >= (pop.failures?.DEADLINE ?? 0) + (pop.failures?.CIRCUIT_OPEN ?? 0)`.
  3. **Configured per-operation attempt-limit & idempotency upper bound:** `rb.retriesRequested <= maxScopeRetryRequests && rb.retriesGranted <= maxScopeRetryRequests`, derived from `view.operations[op.id].offeredRequests * (op.idempotent ? Math.max(0, op.retry.maxAttempts - 1) : 0)` for `global`, `pop.offeredRequests * opRetryCap(opDef)` for `operation`, and `Math.min(pop.offeredRequests * maxOpCap, globalRetryCap)` for `region`.
- **`nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/v2/retry-budget.spec.ts`** (`56304` B, SHA-256 `2310e736f3fdcece1e6ab0327b46816984a9deb43d30018b0c51340787dae902`):
  - Added Test 9 (`R1 regression`) covering both exact Codex counterexamples (`retriesSuppressedByPolicy = 1400` and `retriesRequested = retriesSuppressedByDeadline = 1_000_000_000` on 400 healthy roots, plus tight `+1` rejections), zero-population active-region controls + tamper rejections, non-idempotent operation failure bounds, non-retryable `DEADLINE` lower bound, and overlapping enabled budgets (passing global + vetoing operation verifying strict `<` on global's own outcome sum still validates cleanly while tampering is rejected).

### R1 Baseline-Gated Deliberate Source Fault Checks (3/3 Detected; 11/11 Combined)
| Fault ID | Target File | Injected Fault | Exit | Compile Error | Detected | Restored |
| --- | --- | --- | --- | --- | --- | --- |
| `F9_R1_TERMINAL_FAILURE_PARTITION_BYPASS` | `worker/region-result.ts` | Bypass `policy + (requested - granted) === pop.failedRequests` | 1 | `false` | `true` | `true` |
| `F10_R1_NON_RETRYABLE_POLICY_FLOOR_BYPASS` | `worker/region-result.ts` | Bypass `policy >= DEADLINE + CIRCUIT_OPEN` | 1 | `false` | `true` | `true` |
| `F11_R1_PER_OP_ATTEMPT_LIMIT_BYPASS` | `worker/region-result.ts` | Bypass `retriesRequested/Granted <= maxScopeRetryRequests` | 1 | `false` | `true` | `true` |

### R1 Re-Verification Results
- Backend `tsc -p tsconfig.build.json --noEmit`: **PASS** (exit 0)
- Backend 8-file `eslint --max-warnings 0`: **PASS** (0 errors, 0 warnings)
- Backend Jest `src/modules/region-lab/`: **PASS** (**10/10 suites, 188/188 tests**)
- Stage 8 `node calibration/region-lab/v6-cli.mjs --verify-protocol`: **PASS** (`verified: true`, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`)
- Web files: **0 edits** (prior verified 642/642 web tests, non-incremental `tsc`, and 4-file `eslint` remain byte-identical).
- **Status:** **M3c IN PROGRESS** — ready for Codex narrow R1 re-review; M3d–M3e remain disabled (`EXTENSION_NOT_IMPLEMENTED`).
