# Region Lab Stage 9 — Frozen Remaining Execution Plan & Consolidated Run Register (2026-12-13)

- **Status:** **FROZEN PLANNING BASELINE — NOT AN EXECUTABLE PACKET OR PHYSICAL AUTHORIZATION.**
- **Stage 8:** COMPLETE (`stage8-v6-20261206`, `productionCalibrated: false`, frozen 17-source manifest `3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`, protocol `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`).
- **Stage 9:** **INCOMPLETE** (`S9-M1`, `S9-M2`, `S9-M3` M3a–M3e COMPLETE for declared scopes; **`S9-M4` ACTIVE**; `S9-M5` PARTIAL; `S9-M6` & `S9-M7` PENDING). Fixed seven-milestone ledger retained (`S9-M1` through `S9-M7`); zero invented milestones.
- **Machine-Readable Register:** `docs/audit/s9-remaining-execution-plan-20261213/execution-register.proposed.json`
- **Consistency Verifier & Proof:** `docs/audit/s9-remaining-execution-plan-20261213/verify-execution-plan.mjs` and `plan-verification.json`

---

## 1. Verified Current Baseline (From Disk)

### Completed Standalone Physical Runs — Do Not Repeat or Replace
1. **Stage 8 V6 Calibration (`stage8-v6-20261206`):** Verified live via `node calibration/region-lab/v6-cli.mjs --verify-protocol` (`verified: true`, 17 sources, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`, `approvalAuthorized: false`). Preserved byte-for-byte; `productionCalibrated: false`.
2. **Stage 9 M4 V20 Runtime/Load Qualification (`s9-m4-workload-v20-20261213-screen1`):**
   - Exact packet SHA-256 verified on disk: `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb`
   - Verified result (`docs/audit/s9-m4-v20-screen1-result-20261213/result-verification.json`, SHA-256 `97df05cf...`): **`RUNTIME_LOAD_QUALIFIED`**, `14/14` cells PASS, `3/3` signed overhead pairs PASS, `14/14` native Windows Job closures verified, `62` manifest hashes / `46` pre-journal durable writes / `401` pins verified, minimum available RAM **`2,489.17 MiB`** (`+441.17 MiB` margin above unchanged `2,048 MiB` gate), `12` logical CPUs, `194/194` AC Online, `maxPowerHelperMs = 48.12 ms <= 1,000 ms`, `maxRequiredResourceGapMs = 518.11 ms <= 1,000 ms`, `maxRequiredPowerGapMs = 1,013.82 ms <= 2,000 ms`, worst HTTP generator `p99 = 0.2131 ms <= 5 ms`, `max = 3.3387 ms <= 50 ms`, host duration `170.10 s <= 450 s`.
   - **Consumed (`attempts: 1`, `manualInvocations: 1`): DO NOT RERUN OR REPLACE.**
   - **Scope limit:** Retains `acceptance: false` and `productionCalibrated: false`. Proves V20 runtime/load feasibility only — does NOT prove controlled-extension numerical agreement, real-backend workflows, M5/M6/M7 gates, or Stage 9 completion.
3. **Preserved Historical Evidence (Never Reused or Overwritten):** Failed V10–V19 runtime screens, Host Baseline V1/V2, Memory Attribution, Memory Diagnostics 1/2, and the RAM-blocked historical H2 hosting attempt (`docs/audit/h2-2026-11-27/integration.json`, `checks: []`, `status: "failed"`).

---

## 2. Exact Remaining Mandatory Scope (M4–M7)

Every remaining exit from `REGION-LAB-STAGE9-SCOPE.md`, `REGION-LAB-STAGE9-EXTENSIONS-V2.md`, `REGION-LAB-STAGE9-READINESS-2026-12-07.md` (open findings A05, A07, A08), and `HOSTING-HARDENING-PLAN.md` maps cleanly onto **11 mandatory gates** across the 4 remaining milestones:

| Gate | Milestone | Scope & Existing Limitations | Execution Modes | Governing Criteria & Completion Artifact | Mapped To |
| --- | --- | --- | --- | --- | --- |
| **M4-G1** | `S9-M4` | **Controlled-extension numerical acceptance (7 families).** Offline mappings (`exact-family-mapping-v3.mjs`, `lifecycle-projection-v3.mjs`) exist, but 10s diagnostic defaults reached `>=1,000` successes on only 2/7 families and zero physical extension collection has run. | Offline + Physical + Owner Auth | Independent physical references (no production policy imports), raw root + extension lifecycle comparisons, `>=1,000` successes per required percentile (or prospectively declared low-success metrics), zero averaged failures/inconclusives. Artifact: `docs/REGION-LAB-STAGE9-M4-CONTROLLED-ACCEPTANCE-RESULT-<date>.md` + `result-verification.json`. | `OFF-01` -> `INV-01` |
| **M4-G2** | `S9-M4` | **Real isolated-backend V2 workflows, topology-result linkage, comparisons & exports.** Prior M4/M5 browser run used mocked API/auth; `region-lab.e2e-spec.ts` covers V1 only; topology-to-result linkage needs check/wiring. | Offline + Physical/Browser | Visual V2 create/edit/save/reopen/revision/duplicate/delete/run/cancel/compare/JSON+PDF export + V1 compatibility on real isolated PG/Redis/worker + real HTTPS auth. Artifact: `m4-workflow-e2e.json` + `rehearsal-verification.json`. | `OFF-02`, `OFF-03` -> `INV-03`, `INV-05` |
| **M5-G1** | `S9-M5` | **Measured canvas interaction performance on declared hardware.** Frame-coalesced drag/pan verified functionally only; prior `673–852 MiB` RAM prohibited timing claims; no preregistered `36`-node/`120`-edge thresholds yet. | Offline + Browser/Physical + Owner | Preregistered representative + `36`-node/`120`-edge fixtures and objective frame/input-latency pass thresholds on quiet `8 GiB` laptop (`>=2,048 MiB` free RAM, AC online), zero simulator runs during drag. Artifact: `docs/REGION-LAB-STAGE9-M5-ACCEPTANCE-<date>.md` + `perf-verification.json`. | `OFF-02` -> `INV-02` (Phase A) |
| **M5-G2** | `S9-M5` | **Complete accessibility, responsive themes, keyboard/touch, Back/Forward traversal & UI states.** 5/5 mocked journeys exist, but contrast, screen-reader live announcements, real Chrome Back/Forward traversal, and all error/empty/loading/offline/forbidden/failed/cancelled/stale states remain incomplete. | Offline + Browser + Owner Spot-Check | Desktop/tablet/mobile light/dark zero overflow, keyboard/touch parity, WCAG contrast, focus order/traps, live announcements, reduced-motion, no color-only verdicts, all states. Artifact: `a11y-verification.json` + `MAN-01` spot-check. | `OFF-02` -> `INV-02` (Phase B) + `MAN-01` |
| **M6-G1** | `S9-M6` | **Auth, 5-role owner isolation, CSRF/CORS, strict V1/V2 bounds, throttling & adversarial V2 admission.** V1 E2E exists on disk (not rerun on V2 tree); missing 5-role V2 isolation & adversarial V2 admission (oscillation/cohorts/churn/probes/amplification) + fault proofs. | Offline + Physical | Guest denial, owner A/B 404 across all 5 roles, suspension/logout cutoff, CSRF/CORS, throttling, zero secret propagation, adversarial V2 rejection, deliberate-fault proofs. Artifact: `security-e2e.json`. | `OFF-03` -> `INV-03` (Phase B) |
| **M6-G2** | `S9-M6` | **PostgreSQL slot leasing, idempotency, cancel/complete races, DB outage, crashes & restart recovery.** V1 E2E not rerun on V2 worker/results; DB outage & V2 crash recovery need fresh PG proof. | Offline + Physical | Single-slot leasing, UUID replay tombstones, queue bounds, atomic cancel/complete, expired lease reconciliation (no silent retry), DB outage & API/worker restart recovery. Artifact: `durability-e2e.json`. | `OFF-03` -> `INV-03` (Phase B) |
| **M6-G3** | `S9-M6` | **Per-job OS-enforced memory/process/deadline containment & cleanup on release target (closes A05).** `region-executor.ts` currently uses V8 heap flags + cooperative RSS heartbeat only — explicitly insufficient for M6. | Offline + Physical + Owner Decision (`OD-02`) | True OS-enforced `<=256 MiB` memory, `<=32` processes, `<=45s` deadline, kill-on-close on release target; hang/OOM/crash/parent-exit proofs; zero capacity reuse while worker lives; API stays responsive; fault proofs. Artifact: `os-containment.json`. | `OFF-03` -> `INV-03` (Phase C) |
| **M7-G1** | `S9-M7` | **Clean release manifest, root CI workflows, serial production builds & core regressions (closes A08).** Dirty tree needs selective release reconciliation; no root `.github/workflows` yet; images not rebuilt on final Stage 9 tree. | Offline + Physical + Owner Commit Auth | Clean/selective release manifest pinning source/engine/contract/migration/image SHA-256 digests, root CI checks, serial Docker builds without touching frozen Stage 8 host `dist/`, ordinary Designs/auth/navigation regression. Artifact: `image-manifest.json`. | `OFF-04` -> `INV-04` |
| **M7-G2** | `S9-M7` | **Operational readiness signals, populated prior-schema migration, least-privilege roles & runbooks.** `/v1/health` only pings PG/Redis today; needs migration/dispatcher/queue/failure/backup-freshness signals + final runbooks. | Offline + Physical | Safe non-sensitive operational health/readiness signals, `sf_app`/`sf_migrator` privilege proof, populated prior-schema migration & rollback refusal, documented restart/incident/capacity/backup/restore/rollback runbooks. Artifact: `REGION-LAB-STAGE9-OPERATIONS-RUNBOOK-<date>.md` + `rehearsal-verification.json`. | `OFF-04` -> `INV-05` |
| **M7-G3** | `S9-M7` | **Isolated whole-stack HTTPS rehearsal, real-auth Region Lab V2 browser journey & populated backup/restore (closes A07).** Historical `h2-2026-11-27` failed RAM preflight (`checks: []`); `verify-hosting.cjs` covers Designs only. | Offline + Browser/Physical + Owner | Unique `stressforge-s9-m7-*` HTTPS Compose stack (`>=2,048 MiB` free RAM), real-auth Chrome Region Lab V2 create/save/run/compare/export + Designs smoke, Redis/API restart, populated Region Lab `pg_dump`/`pg_restore` + rollback/reapply, clean teardown. Artifact: `rehearsal-verification.json`. | `OFF-04` -> `INV-05` + `MAN-01` |
| **M7-G4** | `S9-M7` | **Final independent evidence reconciliation & honest release decision.** Cannot close until `M4-G1`–`M7-G3` pass. | Offline + Owner Sign-Off | Reconcile all M1–M7 exit artifacts against final source/image digests, zero hidden failures/inconclusives, explicit residual limitations (`productionCalibrated: false`; isolated-verification label unless `OD-03` public hosting is separately authorized). Artifact: `REGION-LAB-STAGE9-CLOSURE-<date>.md`. | `OFF-05` |

---

## 3. Consolidation & Separation Rules (8 GiB RAM Laptop)

Evidence from this exact 8 GiB laptop (`7,916 MiB` reported) governs consolidation:
- With Codex/Electron apps open, free RAM falls to `673–1,006 MiB` (causing `h2-2026-11-27`, `V16`, `V17`, `V18`, `V19` RAM-gate stops).
- With Codex/unused apps closed on AC power, V20 screen1 held `>= 2,489.17 MiB` free RAM across 14 cells (`170.10 s`).
- `deploy/README.md` explicitly prohibits compiling Docker images and running the 2 GiB-gated Compose rehearsal concurrently on an 8 GiB laptop.

Therefore, checks are consolidated into the **minimum defensible 5 standalone PowerShell invocations** (`INV-01`–`INV-05`) obeying four strict separation invariants:
1. **Physical numerical measurement (`INV-01`) stands completely alone** — zero Chrome, Next.js, Docker, PostgreSQL, or disruptive fault tests may share its run.
2. **Measured canvas performance (`INV-02` Phase A) runs first on a quiet host with zero Docker/DB/Codex**, closes and persists its timing context, and ONLY THEN runs M5 full accessibility/responsive/state browser journeys (`INV-02` Phase B) on the same isolated Next.js server.
3. **Disruptive real-backend workflows + security/durability/OS-containment tests (`INV-03`)** run serially against one disposable PG+Redis stack (`Phase A` M4-G2 -> `Phase B` M6-G1/G2 -> `Phase C` M6-G3 OS containment) with zero browser or Docker-build overlap.
4. **M7 serial production image builds (`INV-04`) are strictly separated from M7 whole-stack HTTPS rehearsal (`INV-05`)** so WSL2 build cache never triggers the historical `h2-2026-11-27` `< 2 GiB` free-RAM failure, and frozen Stage 8 host `dist/` is never overwritten.

---

## 4. Concrete Execution Register

> **Launcher Honesty:** **NONE** of `INV-01` through `INV-05` is ready to execute today (`readyToExecute: false`). Existing building blocks (`integrity-v20/`, `region-lab.e2e-spec.ts`, `deploy/verify-hosting.cjs`, `region-lab-stage9-workflows.spec.ts`) are noted explicitly; no illustrative command is presented as runnable.

### Standalone PowerShell Invocations (Serial Dependency Order)

#### `INV-01` — M4 Controlled-Extension Numerical Acceptance Campaign
- **Gates:** `M4-G1` | **Class:** `physical_numerical_measurement` | **Launcher:** `needs_implementation` (`readyToExecute: false`)
- **Preconditions & Prep (`OFF-01` + `OD-01`):** Freeze 7-family sufficient-sample protocol (durations/loads/repetitions/seeds/lifecycle tolerances), wire `exact-family-mapping-v3.mjs` + `lifecycle-projection-v3.mjs` onto the qualified V20/V19 runtime stack, pass offline tests + fault checks, assemble inactive packet & exact review, then obtain separate exact owner physical authorization & single-use receipt activation.
- **Services / Ports / Data:** No Docker/PG/Redis/Next.js/Chrome. Pinned Node v24.14.1 + Windows Job Object native broker + single ephemeral `127.0.0.1` loopback child per cell. Dedicated run directory under `docs/audit/s9-m4-controlled-acceptance-<date>/`.
- **Duration & Resources:** `4–8 min` (based on V20's `170.10 s` for 14 cells; 7 families × 1–2 reps = 7–14 cells). Quiet host: `>= 2,048 MiB` free RAM, `>= 4` CPUs, AC online, `256 MiB` commit / `32` processes per Job, `~80 MiB` disk.
- **Case Matrix / Unresolved:** Fixed 7 families (`pool-healthy`, `pool-pressure`, `breaker-retry`, `autoscale-ramp`, `dns-no-fallback`, `dns-fallback`, `all-five`). Window durations/low-success metric rules, repetition count (`1` vs `2`), fresh seeds, and lifecycle tolerances are finalized in `OFF-01` (subject to `OD-01`).
- **Success / Failure / Invalidity / Cleanup:** All cells pass host (`>=2048 MiB`, AC, resource gap `<=1000 ms`, power gap `<=2000 ms`), generator (`p99 <= 5 ms`, `max <= 50 ms`), accuracy, and Job closure (`0` active processes, shim exit `0`) gates. Fail-fast; consumed attempt preserved; zero automatic retry, resume, splicing, or best-run selection.
- **Verification & Unlocks:** Offline saved-run verifier recomputing all hashes/replays/lifecycle projections/accuracy checks. Closes `M4-G1`.

#### `INV-02` — M5 Measured Canvas Performance (Phase A) + Full Accessibility/Responsive/State Suite (Phase B)
- **Gates:** `M5-G1`, `M5-G2` | **Class:** `browser_performance_and_a11y` | **Launcher:** `needs_implementation` (`readyToExecute: false`)
- **Preconditions & Prep (`OFF-02`):** Complete M4 UI topology-result linkage and any remaining ARIA/contrast/error-state gaps; preregister representative + `36`-node/`120`-edge graph fixtures and objective timing thresholds; build standalone PowerShell launcher + expanded Playwright suite.
- **Services / Ports / Data:** Isolated Next.js server (`768 MiB` heap cap) on `127.0.0.1:3027` + 1 headless/headed Chrome (`workers: 1`, `retries: 0`). Zero Docker/PG/Redis. Mocked API/auth fixtures; output under `docs/audit/s9-m5-perf-a11y-<date>/`.
- **Duration & Resources:** `4–7 min`. Quiet host `>= 2,048 MiB` free RAM at Phase A start, `>= 4` CPUs, AC online, `~40 MiB` disk.
- **Success / Failure / Invalidity / Cleanup:** Phase A passes preflight, zero simulator calls during drag, and all preregistered timing thresholds BEFORE Phase B starts; Phase B passes 100% keyboard/touch/contrast/ARIA/Back-Forward/state assertions across `1440×900`, `768×1024`, `390×844` light/dark with 0 `pageerror`/overflow. Stops Next.js + Chrome cleanly and verifies port `3027` FREE.
- **Verification & Unlocks:** Offline review of `perf-verification.json`, `a11y-verification.json`, screenshots, and teardown + owner `MAN-01` screen-reader spot-check. Closes `M5-G1` & `M5-G2` (`S9-M5`).

#### `INV-03` — M4 Real-Backend V2 Workflows + M6 Security, Durability & Per-Job OS Containment
- **Gates:** `M4-G2`, `M6-G1`, `M6-G2`, `M6-G3` | **Class:** `disruptive_backend_security_and_containment` | **Launcher:** `needs_implementation` (`readyToExecute: false`)
- **Depends On:** `INV-01`, `OFF-03`, `OD-02`
- **Preconditions & Prep (`OFF-03` + `OD-02`):** Implement release-target per-job OS-enforced `<=256 MiB` memory / `<=32` process / `<=45s` deadline containment in `RegionExecutor` (closing A05); expand `region-lab.e2e-spec.ts` for V2 workflows, 5-role isolation, throttling, adversarial V2 admission, DB outage/restart recovery, and deliberate security/containment fault proofs; build standalone PowerShell launcher.
- **Services / Ports / Data:** Disposable `stressforge-s9-m6-*` Compose project (PG 16 on `127.0.0.1:5562`, Redis 7 on `127.0.0.1:6396`, isolated Linux worker/test container, ephemeral API port). Zero Chrome/Next.js/image builds; never touches ports `3000`/`5001` or `stressforge-dev-*`/`sf-qa-p1-*`.
- **Duration & Resources:** `8–14 min`. `>= 2,048 MiB` free RAM, `>= 4` CPUs, AC online, `~50 MiB` disk.
- **Phases & Success / Cleanup:** Phase A (M4-G2 V2 backend workflows) -> Phase B (M6-G1/G2 security & durability E2E) -> Phase C (M6-G3 OS-enforced OOM/fork-bomb/hang/parent-kill/non-reuse/API-responsiveness proof). 100% pass + negative fault proofs + verified teardown of `stressforge-s9-m6-*` and ports `5562`/`6396` FREE.
- **Unlocks:** Closes `M6-G1`–`M6-G3` (`S9-M6`) and backend `M4-G2`; unblocks `INV-04`.

#### `INV-04` — M7 Serial Production Release Image Builds & Immutable Manifest
- **Gates:** `M7-G1` | **Class:** `serial_release_image_build` | **Launcher:** `partial_needs_extension` (`readyToExecute: false`; Dockerfiles & `deploy/environment.test.cjs` exist, serial PS wrapper needed)
- **Depends On:** `INV-01`, `INV-02`, `INV-03`, `OFF-04`
- **Preconditions & Prep (`OFF-04`):** Root `.github/workflows` CI checks (A08), M7 health signals, runbooks, and owner-authorized clean/selective release tree ready.
- **Services / Ports / Data:** Docker Desktop build engine only (zero running app/DB/Redis/Chrome containers; zero bound ports). Builds `stressforge-s9-test:rc`, `stressforge-s9-api:rc`, `stressforge-s9-web:rc`, `stressforge-s9-proxy:rc` **one at a time**, runs `deploy/environment.test.cjs`, and writes `docs/audit/s9-m7-build-<date>/image-manifest.json` without touching frozen Stage 8 host `dist/`.
- **Duration & Resources:** `10–18 min`, `>= 2,048 MiB` free RAM, AC online, `~1.5 GiB` image layer disk. Followed by RAM reclaim before `INV-05`.
- **Unlocks:** Supplies immutable RC image digests for `INV-05`.

#### `INV-05` — M7 Isolated Whole-Stack HTTPS Rehearsal, Real-Auth Region Lab V2 Journey & Backup/Restore/Rollback
- **Gates:** `M4-G2`, `M7-G2`, `M7-G3` | **Class:** `isolated_whole_stack_rehearsal` | **Launcher:** `partial_needs_extension` (`readyToExecute: false`; `deploy/verify-hosting.cjs` exists for H2 Designs only — needs Region Lab V2 + M7 health/populated-migration/backup extension)
- **Depends On:** `INV-04`, `OFF-04`, `OD-03`
- **Services / Ports / Data:** Unique `stressforge-s9-m7-*` Compose stack (`postgres:16`, `redis:7`, `api` UID 1000, `web` UID 1000, `caddy` UID 1000) + short-lived PG TLS fixture + installed Chrome on `127.0.0.1:{5552,6392,5014,15443,15080,5553}`. Random credentials never logged; `stressforge`, `stressforge_restore`, `stressforge_regression` DBs destroyed in `finally`.
- **Duration & Resources:** `8–14 min`, `>= 2,048 MiB` free RAM (enforced hard preflight after RAM reclaim from `INV-04`), AC online, `~150 MiB` audit/logs.
- **Checks & Cleanup:** Config/validate, UID 1000 + `sf_app` least-privilege check, populated prior-schema migration, M7 health/readiness checks, HTTPS local CA & strict TLS rejection, PG TLS CA/hostname rejection, real-auth Chrome Region Lab V2 create/save/run/inspect/compare/JSON+PDF export + ordinary Designs smoke (`0` pageerrors), CSRF/suspend-restore/spoofed-header throttling, Redis & API restart recovery, populated Region Lab `pg_dump`/`pg_restore` + rollback refusal + clean rollback/reapply, isolated Linux Jest suites, and complete `stressforge-s9-m7-*` teardown.
- **Unlocks:** Closes `M7-G2`, `M7-G3`, and full real-auth `M4-G2`; unblocks `OFF-05` final closure review (`M7-G4`).

### Separate Offline Development Workstreams & Manual Sessions
- **Offline workstreams (`5` — zero physical receipts consumed):**
  - `OFF-01` (`S9-M4`): M4 controlled-extension acceptance protocol, 7-family V20 integration, offline fault suite, and inactive execution packet + exact review.
  - `OFF-02` (`S9-M4`/`S9-M5`): M4 UI topology-result linkage + M5 preregistered perf fixtures/thresholds, a11y/contrast/state gaps, and `INV-02` launcher.
  - `OFF-03` (`S9-M4`/`S9-M6`): M6 release-target per-job OS containment (`OD-02`, closing A05) + expanded V2 workflow/security/durability E2E + fault proofs + `INV-03` launcher.
  - `OFF-04` (`S9-M7`): M7 safe operational health/readiness signals, root `.github/workflows` CI (A08), operational runbooks, extended `verify-hosting.cjs` (A07), `INV-04`/`INV-05` launchers, and selective release commit/manifest preparation.
  - `OFF-05` (`S9-M7`): Final independent M1–M7 evidence reconciliation (`M7-G4`) and honest Stage 9 closure decision.
- **Owner/manual exploratory session (`1`):**
  - `MAN-01` (`M5-G2`/`M7-G3`, `10–15 min`): Windows Narrator/NVDA screen-reader announcement and visual/keyboard spot-check after `INV-02` / `INV-05`.

---

## 5. Honest Run Count & Unresolved Owner Decisions

| Category | Count | Details & Assumptions |
| --- | --- | --- |
| **Completed standalone physical runs (DO NOT REPEAT)** | **2** (+ historical failed/diagnostic runs preserved) | `stage8-v6-20261206` (Stage 8 COMPLETE) and `s9-m4-workload-v20-20261213-screen1` (M4 runtime/load CONSUMED & QUALIFIED). |
| **Planned remaining standalone PowerShell invocations (baseline)** | **5** (`INV-01`–`INV-05`) | Assumes **first-attempt success**, **zero parameter fitting / `<=14` cells in `INV-01`**, **Linux release-target containment verified in `INV-03`**, and **isolated-verification release scope** (no public cloud/DNS deployment). |
| **Conditional standalone range (if owner selects optional/contingency branches)** | **5 to 7** | `+1` if `OD-01` requires disjoint fitting + separate held-out campaign or 2-batch M4 split; `+1` if `OD-03` adds live public hosting deployment. |
| **Offline development & review workstreams** | **5** (`OFF-01`–`OFF-05`) | Executed offline by agent with zero physical measurement receipts consumed. |
| **Manual/exploratory accessibility spot-check** | **1** (`MAN-01`) | Brief Narrator/NVDA + visual spot-check complementing automated Chrome checks. |

> **No Guaranteed Total:** Every failed or invalidated standalone invocation consumes its attempt, preserves failed evidence, stops for offline root-cause diagnosis and reviewed remediation, and requires a separately authorized fresh attempt. No automatic retry, partial resume, campaign splicing, or best-run selection is permitted.

### Unresolved Owner Decisions Affecting Scope or Run Count
1. **`OD-01` (M4-G1 Fitting & Repetition Budget):** Baseline assumes zero fitting + `1–2` reps per family (`7–14` cells -> `1` invocation `INV-01`). If fitting is later needed (disjoint held-out run `INV-01B`) OR `>=3` reps (`>=21` cells) require a 2-batch split -> **`+1` standalone invocation (`6` total)**.
2. **`OD-02` (M6-G3 Release-Target Per-Job OS Containment):** Recommended: Linux release-target per-job OS containment (cgroup v2 / isolated worker container matching `deploy/compose.yml`, `256 MiB` physical memory + `32` PIDs + kill-on-close, avoiding V8 `RLIMIT_AS` virtual-memory breakage) -> **`+0` invocations** (verified in `INV-03` Phase C). Alternative: dual Linux + Windows-native production `RegionExecutor` containment (larger `OFF-03` code scope; `+0` if run serially in `INV-03` or `+1` if split).
3. **`OD-03` (M7-G3/G4 Release Scope):** Baseline assumes isolated-verification release readiness (`INV-05`, explicitly labeled *"release-ready under isolated verification, not deployed production acceptance"* per `REGION-LAB-STAGE9-SCOPE.md`) -> **`+0` invocations**. Alternative: live public hosting deployment (owner chooses domain/DNS/hosting/managed DB/SMTP + rotates Google OAuth secret per `HOSTING-HARDENING-PLAN.md` §H4) -> **`+1` separately authorized live deployment/DNS/TLS pass (`6–7` total)**.

---

## 6. Recommended Next Task (Source-Only)

- **Next Task (`OFF-01`):** Prepare and offline-verify the **M4 controlled-extension acceptance protocol, 7-family V20 integration, deliberate source fault checks, and inactive execution packet** (ready for exact review prior to separate physical authorization of `INV-01`).
- **Authorization Required:** **"Proceed" is sufficient** because `OFF-01` is strictly source-only (zero physical execution, zero receipt activation, zero native run). Actual physical execution of `INV-01` will NOT start from "Proceed" — it will require a separate exact owner authorization referencing the reviewed `OFF-01` packet SHA-256 and single-use receipt.
