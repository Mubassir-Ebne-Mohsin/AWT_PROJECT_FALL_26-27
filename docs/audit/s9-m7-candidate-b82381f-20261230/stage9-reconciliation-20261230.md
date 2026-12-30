# Stage 9 Candidate Reconciliation — `b82381f` (+ Option 1 Probe) · 2026-12-30

- **Current Decision: `HOLD`** (isolated verification scope only; **NOT** public deployment; **NOT** `PASS` yet).
- **Historical Stage 9 Closure:** Preserved untouched for the original December 15 isolated images (`e42a2485...`, `INV-04 V6` `f82010c9...`, `INV-05 V12` `17703587...`, `MAN-01` Dec 15 record).
- **Region Lab Confirmatory R3:** Closed at **`51/54`** against `54/54`, **`83.25%`** relative p95 error reduction on `V(0.50, 0.80)`, `confirmatoryNumericalAccepted: false`, `releaseAccepted: false`, **`productionCalibrated: false`**.

## 1. Verified Build & Rehearsal Chain (`C:\Users\mubas\sf9-rc-b82381f-20261230`)

| Artifact | Run ID | Packet SHA-256 | Outcome |
| --- | --- | --- | --- |
| `INV-04 V7` | `s9-m7-build-20261230-b82381f-run1` | `245a875fa758f818465b168c3ed9eac01f4690c99619cc3b55bb77f923a9ed15` | **ACCEPTED FOR BINDING** (`api` `sha256:62ba5c30...` `node`, `web` `sha256:dfaca355...` `node`, `proxy` `sha256:54b287d9...` `1000:1000`; `imageManifestSha256: 8d1ccc28...`; `hostProofSha256: 0bc49959...`) |
| `INV-05 V13` | `s9-m7-rehearsal-20261230-b82381f-run1` | `771f67fa0263ee6be2462eaf0cb291b33efe680888045744722fafe3f0912b63` | Preserved inactive preview (unbound) |
| `INV-05 V14` | `s9-m7-rehearsal-20261230-b82381f-v14-run1` | `c68e5338d17e2391d788f9e91fea401788463de51e6ba1d95fb1c3174e503fea` | Consumed & failed (`0/19`, `MIGRATION_BASELINE_CHANGED`); clean teardown verified |
| Option 1 probe fix | — | `rehearsal-probe.cjs` `762f10aa...`, `live-probes.test.cjs` `06984c2f...` | `109/109` workspace & clean-root tests PASS; `4/4` mutations caught; `imageSourceSha256` unchanged (`11c0c1d2...`) |
| `INV-05 V15` | `s9-m7-rehearsal-20261230-b82381f-v15-run1` | `18995d322c1c4df2e6013b5cfc0d71ca13fc70b5af2a738e704c3adb35f06df2` | **`ACCEPTED_INV05_ISOLATED_REHEARSAL_ONLY`** (`19/19` PASS, `--verify-saved` `exit 0`, clean teardown, `27` samples `2,391 -> 1,429 MiB`, AC `Online`) |

## 2. Eleven-Gate Stage 9 Reconciliation (`M4-G1`–`M7-G4`)

