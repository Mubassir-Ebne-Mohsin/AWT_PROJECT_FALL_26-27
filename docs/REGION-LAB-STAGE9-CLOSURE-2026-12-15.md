# Region Lab Stage 9 — Final Closure & Release Decision (2026-12-15)

- **Stage 8 Status:** **`COMPLETE`** (controlled local fixtures; `protocolSha256: 1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0`, `sourceManifestSha256: 3cefca0d3a1ad49d20bb5c9260a6784105b60d2e9ffa30a959cffb119ee42183`, `17` sources verified live `verified: true`; `productionCalibrated: false`).
- **Stage 9 Status:** **`COMPLETE` — RELEASE-READY UNDER ISOLATED VERIFICATION & CONTROLLED-EXTENSION ACCEPTANCE SCOPE (NOT DEPLOYED PRODUCTION ACCEPTANCE; `productionCalibrated: false`).**
- **Release Scope (`OD-03`):** Isolated verification only. No public cloud hosting, domain/DNS, paid service, live OAuth, or live AI activation is authorized or claimed.
- **Git State:** Stage 9 work remains **uncommitted** on disk (`cleanGitCommitRecorded: false`) awaiting explicit owner selective-commit/push authorization (per `AGENTS.md`).
- **Machine-Verified Closure Proof:** `docs/audit/s9-m7-closure-20261215/stage9-closure-verification.json`.

---

## 1. Fixed 7-Milestone Closure Ledger (`S9-M1` through `S9-M7`)

| Milestone | Scope | Authoritative Closure Evidence | Status |
| --- | --- | --- | --- |
| **`S9-M1`** | Evidence-backed source audit, component/property inventory, fixed checklist & blockers | `docs/REGION-LAB-STAGE9-READINESS-2026-12-07.md`, `docs/REGION-LAB-STAGE9-SCOPE.md` | **COMPLETE** |
| **`S9-M2`** | V2 extension contracts, regional canvas, palette, graph/region commands, pan/zoom/fit, undo/redo, V1 compatibility | `docs/CODEX-STAGE9-M2-CLOSURE-2026-12-08.md` | **COMPLETE** |
| **`S9-M3`** | Typed controls + M3a connection pools, M3b circuit breakers, M3c retry budgets, M3d autoscaling, M3e DNS failover | `M3a`–`M3e` reviews & handoffs (2026-12-08/09) | **COMPLETE** |
| **`S9-M4`** | Controlled-extension numerical acceptance (`M4-G1`) + real isolated-backend & real-auth HTTPS V2 workflows (`M4-G2`) | `V20` runtime/load (`50643b7d...` -> `97df05cf...`); `INV-01` V23 7-family 14-cell acceptance (`e024c103...` -> `b63deaa3...`); `INV-03` V9 backend V2 workflows (`aef94b4c...` -> `e3bdf330...`); `INV-05` V12 real-auth Chrome V2/compare/JSON+PDF (`17703587...` -> `cd82c206...`) | **COMPLETE** (`productionCalibrated: false`) |
| **`S9-M5`** | Measured canvas performance on 8 GiB hardware (`M5-G1`) + full a11y, responsive themes, keyboard/touch, states & `MAN-01` (`M5-G2`) | `INV-02` run5 (`21e8b1c6...` -> `968415b4...`); owner-attested `MAN-01` (`docs/REGION-LAB-STAGE9-MAN01-RECORD-2026-12-15.md`, Windows 11 `26300.10251`, Brave `159.1.101.63`, Windows Narrator, `6/6` PASS, `0` defects) | **COMPLETE** |
| **`S9-M6`** | Auth, 5-role owner isolation, CSRF/CORS, throttling, adversarial V2 (`M6-G1`), PG slot leasing/idempotency/outage/restart (`M6-G2`), per-job Linux OS containment (`256 MiB`, `0` swap, `32` PIDs, `45 s`, `M6-G3`, closes A05) | `INV-03` V9 (`aef94b4c...` -> `e3bdf330...`, `495/495` saved hashes intact) + `INV-05` V12 live `region-worker` & restart/CSRF/throttle (`cd82c206...`) | **COMPLETE** (release target) |
| **`S9-M7`** | Root CI & serial production builds (`M7-G1`, closes A08), private operational readiness & least-privilege migrations (`M7-G2`), isolated HTTPS full-stack rehearsal & populated backup/restore (`M7-G3`, closes A07), independent reconciliation & release decision (`M7-G4`) | `.github/workflows/stage9-release.yml` offline CI parity PASS (`66/66` backend, `662/662` web, `53/53` routes, `103/103` stage9 + `9+6` faults); `INV-04` V6 (`f82010c9...` -> `e5e422c6...`, `verifyBuild` PASS); `INV-05` V12 (`17703587...` -> `cd82c206...`, `--verify-saved` `exit 0`, `19/19` checks PASS); `OFF-05` reconciliation (`f71098ac...`); `MAN-01` record | **COMPLETE** (isolated verification; selective commit pending owner auth) |

