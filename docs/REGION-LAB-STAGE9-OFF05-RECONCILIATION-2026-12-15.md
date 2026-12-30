# Stage 9 `OFF-05` Pre-Closure Evidence Reconciliation, Source/Image Audit & `MAN-01` Worksheet (2026-12-15)

- **Scope:** Independent offline reconciliation of all seven Stage 9 milestones (`S9-M1`–`S9-M7`), all eleven mandatory gates (`M4-G1`–`M7-G4`), live source-to-image identity hashes, full offline CI parity, operations runbook `tmpfs` addendum, and ready-to-run `MAN-01` owner manual accessibility worksheet.
- **Machine-Verified Proof:** `docs/audit/s9-m7-off05-reconciliation-20261215/reconciliation-verification.json` (`f71098ac8c1947c962c79c419372a5fe6aa3583b75e02f067aa6d5c44ca51247`).
- **Verdict:** **ALL AUTOMATED & PHYSICAL STANDALONE GATES (`INV-01`–`INV-05`) RECONCILED & ACCEPTED FOR DECLARED SCOPES. STAGE 9 REMAINS `INCOMPLETE` PENDING ONLY `MAN-01` HUMAN ACCESSIBILITY WALKTHROUGH + OWNER FINAL CLOSURE / SELECTIVE-COMMIT SIGN-OFF.**
- **Stage 8:** `COMPLETE` (`protocolSha256: 1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`, `17` sources verified live `verified: true`). **`productionCalibrated: false`**.

---

## 1. Fixed 7-Milestone & 11-Gate Closure Ledger (Verified From Disk)

| Milestone | Gate | Scope | Authoritative Evidence (SHA-256 Verified) | Status |
| --- | --- | --- | --- | --- |
| `S9-M1` | — | Source audit, component inventory, fixed checklist | `REGION-LAB-STAGE9-READINESS-2026-12-07.md` & `REGION-LAB-STAGE9-SCOPE.md` | **COMPLETE** |
| `S9-M2` | — | V2 contracts, canvas, palette, commands, undo/redo | `CODEX-STAGE9-M2-CLOSURE-2026-12-08.md` | **COMPLETE** |
| `S9-M3` | — | M3a pool, M3b breaker, M3c retry, M3d autoscale, M3e DNS | `M3a`–`M3e` reviews & handoffs (2026-12-08/09) | **COMPLETE** (offline/source) |
| `S9-M4` | **M4-G1** | Controlled-extension numerical acceptance (7 families, 14 cells) | `INV-01` V23 packet `e024c103...` -> `result-verification.json` (`b63deaa3...`, `CONTROLLED_EXTENSION_ACCEPTED_NOT_PRODUCTION_CALIBRATED`); V20 screen1 `50643b7d...` -> `97df05cf...` | **CLOSED** (`productionCalibrated: false`) |
| `S9-M4` | **M4-G2** | Real isolated-backend V2 workflows, topology linkage, compare/export | Backend: `INV-03` V9 (`aef94b4c...` -> `e3bdf330...`); Real-auth HTTPS Chrome V2 + exports: `INV-05` V12 (`17703587...` -> `cd82c206...`) | **CLOSED** |
| `S9-M5` | **M5-G1** | Measured canvas performance (6n/3e + 36n/120e) on 8 GiB hardware | `INV-02` run5 protocol `21e8b1c6...` -> `result-verification.json` (`968415b4...`, `INV02_ACCEPTED_M5_G1_CLOSED_M5_G2_AUTOMATED_CLOSED`) | **CLOSED** |
| `S9-M5` | **M5-G2** | Full a11y, responsive themes, keyboard/touch, states + `MAN-01` | Automated: `INV-02` run5 (`968415b4...`) **PASS**; Manual screen-reader: **`MAN-01` NOT EXECUTED** | **OPEN — PENDING `MAN-01`** |
| `S9-M6` | **M6-G1** | Auth, 5-role isolation, CSRF/CORS, throttling, adversarial V2 | `INV-03` V9 (`aef94b4c...` -> `e3bdf330...`, `495/495` hashes intact) + `INV-05` V12 CSRF/throttle | **CLOSED** |
| `S9-M6` | **M6-G2** | PG slot leasing, idempotency, cancel/complete, outage/restart | `INV-03` V9 (`e3bdf330...`) + `INV-05` V12 Phase 4 restart (`cd82c206...`) | **CLOSED** |
| `S9-M6` | **M6-G3** | Per-job Linux OS containment (`256 MiB`, `0` swap, `32` PIDs, `45 s`) | `INV-03` V9 Phase C (`e3bdf330...`) + `INV-05` V12 live `region-worker` (`cd82c206...`) | **CLOSED** (release target) |
| `S9-M7` | **M7-G1** | Root CI, serial production builds & immutable image manifest | `.github/workflows/stage9-release.yml` (`offline-contracts` + `serial-production-builds`); `INV-04` V6 (`f82010c9...` -> `e5e422c6...`, `verifyBuild` `verified: true`); clean selective commit still pending owner approval | **CLOSED FOR ISOLATED BUILD; COMMIT PENDING OWNER AUTH** |
| `S9-M7` | **M7-G2** | Private operational readiness, populated migration, least privilege | `INV-05` V12 Phases 2 & 6 (`cd82c206...`); runbook `ab75810c...` + §3 Addendum below | **CLOSED** |
| `S9-M7` | **M7-G3** | Isolated whole-stack HTTPS rehearsal, real-auth V2, backup/restore | `INV-05` V12 (`17703587...` -> `cd82c206...`, `19/19` checks PASS via `--verify-saved` `exit 0`); `MAN-01` still pending | **AUTOMATED REHEARSAL CLOSED; `MAN-01` PENDING** |
| `S9-M7` | **M7-G4** | Final independent reconciliation & honest Stage 9 closure decision | This `OFF-05` reconciliation (`f71098ac...`) ready; final closure decision blocked only on `MAN-01` + owner sign-off | **OPEN — PENDING `MAN-01` & OWNER SIGN-OFF** |

