# Region Lab Calibration Decision & Confirmatory Study Design R1 (Verifier-Hardened V3)

**Date:** 2026-12-26  
**Revision:** `R1-VERIFIER-HARDENING-V3` (keeps `design.json` identical to `R1-SCHEDULE-BALANCE-V2`; archives `V2` in `archive-r1-v2/` and `v1` in `archive-r1-initial/`)  
**Status:** `PROPOSED_DESIGN_ONLY_NOT_EXECUTABLE_OR_REGISTERED` (documentation, design data & offline validation only — **zero** live predictions, simulations, physical captures, probes, native builds/loads, receipt activations, commits, or pushes)  
**Design JSON (unchanged from V2):** `docs/audit/region-lab-calibration-confirmatory-design-r1/design.json` (`a242cc97077bb4840dc33ecf03dbab3df6cfa9e94d6d3b1eb6a2da915b573bac`)  
**Verifier (V3):** `docs/audit/region-lab-calibration-confirmatory-design-r1/verify-design.mjs` (`75a6d815d027f9abe1e443e7ed74d5597285f2b102e10797a63ec03ff3aeb566`)  
**Checks Record (V3):** `docs/audit/region-lab-calibration-confirmatory-design-r1/design-checks.json` (`318c4a9ca414eb542e3416bea936abc6cdb71faf8c9d653994aedcf847887e32`)  
**Mutations Runner / Report (V3):** `mutation-check.mjs` (`1e02b699be47625740dd3cfc0e70901d92356fbbe62c2eeeb9757240fae8b26e`) · `mutations.json` (`e8d2c3ce5260c0cf078aa22bccfdff3e2df37c7e5e26eee74e158d9d854274f4`)  
**Pre-fix Reproductions:** `repro-v1-schedule-defect.json` (`b36d7500eab5765c4948c695bb0d0898ade6cb5c0ad8e7d6cc3bd8eb0a662613`) · `repro-v2-three-verifier-gaps.json` (`54ad575b55730cd157bb44441e9a07baf510a31ec98278b67b845bc6d72bd8f1`)  
**Archives:** `archive-r1-initial/manifest.json` (`7f1058087efef1b49324684ba5f18f9ed3e4982d1230f8d01733c96156904bb7`) · `archive-r1-v2/manifest.json` (`7c1d9df629175ed7df3cf5185bf05fae2b78384059c785dee121f110cb9e0858`)  
**Authorizations:** ALL `false` / `0` (`authorizedPhysicalCaptures: 0`, `authorizedProbes: 0`, `attemptsAuthorized: 0`, `newOfflinePredictions: false`)

---

## 1. Formal Calibration Decision & Empirical Basis

| Evidence Artifact | SHA-256 |
| --- | --- |
| `campaign-report.json` (`campaign-r2`) | `cb3395f6a390a07fdc184d826299659fb55e8062d8b5ad081095d6e9a34abbdc` |
| `docs/audit/region-lab-calibration-followup-design-r1/design.json` | `d6b1da79d4701c5bd333c842901c051d162605f1ed728b429783bee716e8a1c8` |
| `docs/audit/region-lab-calibration-followup-exec-r1/packet.json` (`v9`) | `353f304e07410e852582e25cc829b40572d976933c665efc6f0419f1ca1c13c2` |
| `docs/audit/region-lab-calibration-followup-exec-r1/slot-2-verified-outcome.json` | `8827c981df247d36bf326594305ad6231c41c642f5d3366fa31d22240c2e7797` |
| `docs/audit/region-lab-calibration-followup-analysis-r1/empirical-analysis.json` | `267a4f2749d024c2d34befaf07608c289e10577a0fb0fd2bc7c4a6bd0d09bf1d` |
| `docs/REGION-LAB-CALIBRATION-FOLLOWUP-EMPIRICAL-REPORT-R1.md` (revised) | `5e94cd038790cc6b86c50e7977c26bc3372c5433b9f5002b26d0a5b1b4acfd08` |
| Rules hash (`R2_RULES_SHA256`) | `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` |

**Decision: `RETAIN_PILOT_EVIDENCE_NOT_ACCEPTED_DESIGN_CONFIRMATORY_STUDY`.**

