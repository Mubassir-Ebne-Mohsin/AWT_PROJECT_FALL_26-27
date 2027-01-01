# PASS — P13 OFFLINE RECORD-SIZE QUALIFIED FOR THE DECLARED SCHEMA (R2.1)

**Date:** 2026-12-27  
**Candidate Namespace:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/` (isolated from frozen P12)  
**R2.1 Audit Directory:** `docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/`  
**Evidence JSON:** [`qualification-evidence.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/qualification-evidence.json) (SHA-256 `6673b865b983276fa55498e7c6d3640605351c3136144dff5665384635d361a1`)

> **Scope & authorization boundary:** Source-only P13 error-code allowlist immutability fix and R2.1 offline record-size qualification. Frozen **P12** (`rl-sv-confirmatory-r1-p12`), its inactive receipt/6 templates, **R1** qualification evidence, and original **R2** report/artifacts remain byte-for-byte intact and inactive (`authorized: false`, `attemptsAuthorized: 0`). Option C storage policy remains separate from execution authorization. **Live producer compatibility remains `UNVERIFIED`.** No live engine wiring, native loading, receipt activation, execution packet creation, predictions, physical execution, commits, or pushes were performed.

---

## Five(+1) Separate Conclusions

| Dimension | Conclusion | Basis |
|---|---|---|
| **Error-Code Allowlist Immutability** | **`PASS`** | Authoritative `INTERNAL_ERROR_CODE_RE` and `INTERNAL_ALLOWED_ERROR_CODES` are strictly module-private in [`contract.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/contract.mjs#L73). `CONFIRMATORY_ERROR_CODE_RE` is a separate frozen `RegExp` copy; `CONFIRMATORY_ALLOWED_ERROR_CODES` is a frozen null-prototype read-only view (`[object ReadonlyErrorCodeSet]`, no `[[SetData]]` slot, no mutators, never leaks the private `Set`). |
| **Producer Fit** | **`PASS`** | Strict 8-key finite-number `metrics`, exact 20/21-key envelope, allowlisted ASCII error codes (`<= 27` B max allowed `PRODUCER_INPUT_HASH_INVALID`), pure `adaptConfirmatoryProducerOutcome` never throws or fabricates metrics. Enforced maxima: `1,074` B `SUCCESS` / `748` B `ERROR`. |
| **Writer Enforcement** | **`PASS`** | `writeOfflineRecord` enforces 20-key pre-hash + 21-key persisted envelopes, `recordHash` (`+80` B), UTF-8 buffer caps (`<= 16,384` B schema / `<= 2,097,152` B engine ceiling), `buf.length * 2` reservation, atomic commit, and verified `clearAdmittedRoleMarker`. |
| **Restart & Admission** | **`PASS`** | `scanAndVerifyPersistedOfflineStore` rejects unexpected envelope/metrics keys, unregistered error codes (even with matching `recordHash`), `16,385` B, and `2 MiB + 1` on reopen. `evaluateConfirmatoryPrimary` validates `metrics` in both the early 36-role loop and scoring path. |
| **Final-Marker Accounting** | **`PASS`** | Conditional `+512` B (`ADMITTED_MARKER_MAX_BYTES`) final admitted marker enforced across scenario, failure-path, admission, and `runConfirmatoryOfflineSlot` preflight with zero double-charge at `remainingOfflineRecords === 0`. |
| **Live Producer Compatibility** | **`UNVERIFIED`** | No live `enginePredict` adapter exists. [`run-confirmatory-offline.mjs:25`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-exec-r1/run-confirmatory-offline.mjs#L25) still throws `LIVE_EXECUTION_NOT_WIRED_IN_SOURCE_ONLY_CHECKPOINT`. |

---

## Before / After Reproduction — Error-Code Allowlist Mutability

Evidence: [`repro-allowlist-mutability.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/repro-allowlist-mutability.json) (`9a6d255bcf031313d8e9e8642e2972ea41dde2724d4ccee6cf1480dce993d656`).