---

## 2. Final Reconciled Source & Immutable Image Identities

- **Application image build-context manifest (`1,189` files under `nest-boilerplate/nest-boilerplate/`, `web/`, `deploy/caddy/`):**
  - Live `imageSourceHash` = **`e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81`**
  - Matches `INV-04 V6` and `INV-05 V12` **byte-for-byte (`zeroApplicationImageDrift: true`)**.
- **Accepted immutable local release images (`INV-04 V6`, proven live with `--no-build` in `INV-05 V12`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8` (`user: node`)
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d` (`user: node`)
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5` (`user: 1000:1000`)
- **Verification source manifest (`1,231` files):** `0` drift since `INV-05 V12` (`inv05ToLiveDeltas: []`).
- **Explicit non-hidden delta disclosures (per `OFF-05` reconciliation `f71098ac...`):**
  1. `INV-03 V9` -> `INV-04 V6`: `OFF-04` added private operational readiness instrumentation (`src/modules/operations/readiness.ts`, `src/script/region-operations.ts`, read-only `RegionJobs.operationalState()`, and `region-worker.ts` 5 s `/tmp/region-lab-worker-health.json` heartbeat); zero numerical/security/containment policy changes; live `region-worker` execution verified in `INV-05 V12`.
  2. `INV-04 V6` -> `INV-05 V12`: 10 non-image files ONLY (`deploy/compose.yml` line 80 `tmpfs` quotes + 9 rehearsal harness/test files under `deploy/stage9/`).
  3. Operations Runbook Addendum (`docs/REGION-LAB-STAGE9-OFF05-RECONCILIATION-2026-12-15.md` §4): pinned `docs/REGION-LAB-STAGE9-OPERATIONS-RUNBOOK-2026-12-15.md` (`ab75810c...`) preserved untouched; `/tmp` `tmpfs` heartbeat & dump extraction uses `docker exec` (`cat` / `base64`) + container `clock_timestamp()` as proven live in `INV-05 V12`.

---

## 3. Honest Residual Limitations & Exclusions

1. **`productionCalibrated: false`:** Numerical validation covers controlled local fixtures (`Stage 8` V6 + `INV-01` V23) only, never general production infrastructure accuracy.
2. **Isolated verification scope (not public production deployment):** No cloud provider, public DNS/TLS certificate, managed database, SMTP, live OAuth secret rotation, or live AI activation is included.
3. **`MAN-01` attribution:** Recorded as owner-attested manual walkthrough on Windows 11 `26300.10251` + Brave `159.1.101.63` + Windows Narrator (`6/6` items PASS, `0` defects), complementing automated `INV-02` run5 evidence (`968415b4...`).
4. **Uncommitted workspace:** Stage 9 files remain uncommitted on disk (`cleanGitCommitRecorded: false`) until the owner explicitly authorizes selective staging and commits.
5. **Preserved history:** All historical failed/diagnostic runs (`V10`–`V19`, `V21`–`V22`, `INV-03 V6`–`V8`, `INV-04 V4`–`V5`, `INV-05 V5`–`V11`, `h2-2026-11-27`) and inactive drafts (`INV-05 V4`) remain preserved untouched; no consumed single-use attempt was overwritten or silently retried.

---

## 4. Release Decision

**APPROVED FOR STAGE 9 CLOSURE — RELEASE-READY UNDER ISOLATED VERIFICATION (`productionCalibrated: false`).**
All seven fixed milestones (`S9-M1`–`S9-M7`), all eleven mandatory gates (`M4-G1`–`M7-G4`), all five planned standalone physical invocations (`INV-01`–`INV-05`), offline CI parity, and owner-attested `MAN-01` manual accessibility are satisfied within their declared scopes.