1. **Historical `campaign-r2` verdict preserved unchanged:** `engineeringValid: true`, `valueDecision: "INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED"`, `numericalAccepted: false`, `releaseAccepted: false`, `productionCalibrated: false`. None of the 3 registered misses (`heldout/C/0.80/2`, `heldout/V/0.20/1`, `heldout/V/0.80/3`) are erased or reclassified.
2. **Follow-up R1 offline study complete (Slot 3 not needed):** Slots 1 and 2 retained all **912 / 912** planned records with zero failed, missing, or duplicate records (`108/108` legacy parity, `228/228` paired constant controls, independently reproduced in memory).
3. **Diagnostic findings driving this confirmatory design:**
   - **Constant service at 80% load (`heldout/C/0.80/2`):** Changing the simulation seed accounted for **> 99%** of finite-grid variation (`99.4%` p50, `99.5%` p95 at `L=32`). Only **8/32** combinations passed at each block length. More fitting samples alone are unlikely to resolve this case.
   - **Variable service at 80% load (`heldout/V/0.80/3`):** Measured `p95` was **213.59 ms**, below every nominal prediction (**222.20–302.05 ms**). The fitting sample accounted for **67.2%** of `p95` variation at `L=32` and **52.6%** at `L=128`. A larger, independently collected fitting sample is worth evaluating.
   - **Variable service at 20% load (`heldout/V/0.20/1`):** All **9/9** fresh nominal seeds and all **32/32** combinations at each block length passed. The original miss still counts under the registered rules.
4. **Standalone 6-probe timing-drift campaign: deferred (`DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT`, `authorizedProbes: 0`).** Small per-request average overshoot shifts make standalone probes a lower priority, **not ruled out**: comparing per-request averages against end-to-end latency spreads cannot rule out timing drift because queueing at high utilization can amplify small service-time changes, and the original fit-first / family-load capture order confounded timing with load and session effects.

---

## 2. Preserved Rules & Primary Confirmatory Acceptance Criteria

All **27** R1/R2 rule values are copied verbatim (`rulesSha256: 475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005`): throughput `10%`, `p50` `max(1 ms, 15%)`, `p95` `max(2 ms, 20%)`, error rate `max(0.01, 20%)`, `1,000`-success tail floor, `20%` improvement threshold, `0.05` material-gap floor, engine `45 s / 256 MiB / 2,000,000 events / 2-MiB result / 90-KiB input`.

**Locked Primary Gate (`primaryAcceptance`):**
- **Primary fit:** `fit-4x-pooled` — **4 independent fit segments per family** (`fit/{C,V}/1..4`, ~4,800 eligible samples per family). Every segment must individually pass `engineeringValid` and `minSuccesses >= 1000` before pooling; inter-segment consistency is reported. Held-out data must never enter any fit.
- **Primary prediction seeds (3 fresh, fixed prior to collection):** `2382576471`, `511051075`, `2371402243`.
- **Strict pass mark:** all **26 / 26** fresh captures `engineeringValid: true` (`failures: []`), **54 / 54** Candidate **D** seed checks PASS across all **18** fresh held-out cells × 3 primary confirmatory seeds, `valueDecision === "INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED"`, and exact `C/M ↔ C/D` constant-control parity.
- **Hard separation:** `secondaryDiagnosticsCanOverridePrimary: false`, `historicalCampaignRewritten: false`, `passingSetsReleaseAccepted: false`, `passingSetsProductionCalibrated: false`.

---

## 3. Fresh Seed Namespaces (Nonzero `uint32`, Disjoint from Prior Studies)

Derived deterministically from `SHA256("rl-sv-confirmatory-r1|" + key)` (first `uint32` little-endian), verified nonzero and collision-free against **every** seed in `campaign-r2`, `followup-r1`, and `confirmatory-r1` (unchanged from v1):
- **Primary confirmatory prediction seeds (`3`):** `2382576471`, `511051075`, `2371402243`.
- **Diagnostic seed panel (`12` additional, `15` total with primary):** `1760362066`, `1185420923`, `3706083664`, `390854353`, `1329600483`, `2295177586`, `3143045349`, `3168464306`, `1436604606`, `2952023639`, `1837386418`, `3249890613`.
- **Fresh physical stream seeds:** `8` fit segments (`fit-stream/{C,V}/{1..4}`) + `18` held-out captures (`heldout-stream/{C,V}/{0.20,0.50,0.80}/{1..3}`), recorded verbatim in `design.json`.

---

## 4. Fresh Physical Captures (26 Total, Balanced Across Registered Time Windows)

Every capture stays strictly below the qualified V6 ceiling (`maxSingleCaptureWorkMs: 265,000 ms <= 300,000 ms`, `cleanupMaxMs: 30,000 ms`). Both fit batches are unchanged from v1; only the execution order inside `heldout-2` and `heldout-3` changed (all full `heldout/` IDs, batch IDs, replicate assignments, and seed-to-cell mappings remain identical).