---

## 2. Live Source-to-Image Identity Reconciliation & Explicit Delta Disclosure

- **Current verification source manifest (`source-manifest.cjs:inventory`):** `1,231` files (`0` drift vs. `INV-05 V12`: `inv05ToLiveDeltas: []`).
- **Current application image build-context manifest (`nest-boilerplate/nest-boilerplate/`, `web/`, `deploy/caddy/`):** `1,189` files, live `imageSourceHash`:
  - **`e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81`**
  - **Byte-identical to `INV-04 V6` (`zeroApplicationImageDrift: true`)!**
- **Bound `INV-04 V6` immutable local release images (proven live with `--no-build` in `INV-05 V12`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8` (`user: node`)
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d` (`user: node`)
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5` (`user: 1000:1000`)
- **Explicit non-hidden delta disclosures:**
  1. **`INV-03 V9` -> `INV-04 V6`:** `OFF-04` added private operational readiness instrumentation (`src/modules/operations/readiness.ts`, `src/script/region-operations.ts`, read-only `RegionJobs.operationalState()` getter, and `region-worker.ts` 5-second `/tmp/region-lab-worker-health.json` heartbeat). Numerical engine, policy, security, and OS-containment logic were not altered; `INV-05 V12` verified the resulting `api` image's live OS-contained `region-worker` executing real V2 jobs, cancellation, restart recovery, and readiness probes.
  2. **`INV-04 V6` -> `INV-05 V12` (10 non-image harness/compose files ONLY):** `deploy/compose.yml` (line 80 quoting `tmpfs: ['/tmp:size=16m,noexec,nosuid,nodev']`) and 9 files under `deploy/stage9/` (`live-adapters.cjs`, `rehearsal-context.cjs`, `rehearsal-probe.cjs`, `rehearsal-browser.cjs`, `rehearsal-plan.cjs`, `adapter-fixture.cjs`, `fault-live-adapters.cjs`, `live-adapters.test.cjs`, `live-probes.test.cjs`). Zero files under `nest-boilerplate/`, `web/`, or `deploy/caddy/` changed.

## 3. Full Offline CI Parity on Current Tree (`.github/workflows/stage9-release.yml`)

Every offline command in `.github/workflows/stage9-release.yml` (`jobs: [offline-contracts, serial-production-builds]`) was re-executed locally on the exact current tree:
- **Backend typecheck (`tsc --project tsconfig.test.json --noEmit`):** PASS (`exit 0`)
- **Backend offline contract/containment/readiness Jest (`jest-off03-unit.json`, 6 suites):** **6/6 suites, 66/66 tests PASS**
- **Web typecheck (`tsc --noEmit`):** PASS (`exit 0`)
- **Web unit suite (`node --require ./tests/register.cjs --test tests/*.test.cjs`):** **662/662 tests PASS**
- **Web route registry (`node scripts/check-routes.mjs`):** **53/53 routes PASS**
- **Stage 9 release tools (`deploy/stage9/`):** **24/24 syntax, 103/103 tests, 9/9 adapter faults, 6/6 readiness faults PASS**
- **Pinned control documents preserved intact:** `docs/REGION-LAB-STAGE9-OPERATIONS-RUNBOOK-2026-12-15.md` (`ab75810c...`) and `docs/REGION-LAB-STAGE9-MANUAL-ACCESSIBILITY-2026-12-15.md` (`acc1f64e...`) remain unmodified so `INV-04 V6` and `INV-05 V12` verification stays `100%` reproducible; `INV-05 V4` remains untouched/inactive.

## 4. Operations Runbook Addendum (Preserving Pinned Runbook Byte-for-Byte)

Because `docs/REGION-LAB-STAGE9-OPERATIONS-RUNBOOK-2026-12-15.md` (`ab75810c...`) is pinned in `INV-04 V6` and `INV-05 V12`, this additive note records the operational finding verified live in `INV-05 V12`:
- Both `region-worker` (`deploy/compose.yml:80`) and `postgres` (`deploy/compose.yml:150`) mount `/tmp` as **`tmpfs`**. On Docker Engine (Linux/Moby), `docker cp` reads container rootfs/volumes and cannot read files inside `tmpfs` mounts.
- Therefore, operators collecting `/tmp/region-lab-worker-health.json` from the owned `region-worker` container (or extracting `/tmp/s9-m7.dump` from `postgres`) must read inside the owned container's mount namespace via `docker exec <owned-worker-id> cat /tmp/region-lab-worker-health.json` (running as `USER node`, bounded `<= 4,096 B` JSON) or `docker exec <owned-postgres-id> base64 /tmp/s9-m7.dump` (verifying `PGDMP` header), rather than `docker cp`, and stamp `verifiedAt` using the container kernel clock (`clock_timestamp()`) when host/WSL2 clock skew is possible.

## 5. Residual Limitations & Honest Release Boundary

- **`productionCalibrated: false`** — controlled local fixtures only (`Stage 8` V6 + `INV-01` V23).
- **Release scope (`OD-03`):** **Isolated verification only**, not deployed public production acceptance. No cloud hosting, public DNS/TLS, paid service, live OAuth, or live AI activation is included.
- **Git state:** Stage 9 work remains uncommitted (`cleanGitCommitRecorded: false`) awaiting explicit owner selective-commit authorization.

---

## 6. Ready-to-Execute `MAN-01` Owner Manual Accessibility Worksheet (NOT EXECUTED — Zero Pre-Marked Rows)

Per pinned `docs/REGION-LAB-STAGE9-MANUAL-ACCESSIBILITY-2026-12-15.md` (`acc1f64e...`), `MAN-01` requires an actual human walkthrough with Windows **Narrator** (`Win + Ctrl + Enter`) or **NVDA** (`10–15 min`). Reply with your real observations for each row below (do **not** guess; report any defect so it can be fixed and rechecked):

| # | Check Item | Environment / Browser / SR / Theme / Viewport | Observed Result (PASS / FAIL + Notes) |
| --- | --- | --- | --- |
| 1 | **Keyboard + Screen Reader Landmark & Naming:** Navigate Region Lab via keyboard only with Narrator or NVDA. Confirm page heading, navigation, component palette, canvas alternatives, and selected-component properties announce clear names. | _Record Windows build, Chrome/Edge version, Narrator/NVDA version, theme, viewport_ | _PENDING OWNER RUN_ |
| 2 | **V2 Editor Traversal & Focus Safety:** Create/open a V2 experiment. Traverse palette, canvas node list, property groups, and edge controls; test keyboard placement/connection alternatives, undo/redo, save, run, and cancel. Confirm focus stays visible and never traps. | _Same / record changes_ | _PENDING OWNER RUN_ |
| 3 | **Live Announcements (Non-Chatty):** Confirm dirty state, validation errors, loading, saved revision, queued/running/completed/failed/cancelled status, and comparison incompatibility announce without re-reading the entire page. | _Same_ | _PENDING OWNER RUN_ |
| 4 | **Results, Comparison & Exports (No Color-Only Meaning):** Open results, charts/tables, comparison, and JSON/PDF exports. Confirm verdicts/meaning work without color and metrics keep units + recorded/derived distinction. | _Same_ | _PENDING OWNER RUN_ |
| 5 | **Themes, 200% Zoom, Narrow Layout & Reduced Motion:** Check light/dark themes, narrow viewport, 200% browser zoom, OS reduced motion, and touch/click alternatives. Confirm zero clipped primary controls or horizontal page overflow. | _Same_ | _PENDING OWNER RUN_ |
| 6 | **Back/Forward & Unsaved-Edit Guard:** Navigate Back/Forward and attempt leaving with unsaved edits. Confirm focus restoration and understandable discard/keep choices. | _Same_ | _PENDING OWNER RUN_ |
