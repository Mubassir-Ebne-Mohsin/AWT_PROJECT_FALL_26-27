# Stage 9 M7 — INV-05 V6 Zero-Rebuild Rehearsal Fix & Inactive Packet Review

**Date:** 2026-12-15  
**Scope:** Owner-approved source-only fix under `deploy/stage9/` + offline regressions + fresh INACTIVE `INV-05 V6` packet bound to accepted `INV-04 V6` images (zero image rebuilds, zero native rebuild, zero activation/Docker/rehearsal/commit/push)  
**Verdict:** `ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION` (packet remains `INACTIVE_REVIEW_ONLY`)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Source-Only Fixes (`deploy/stage9/` Only)

Zero application/image-context files were edited (`imageSourceHash: e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` is byte-identical to `INV-04 V6`; production `nest-boilerplate/nest-boilerplate/src/main.ts:16-19` pending-migration boot guard remains strictly enforced):

1. **`deploy/stage9/rehearsal-probe.cjs`:** Added `seedPriorProbe` (`mode === 'seed-prior'`), verifying `to_regclass('public.region_lab_experiments') === null` before and after inserting a genuine pre-migration `users` row (Argon2 hash via `/app/node_modules/argon2`), a genuine `designs` row (`getTemplates()[0]`), and a matching `design_versions` row on `stressforge`.
2. **`deploy/stage9/live-adapters.cjs`:**
   - Ordered `start-and-tls` as: `migrate-prior` (`regionTableAbsent: true`) -> `seed-prior` (populates `users`/`designs` while Region Lab table is absent) -> `migrate-all` (`migrationsCurrent: true`, upgrading populated prior schema in place) -> `compose up -d --no-build --wait api web proxy`.
   - In `migrate-populated`, authenticates over live HTTPS (`POST /v1/auth/login` + `GET /v1/auth/me` + `GET /v1/designs/:priorDesignId` -> `200`) as the pre-migration seeded user to prove end-to-end survival across `migrate-all`, then checks `app-role`, boots `region-worker`, seeds a Region Lab experiment, and proves `refuse-populated-rollback`.
   - Wrapped Caddy `root.crt` copy and post-restart `region-worker` heartbeat copy in bounded `waitFor` loops to eliminate startup/restart copy races.
3. **`deploy/stage9/rehearsal-plan.cjs`:** Added sanitized non-secret `failureCode` alongside unchanged `reason: 'REHEARSAL_PHASE_FAILED:' + currentPhase`.
4. **Regressions & Faults (`adapter-fixture.cjs`, `live-adapters.test.cjs`, `live-probes.test.cjs`, `fault-live-adapters.cjs`):** Enforced the exact `HOSTED_PENDING_MIGRATIONS_API_EXIT_1` boot guard in the offline fixture, added `seedPriorProbe` unit coverage, added transient CA/heartbeat copy retry recovery test, and expanded adapter fault checks from 7 to 9 (`prior seed` & `migrations before api`).

## 2. Offline Verification Evidence

- **Unit & Fake-Native Lifecycle Suite:** `102/102` PASS (`0` failed, `0` skipped)
- **Adapter Mutation Faults (`fault-live-adapters.cjs`):** `9/9` detected (`sourceMutated: false`)
- **Readiness Mutation Faults (`fault-readiness.cjs`):** `6/6` detected (`sourceMutated: false`)
- **CommonJS Syntax Checks:** `24/24` PASS
- **Image Source Manifest Parity:** `imageSourceHash` = `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` (`unchangedFromInv04V6: true`)
- **Packet Verification:** `node deploy/stage9/registry.cjs --verify` -> `PASS` (`verified: true`, `physicalExecution: false`)
- **Review-Only From `C:\WINDOWS\system32`:** `Run-Release.ps1 -Packet 'docs\audit\s9-m7-inv05-v6-20261215\release-packet.proposed.json'` -> `PASS` (`exit 0`, zero host/native/Docker actions)
- **Absent Active Receipt (`--check-approval`):** `FAIL CLOSED` (`exit 1`)

## 3. Exact Inactive `INV-05 V6` Packet Identity

- **Packet File:** `docs/audit/s9-m7-inv05-v6-20261215/release-packet.proposed.json`
- **Packet SHA-256:** `d656385c7d76ddb2d67ccca6f0bd20b45b622546335e5cb4703a31f9563188a6`
- **Inactive Receipt:** `docs/audit/s9-m7-inv05-v6-20261215/approval.inactive.json` (`af957f76c913d0408f31f74d255538550fd6ed60449a497bc78b052d3b5619ef`, `attemptsAuthorized: 0`)
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v6-20261215/`)
- **Status:** `INACTIVE_REVIEW_ONLY` (`readyForExecution: true`, `executionAuthorized: false`, `approval.active.json` / `invocation-consumed.json` / run dir all **ABSENT**)
- **Pins & Bounds:** `1,231` source pins, `14` control pins, `489` host-tool pins, `19` checks, `6` isolated ports `[5552, 6392, 5014, 15443, 15080, 5553]`, `wallMs: 840000` (14 min), `cleanupMs: 120000`, preflight `>= 2,048 MiB`, mid-run floor `>= 512 MiB`, `>= 4` CPUs, AC `Online`, `automaticRetry: false`, frozen DLL `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20`.
- **Bound Accepted `INV-04 V6` Immutable Images (`--no-build`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8`
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d`
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5`
- **Preserved History:** `INV-04 V4`/`V5`/`V6`, `INV-05 V4` (inactive), and consumed `INV-05 V5` (`85` files) remain untouched.

## 4. Next Action

Await explicit separate owner execution authorization for `INV-05 V6` (`d656385c7d76ddb2d67ccca6f0bd20b45b622546335e5cb4703a31f9563188a6`). Do not activate `approval.active.json` until explicitly authorized.