| Batch | Cells (Exact Execution Order: Pos 0–1 Early · Pos 2–3 Middle · Pos 4–5 Late) | Work / Cell | Planned Batch Work |
| --- | --- | --- | --- |
| `fit-1` | `fit/C/1`, `fit/V/1`, `fit/V/2`, `fit/C/2` | `265,000 ms` | `1,060,000 ms` (`17m 40s`) |
| `fit-2` | `fit/V/3`, `fit/C/3`, `fit/C/4`, `fit/V/4` | `265,000 ms` | `1,060,000 ms` (`17m 40s`) |
| `heldout-1` | `heldout/C/0.20/1`, `heldout/V/0.80/1` · `heldout/C/0.50/1`, `heldout/V/0.20/1` · `heldout/C/0.80/1`, `heldout/V/0.50/1` | `214,000` (C) / `215,000` (V) ms | `1,287,000 ms` (`21m 27s`) |
| `heldout-2` | `heldout/V/0.50/2`, `heldout/C/0.80/2` · `heldout/V/0.80/2`, `heldout/C/0.20/2` · `heldout/V/0.20/2`, `heldout/C/0.50/2` | `214,000` (C) / `215,000` (V) ms | `1,287,000 ms` (`21m 27s`) |
| `heldout-3` | `heldout/C/0.50/3`, `heldout/V/0.20/3` · `heldout/C/0.80/3`, `heldout/V/0.50/3` · `heldout/C/0.20/3`, `heldout/V/0.80/3` | `214,000` (C) / `215,000` (V) ms | `1,287,000 ms` (`21m 27s`) |

- **Total planned worker windows (recomputed from actual schedule):** `2,120,000 ms` fit (`8` captures) + `3,861,000 ms` held-out (`18` captures) = **`5,981,000 ms`** (`26` captures; excluding startup, checks, and cleanup).

### Before (Archived v1) vs After (Revised Schedule) Window Counts

| Window (0-based pos) | v1 Family (C/V) | v1 Loads (`0.20 / 0.50 / 0.80`) | v1 Missing / Dup Pairs | **Revised Family (C/V)** | **Revised Loads (`0.20 / 0.50 / 0.80`)** | **Revised Pairs (Each of 6)** |
| --- | --- | --- | --- | --- | --- | --- |
| `early` (0–1) | `3 / 3` | `2 / 1 / 3` | `C/0.50: 0`, `C/0.80: 2` | **`3 / 3`** (`1/1` per batch) | **`2 / 2 / 2`** | **all 6 = `1`** |
| `middle` (2–3) | `3 / 3` | `3 / 3 / 0` | `C/0.80: 0`, `V/0.80: 0`, `C/0.50: 2`, `V/0.20: 2` | **`3 / 3`** (`1/1` per batch) | **`2 / 2 / 2`** | **all 6 = `1`** |
| `late` (4–5) | `3 / 3` | `1 / 2 / 3` | `V/0.20: 0`, `V/0.80: 2` | **`3 / 3`** (`1/1` per batch) | **`2 / 2 / 2`** | **all 6 = `1`** |

*Caveat:* The schedule is balanced across the registered time windows (`early`, `middle`, `late`), removing fixed schedule confounding for family, load, and family-by-load pair. **Session effects and timing drift can still influence results.**

---

## 5. Separate Diagnostic Checks (Non-Overriding)

- **Fitting-sample-size ablation (`1x` / `2x` / `4x`):** `fit-1x-seg1` (`~1,200`/family), `fit-2x-seg1-2` (`~2,400`/family), and primary `fit-4x-pooled` (`~4,800`/family) on the exact same 18 fresh held-out captures and 3 primary seeds (`72` extra offline records); `postHocBestFitSelectionForbidden: true`, `canOverridePrimary: false`.
- **15-seed sensitivity panel:** `3` primary + `12` disjoint diagnostic seeds (`15` total) on `fit-4x-pooled` (`180` offline records; **`252` total offline records** across `6 × 42` batches, sequential `256 MiB` old-space, `<= 300,000 ms` invocation); `majoritySeedOverrideForbidden: true`, `canOverridePrimary: false`.
- **Session-order timing-residual audit:** unchanged `computeTimingResiduals()` on all 26 fresh interleaved captures; `causalClaim: "NONE_DESCRIPTIVE_ONLY"`, `standaloneDriftProbesStatus: "DEFERRED_LOWER_PRIORITY_NOT_RULED_OUT"`, `authorizedProbes: 0`.

---

## 6. Laptop Resource & 64-MiB Storage Feasibility

All host/V6 bounds remain unchanged: `2048 MiB` before / `1536 MiB` during, `4` logical CPUs, AC `Online`, `500 ms` monitoring / `1000 ms` max gap, V6 Job flags `0x2308` / `256 MiB` commit / `ActiveProcessLimit: 2`, `300,000 ms` work / `30,000 ms` cleanup, `automaticRetry: false`, and **`64 MiB` (`67,108,864` bytes) cumulative cap**. Compact canonical JSON keeps projected total at **`~57.42 MB`** (`~54.76 MiB / 64.00 MiB`, `~9.24 MiB` headroom) with mandatory pre-unit worst-case byte reservation (`observedTypicalNotWorstCaseGuarantee: true`).