- **Archived R2 P13 baseline (`archive-p13-r2-baseline/source/`):**
  - Before mutation: `size = 13`, `has('A'.repeat(120)) = false`, `normalizeConfirmatoryErrorCode('A'.repeat(120)) = 'ENGINE_ERROR'`.
  - After `CONFIRMATORY_ALLOWED_ERROR_CODES.add('A'.repeat(120))`: `size = 14`, `has = true`, `normalizeConfirmatoryErrorCode` accepted all 120 chars, producing an **`841`-byte** persisted `ERROR` record (**`+93` B** over `748` B; still under writer's `16,384` B cap).
  - After `CONFIRMATORY_ALLOWED_ERROR_CODES.delete('ENGINE_ERROR')`: `has('ENGINE_ERROR') = false`, and `validateConfirmatoryOfflineRecordEnvelope` rejected valid `'ENGINE_ERROR'` with `RECORD_ERROR_CODE_INVALID:RECORD`.
- **Corrected R2.1 P13 candidate (`service-variability-confirmatory-r1-p13/contract.mjs`):**
  - **All 11 direct/reflection mutation vectors threw `TypeError`:** `.add()`, `.delete()`, `.clear()`, `Set.prototype.add.call()`, `Set.prototype.delete.call()`, `Set.prototype.clear.call()`, `.has = ...`, `.size = ...`, `Object.defineProperty(..., 'add', ...)`, `Object.setPrototypeOf(..., Set.prototype)`, and `CONFIRMATORY_ERROR_CODE_RE.lastIndex = 5`.
  - `Object.isFrozen(CONFIRMATORY_ALLOWED_ERROR_CODES) === true`, `Object.isFrozen(CONFIRMATORY_ERROR_CODE_RE) === true`, prototype is `null`, `toStringTag` is `[object ReadonlyErrorCodeSet]`.
  - `forEach` yielded `13` items with `self === CONFIRMATORY_ALLOWED_ERROR_CODES` (never the private `Set`); `Set.prototype.add.call(self, ...)` threw `TypeError` on every callback invocation.
  - `size === 13`, `has('ENGINE_ERROR') === true`, and `[...view]`, `values()`, `keys()`, `entries()` stayed byte-for-byte identical to the registered 13-code list.
  - Adapter maps `'A'.repeat(120)` → `'ENGINE_ERROR'` (**`733` B** persisted, `<= 748` B); envelope, writer, and restart scanner (including a matching-`recordHash` persisted file on disk) all reject `'A'.repeat(120)` with `RECORD_ERROR_CODE_INVALID` and accept `'ENGINE_ERROR'`.
  - Independent [`byte-model.mjs`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/byte-model.mjs) defines its own frozen `REGISTERED_ALLOWED_ERROR_CODES` and `REGISTERED_ERROR_CODE_RE_SOURCE` (never derived from candidate exports) and asserts exact equality.

---

## Proven vs Measured Bounds (252 Roles / 16 Strata)

- **Design SHA-256:** `a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac` (252 unique planned roles, 16 strata, 21 persisted keys incl. `+80` B `recordHash`).
- **Independent reference max allowed error code:** `PRODUCER_INPUT_HASH_INVALID` (`27` B).
- **Verified maxima (zero difference from R2):**
  - `provenMaxSuccessBytes`: **`1,074` B** (realistic extreme valid: **`1,018` B**)
  - `provenMaxErrorBytes`: **`748` B** (fallback `'ENGINE_ERROR'`: `733` B)
  - Worst-case margin under `16,384` B: **`15,310` B**
  - Historical supporting evidence only: 912 `followup-r1` records (`144–164` B metrics-only).

---

## Six-Scenario Storage Peaks & Deltas vs Frozen P12 (64 MiB Cap)

Unchanged cap: **`67,108,864` B (64 MiB)**.

| Scenario | P12 Std Peak (B) | P13 Std Peak (B) | Std Delta (B) | P12 Worst-Failure Peak (B) | P13 Worst-Failure Peak (B) | Failure Delta (B) | Peak Step (Std / Failure) | Admitted? |
|---|---:|---:|---:|---:|---:|---:|---|---|
| **25/25** | 47,983,679 | **47,984,191** | +512 | 47,983,679 | **47,984,191** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **22/22** | 52,968,419 | **52,968,931** | +512 | 52,968,419 | **52,968,931** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **20/20** | 57,139,295 | **57,139,807** | +512 | 57,139,295 | **57,139,807** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **20/25** | 52,475,424 | **52,475,936** | +512 | 52,475,424 | **52,475,936** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **25/20** | 52,647,550 | **52,648,062** | +512 | 52,647,550 | **52,648,062** | +512 | `offline-slot-2:meta` / `offline-slot-2:fail-plus-meta` | YES |
| **15/15** | 72,551,561 | **72,551,561** | 0 | 72,682,633 | **72,682,633** | 0 | `heldout/V/0.80/3:capture` / `heldout/V/0.80/3:retained-raw-plus-meta` | **NO (REJECTED)** |

---

## Test Counts, Mutations & Original Timeout Compliance

- **P13 Confirmatory Suite ([`p13-confirmatory.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/p13-confirmatory.tap)):** **`47/47` PASS**, `0` fail, `0` skipped, **`150,791.02` ms** (`--max-old-space-size=256 --test-concurrency=1`, first run).
- **R2.1 Qualification Suite ([`qual-r2.1-tests.tap`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/qual-r2.1-tests.tap)):** **`7/7` PASS**, `0` fail, `0` skipped, **`94,626.84` ms** (`< 180,000` ms, first run; adds Test 7 covering allowlist immutability, matching-hash restart rejection, and independent reference).
- **R2.1 Mutation Suite ([`mutations.json`](file:///c:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/mutations.json)):** **`18/18` `BEHAVIORAL`**, `0` survivors, `0` syntax errors, `0` timeouts, `0` infra errors, `minTestsExecuted: 1`, `maxTestsExecuted: 1`, `totalTestsExecuted: 18`.
  - Original limits preserved: `baselineTimeoutMs: 180,000` (actual **`95,066` ms**), `syntaxTimeoutMs: 30,000`, `targetedTimeoutMs: 120,000`.
  - New mutant **`QM_18_MUTABLE_ALLOWED_ERROR_CODES_EXPORT`**: restored `freeze(new Set(INTERNAL_ALLOWED_ERROR_CODES_LIST))` and exported it directly; syntax passed (`syntaxOk: true`), Test 7 ran (`testsExecutedCount: 1`), failed with `ERR_ASSERTION` (`BEHAVIORAL`, `42,721` ms).

---

## Exact Hashes (Corrected P13 Source & R2.1 Artifacts)

### P13 Candidate Sources (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13/`)

| File | SHA-256 | Changed vs R2? |
|---|---|---|
| `contract.mjs` | `ab9ba06b7a6499d57d41f9ae7ed91508c6c72717b0af4425ce864c86b6be2d01` | YES (from `eb8cd267...`) |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` | No |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` | No |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` | No |
| `storage-store.mjs` | `eb88f0b8653d2426c815b7990e004e2a905fdb95f56eac868b9675abd0361430` | No |
| `runner.mjs` | `6b3f8e1c0e72615b5ebc8030d33e52d32ac866f520dd69c8081e287934eab3f6` | No |
| `confirmatory.test.mjs` | `116d697af461bb3c136de742cc335e108593f6be8a27a9f3097e95560e77778a` | No |

### R2.1 Artifacts (`docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2.1/`)

| File | SHA-256 |
|---|---|
| `qualification-evidence.json` | `6673b865b983276fa55498e7c6d3640605351c3136144dff5665384635d361a1` |
| `archive-p13-r2-baseline/manifest.json` | `c05be833118efeed7030f30a8eb37c9c7a897c814d6da6d7dc115607556d1e18` |
| `repro-allowlist-mutability.json` | `9a6d255bcf031313d8e9e8642e2972ea41dde2724d4ccee6cf1480dce993d656` |
| `p12-vs-p13-repro.json` | `ddd2eebbbce4d75871ad804cd216d650d9bd09470d751f34ab715a92314d3f85` |
| `byte-model.json` | `10ec0fd8069560baab0b907765b45f2ae0417313eadce0b810a431c65b650846` |
| `p13-confirmatory.tap` | `4fefd00a3286c19c96eb0ce6e96034c20eeda79e3f0acfd6dca014965bd89908` |
| `qual-r2.1-tests.tap` | `bd2d341c974d2361e76fe3ac06c9e3f8ef4a037c2023c17255c360fe31e93565` |
| `mutations.json` | `8aaff79862ec7ae166ae90842a728eb3cf5b7ae3b2b1059e8bd0bae96fc6d472` |
| `repro-allowlist-mutability.mjs` | `be334037277d2aff840683a1ba5fc1f81ab3d2e84c38e88b860c1d1bbf684191` |
| `p12-vs-p13-repro.mjs` | `01eb33c1f69970c1c45ce8af1f406c9d772ff9f1f139ebd5eb4d930adc05cefa` |
| `byte-model.mjs` | `27b5e69384958a0f1fa673d0601dfda28e86460c7f173242e3bff34a1dddf6e8` |
| `record-size-qual-r2.1.test.mjs` | `8bb56cf6e49c08c332573643e0f56a48e6d972fdcb230313d25e51be933b0010` |
| `mutation-check.mjs` | `4b9e7de9ff1bd8ccea564e9f11c068251b10fe108826d1b13b522cec75e7947c` |
| `run-qual-r2.1.mjs` | `dd6ffb8f8b4b2f92d1272cc82fd64a9e0c21ef77504a689d612bd7d94c7922fd` |

---

## Before / After Preservation & Inactivity Verification

- **Frozen P12, R1, Original R2 & Archived R2 Baseline (`beforeFrozen.ok === true`, `afterFrozen.ok === true`):**
  - P12 `packet.json` (`a72af3d5...`), `approval.confirmatory.json` (`b243cdf4...`), `verification.json` (`6534b2d8...`), `37/37` distinct pins (`badPins: 0`), `6/6` inactive templates (`badTemplates: 0`), `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent.
  - R1 report (`160d7de7...`) & evidence (`fee157c1...`) unchanged.
  - Original R2 report (`7c38d8ed...`), evidence (`8d2472d5...`), and all `15/15` files in `docs/audit/region-lab-calibration-confirmatory-record-size-qual-r2/` (`r2ArtifactBad: 0`) unchanged.
  - `archive-p13-r2-baseline/manifest.json` (`c05be833...`) unchanged.
- **Historical & Stage 8/9 preservation:**
  - `14/14` archives (`365` files, `0` bad — 13 prior + `archive-p13-r2-baseline`).
  - `599/599` protected files (`0` bad).
  - External qualified V6 DLL: `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` (read-only hash match).
  - `21/21` V9 follow-up pins (`0` bad), `912` retained follow-up records, `empirical-analysis.json` (`267a4f27...`), `attempt.slot-3.json` absent.
  - `verify-design.mjs`: `27/27` checks pass, `45/45` invalid designs rejected (`design.json` `a242cc97...`).

---

## Remaining Limitations & Next Step

- **Live producer compatibility remains `UNVERIFIED`:** No live `enginePredict` producer adapter exists yet, and `run-confirmatory-offline.mjs:25` still fails closed.
- Live parent observer, Windows `FILE_SHARE_READ` pin provider, and a fresh inactive P13 execution packet remain separate future tasks requiring explicit owner authorization.
- **Do not wire, activate, or execute without separate owner approval.**