| Gate | Scope | Evidence / Change-Impact Analysis | Status |
| --- | --- | --- | --- |
| **`M4-G1`** | Controlled-extension numerical acceptance | Historical `INV-01` V23 (`b63deaa3...`); `0` changes in `src/modules/region-lab/` or `src/script/`; R3 stays `51/54` / `productionCalibrated: false` | **CLOSED** (historical; `productionCalibrated: false`) |
| **`M4-G2`** | Real-auth isolated-backend V2 workflows | Freshly verified live on `b82381f` in `INV-05 V15` (`real-auth-browser.json` `78ed8b00...`): login, V2 create/edit/save rev 2, 2 completed runs, cancel, reopen, compare, JSON+PDF export, designs smoke, `0` page errors | **CLOSED** |
| **`M5-G1`** | Measured canvas performance (8 GiB hardware) | Commit `436ff61` modified `regional-canvas.tsx` (`20 +-`), `region-topology-preview.tsx` (`12 +-`), and `region-lab.css` (`459 +-`) after historical `INV-02` run5 (`968415b4...`) | **OPEN — FRESH QUALIFICATION OR OWNER WAIVER REQUIRED** |
| **`M5-G2`** | A11y, responsive themes, keyboard/touch & `MAN-01` | Automated compiled-UI Chrome `7/7` + Phase B `2/2` PASS (dev Back-navigation timeout retained); fresh owner **`MAN-01`** 6-task screen-reader walkthrough pending | **OPEN — PENDING `MAN-01`** |
| **`M6-G1`** | Auth, 5-role isolation, CSRF/CORS, throttling | `0` Region Lab API changes; `ec3a008` added role-removal session revocation & POST OAuth (unit/e2e verified); `INV-05 V15` proved live HTTPS CSRF, secure cookies, throttle, Redis revocation across restart; full live 5-role `INV-03` rerun not separately authorized | **CLOSED FOR REGION LAB** (new role-revocation hardening unit/e2e only) |
| **`M6-G2`** | PG slot leasing, idempotency, restart recovery | `0` Region Lab worker/slot changes; `INV-05 V15` proved live PG slot leasing, `api`/`region-worker` restart recovery, idempotent replay (`singleRun: true`), populated 29-migration upgrade & `RegionLabStorage` rollback refusal | **CLOSED** |
| **`M6-G3`** | Per-job Linux OS containment | `0` Region Lab containment changes; `INV-05 V15` proved live Linux cgroup `region-worker` (`256 MiB` / `32` PIDs) & separate-cgroup `operations` readiness + 4 fault rejections | **CLOSED** |
| **`M7-G1`** | CI parity & serial immutable image builds | Offline CI checks passed; `INV-04 V7` accepted (`verifyBuild` PASS); selective commit still pending owner auth | **CLOSED FOR ISOLATED BUILD** (commit pending) |
| **`M7-G2`** | Operational readiness, least privilege, migrations | `INV-05 V15`: `sf_app` least privilege, 29-migration populated upgrade, `RegionLabStorage` rollback refusal, `operations-ready` + 4 fault rejections | **CLOSED** *(non-blocking note below)* |
| **`M7-G3`** | Isolated whole-stack HTTPS rehearsal & backup/restore | `INV-05 V15` (`19/19` PASS, exact 29-migration dump/restore digest match, empty 4-migration rollback/reapply, clean teardown) | **AUTOMATED REHEARSAL CLOSED** (`MAN-01` pending) |
| **`M7-G4`** | Final independent reconciliation & closure decision | Blocked on `MAN-01` owner walkthrough and `M5-G1` disposition | **OPEN — `HOLD`** |

## 3. Unresolved Items & Non-Blocking Disclosures

1. **`MAN-01` (Blocking for `b82381f` closure):** Requires actual owner walkthrough with Narrator or NVDA across all 6 tasks in `docs/audit/s9-m7-candidate-b82381f-20261230/manual-review.md`.
2. **`M5-G1` (Open pending owner decision):** `436ff61` changed `regional-canvas.tsx`, `region-topology-preview.tsx`, and `region-lab.css` after `INV-02` run5. Register & separately authorize a fresh physical `M5-G1` campaign if current-image canvas-performance qualification is required.
3. **Non-blocking — Investigation migrations `down()`:** `AiInvestigations1797500000000`, `InvestigationModelRequests1797500001000`, and `InvestigationGlobalUsage1797500002000` use unconditional `DROP TABLE` in `down()` without retained-data refusal checks (unlike `RegionLabStorage1795600000000`).
4. **Non-blocking — Dev-mode Back navigation:** Initial dev-mode Back traversal timeout in Codex's earlier run remains logged; all `7/7` workflows and `2/2` Phase B checks passed on compiled production build.
5. **Non-blocking — Uncommitted work:** Workspace edits (`rehearsal-probe.cjs`, `live-probes.test.cjs`, shared logs, Stage 9 audit records, plus `2,352` untracked Investigation test artifacts) remain uncommitted awaiting explicit selective-commit instruction.
6. **Non-blocking — Live AI & public deployment:** AI remains disabled (`AI_ENABLED=false`). No public deployment, cloud infra, domain/TLS, paid service, or push is authorized.