---

## 7. Pre-Fix Reproduction, Verifier Hardening, Regressions & Mutations

1. **Pre-fix defect reproduced & retained (`repro-v1-schedule-defect.json`):** Swapping positions `0` and `5` in archived `v1` `heldout-1` yielded `early: 2C/4V`, `middle: 3C/3V`, `late: 4C/2V` (with `middle 0.80 = 0`), and archived `verify-design-v1.mjs` exited `0` with **20 / 20 PASS**.
2. **Archived v1 artifacts (`archive-r1-initial/`):** `design-v1.json` (`32397727...`), `verify-design-v1.mjs` (`3d644f77...`), `design-checks-v1.json` (`abfd2644...`), and `REGION-LAB-CALIBRATION-CONFIRMATORY-DESIGN-R1-v1.md` (`bd705240...`), pinned in `archive-r1-initial/manifest.json` (`7f105808...`).
3. **Read-only hardened verifier (`verify-design.mjs`):**
   - Expected IDs derived independently from `REGISTERED_FAMILIES × REGISTERED_LOADS × REGISTERED_REPLICATES` and `REGISTERED_FAMILIES × [1..4]`.
   - **24 / 24** positive checks PASS (including strict ID syntax, batch replicate match, 18-ID bijection, aggregate `3C/3V`, within-batch `1C/1V`, aggregate `2/2/2` loads, aggregate `1`-each family-by-load pair coverage, and independently recomputed work totals `26` captures / `5,981,000 ms`).
   - **27 / 27** invalid-design cases REJECTED with exact asserted guard codes (`12` original + `15` new schedule/work regressions covering all 8 required groups).
   - **Guard precedence & redundancy:** `validateHeldoutSchedule()` runs before `recomputePhysicalWorkTotals()`; within `validateHeldoutSchedule()`, order is (1) batch count/size → (2) ID syntax → (3) batch replicate → (4) uniqueness/bijection → (5) aggregate family `3C/3V` → (6) within-batch family `1C/1V` → (7) aggregate load `2/2/2` → (8) aggregate family×load pair `1` each. Pair coverage (8) mathematically implies (5) and (7); both (5) and (7) are retained for explicit diagnostic clarity and defense in depth. For `prior_seed_reused`, `SEED_DERIVATION_MISMATCH` fires before `checkSeedsUniqueAndDisjoint()`.
4. **Phase 1 V3 verifier hardening & three reproduced V2 gaps (`repro-v2-three-verifier-gaps.json`):**
   - Pre-fix against archived `verify-design-v2.mjs` (`fa8c8016...`), all three invalid designs exited `0` with **24 / 24 PASS**: (1) duplicate `heldoutStreamSeeds[0].cellId = heldoutStreamSeeds[1].cellId`, (2) understated `maxSingleCaptureWorkMs = 1`, and (3) compensating `fit-1` shift `warmupMs += 1000` / `measurementMs -= 1000`.
   - Hardened `verify-design.mjs` (`75a6d815...`) closes all three via `validateSeedMappings()` (identity-based 1-to-1 bijection, metadata, key, derived nonzero uint32, disjointness), `validateDeclaredMaxWork()` (exact match to recomputed `265,000 ms`, separate `<= 300,000 ms` V6 ceiling), and `validatePhaseDurations()` (exact registered integer constants: fit `20000+240000+5000=265000` at `5 rps`, held-out C `20000+189000+5000=214000`, held-out V `20000+190000+5000=215000`).
   - Read-only results: **27 / 27** positive checks PASS · **45 / 45** invalid-design regressions REJECTED (`27` V2 + `18` new focused cases) · **14 / 14** disposable-copy code mutations detected as **`BEHAVIORAL`** (`syntaxOk: true`, `moduleLoaded: true`, `baselinePassed: true`).
5. **Preservation:** **599 / 599** protected files + **1 / 1** external qualified V6 DLL + **21 / 21** `v9` packet pins + **6 / 6** Pass 3 helpers + `empirical-analysis.json` (`267a4f27...`) + **912** retained records intact; `attempt.slot-3.json` absent.

**Stop boundary:** Inactive design checkpoint only. See `docs/REGION-LAB-CALIBRATION-CONFIRMATORY-PACKET-REVIEW-R1.md` for the Phase 2 source-only runner and frozen **`BLOCKED`** inactive packet review.
