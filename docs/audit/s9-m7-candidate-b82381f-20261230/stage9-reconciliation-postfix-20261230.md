# Stage 9 Post-Fix Candidate Reconciliation — `b82381f` + Workspace UI Fixes · 2026-12-30

- **Current Decision: `HOLD`** (isolated verification scope only; **NOT** public deployment; **10 of 11 gates technically closed**, awaiting final **`MAN-01`** disposition only).
- **Clean Release Root:** `C:\Users\mubas\sf9-rc-b82381f-postfix-20261230` (`1,648` `CANDIDATE_SOURCE_V2` pins, `14` controls, `11`-file delta [`8` modified + `3` added] from `b82381f`, `sourceSha256: 765b8fdf3836365f43393931bed90ab3f694e87db16643c546e46e5282bd033a`, `imageSourceSha256: cc39030cb105b2d9d6516bb6e741d0bea008a65558fc2f026b300e461e3b2c17`).
- **Preserved History:** Original December 15 Stage 9 isolated acceptance (`INV-04 V6`, `INV-05 V12`, Dec 15 `MAN-01`), pre-fix `b82381f` clean root (`INV-04 V7`, `INV-05 V13`–`V15`), pre-fix `stage9-reconciliation-20261230.md`, `INV-02 R2` (`c767d9bf...`), and Calibration R1–R3 (`51/54`, `83.25%` p95 error reduction, `productionCalibrated: false`).

## 1. Post-Fix Verified Chain

| Invocation | Run ID | Packet / Protocol SHA-256 | Outcome |
| --- | --- | --- | --- |
| **`INV-02 R3`** | `s9-m5-perf-a11y-b82381f-postfix-run1` | `29f075e0697ac2f692c06cf4c19f11d9ba20c505cfe487554f22911767bce412` | **`ACCEPTED_M5_G1_AND_AUTOMATED_M5_G2_CLOSED`** (`6n/3e` `10.0/10.3 ms`, `36n/120e` `10.0/10.3–10.4 ms`, `0` rerenders, `6/6` viewports, `7/7` states, `0` errors) |
| **`INV-04 V8`** | `s9-m7-build-20261230-b82381f-postfix-run1` | `0d1afe7839d8949c2571a168d0093644490398985f6dc6a7d3fd68a5ec388cfb` | **`INV04_BUILDS_ACCEPTED_FOR_INV05_BINDING`** (`api` `sha256:ba9ba97a...` `node`, `web` `sha256:532791e5...` `node`, `proxy` `sha256:e8c2204f...` `1000:1000`; `imageManifest: 089d08e2...`; `hostProof: ac7239e7...`) |
| **`INV-05 V16`** | `s9-m7-rehearsal-20261230-b82381f-postfix-v16-run1` | `8358520c8ac4e162f132fe12cf4b687027e2d3a43d63504744b94d29c0c4ebed` | **`ACCEPTED_INV05_ISOLATED_REHEARSAL_ONLY`** (**`19/19` PASS**, `--verify-saved` PASS, `ownedContainers/Volumes/Networks: 0`, `portsFree: true`, `hostDescendantsVerifiedEmpty: true`, `0` stderr B, `30` samples `2,504 → 1,464 → 2,085 MiB`, AC `Online`) |

## 2. Eleven-Gate Stage 9 Reconciliation (`M4-G1`–`M7-G4`)

| Gate | Scope | Evidence | Status |
| --- | --- | --- | --- |
| **`M4-G1`** | Controlled-extension numerical acceptance | Historical `INV-01` V23 (`b63deaa3...`); `0` backend engine changes; R3 stays `51/54` / `productionCalibrated: false` | **CLOSED** (historical; `productionCalibrated: false`) |
| **`M4-G2`** | Real-auth isolated-backend V2 workflows | Verified live on post-fix `web` image (`sha256:532791e5...`) in **`INV-05 V16`** (`real-auth-browser.json` `8f8ce0b8...`, `0` page errors) | **CLOSED** |
| **`M5-G1`** | Measured canvas performance (8 GiB hardware) | Freshly verified on post-fix `web/` in **`INV-02 R3`** (`result-verification.json`, `3,121 MiB`, `12` CPUs, AC `Online`) | **CLOSED** |
| **`M5-G2`** | A11y, responsive themes, keyboard/touch & `MAN-01` | Automated **`INV-02 R3`** Phase B (`6/6` viewports, `7/7` states, Back/Forward PASS) + Step 1 local browser retest (`6/6` PASS, `0` errors) + unit/mutation checks; **official human `MAN-01` screen-reader disposition pending** | **OPEN — PENDING `MAN-01` DISPOSITION** |
| **`M6-G1`** | Auth, 5-role isolation, CSRF/CORS, throttling | `0` Region Lab API changes; `INV-05 V16` proved live HTTPS CSRF, secure cookies, throttle, Redis revocation across restart | **CLOSED** (Region Lab scope) |
| **`M6-G2`** | PG slot leasing, idempotency, restart recovery | `INV-05 V16` proved live PG slot leasing, `api`/`region-worker` restart recovery, 29-migration upgrade & `RegionLabStorage` rollback refusal | **CLOSED** |
| **`M6-G3`** | Per-job Linux OS containment | `INV-05 V16` proved live Linux cgroup `region-worker` & separate-cgroup `operations` readiness + 4 fault rejections | **CLOSED** |
| **`M7-G1`** | CI parity & serial immutable image builds | Offline CI + **`45/45`** clean-root `deploy/stage9` tests + **`INV-04 V8`** accepted (`verifyBuild` PASS); selective commit pending owner auth | **CLOSED** (isolated build; commit pending) |
| **`M7-G2`** | Operational readiness, least privilege, migrations | `INV-05 V16`: `sf_app` least privilege, 29-migration populated upgrade, rollback refusal, `operations-ready` + 4 fault rejections | **CLOSED** *(non-blocking note below)* |
| **`M7-G3`** | Isolated whole-stack HTTPS rehearsal & backup/restore | **`INV-05 V16`** (**`19/19` PASS**, `backup.dump` `53a7788d...`, empty 4-migration rollback/reapply, clean teardown) | **CLOSED** (automated rehearsal) |
| **`M7-G4`** | Final independent reconciliation & closure decision | Sole remaining item: owner choice on **`MAN-01`** (**Option A:** 2-min real Narrator check for true `PASS`; **Option B:** explicit honest `WAIVED_BY_OWNER`) | **OPEN — `HOLD` FOR `MAN-01`** |

## 3. Non-Blocking Disclosures
1. **Calibration boundary:** Confirmatory R3 closed at `51/54` (`83.25%` p95 error reduction); `productionCalibrated: false`.
2. **AI disabled:** `AI_ENABLED=false`.
3. **Investigation migrations `down()`:** The 3 Investigation migrations (`1797500000000`–`1797500002000`) use unconditional `DROP TABLE` in `down()` without retained-data refusal checks.
4. **Transient localhost note:** During Step 1 local browser retest on `localhost:3000`, two early `Compare saved results` clicks right after run completion briefly showed `Could not reach the server` before succeeding cleanly (`0` page errors in `INV-05 V16` HTTPS rehearsal).
5. **Uncommitted workspace & isolated scope:** All changes and `2,352` untracked Investigation artifacts remain uncommitted awaiting explicit selective-commit instruction. Stage 9 covers isolated verification only — no public deployment, domain/TLS, cloud infra, or push is authorized.
