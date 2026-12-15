# Stage 9 INV-03 V7 Run 1 Result Audit (2026-12-15)

**Status:** `FAILED_PHASEA_TEST_DTO_MISMATCH` (`attemptConsumed: true`, `backendAndContainmentChecksPassed: false`)
**Author:** Antigravity (solo; read-only evidence audit)

> [!WARNING]
> - Attempt `1/1` for V7 packet `2d057c77b2c8f93b8915f20b80364613eece40965a8730162bc364fac67ccdb0` is **CONSUMED** and preserved untouched. Do **not** delete, overwrite, or retry V7 `run1`.
> - Per `AGENTS.md` ("Never weaken or delete an existing test to pass; if one is wrong, stop and tell the user"), zero test or backend edits were made during this audit; explicit owner approval is requested below before correcting `test/region-lab-s9-m6.e2e-spec.ts`.
> - **M4-G2 and M6 remain OPEN; Stage 9 remains INCOMPLETE; `productionCalibrated: false`.**

---

## 1. What Passed Live on Real Docker + PostgreSQL + Redis + Frozen Native DLL

1. **Host & Docker preflight (`host-preflight.json`):** `2,171 MiB` RAM, `12` CPUs, AC `Online`, Docker Linux engine verified, isolated ports `5562`/`6396` free, `ownerContainersUntouched: true`.
2. **Real isolated PostgreSQL 16 + Redis 7 lifecycle:** Created with immutable nonce labels, verified via `inspect`, started, passed `pg_isready`, migrated cleanly, and completely removed in `finally`.
3. **Live Phase A passes (`phasea-jest.json`):**
   - `M4-G2.2` (**PASS**, `1,202 ms`): V1 backward compatibility (save, execute real worker, inspect, export v1) preserved alongside V2.
   - `M4-G2.3` (**PASS**, `67 ms`): V2 version export freezes immutable V2 revision snapshot.
4. **Live frozen native host-tree boundary (`inv03-owned-host-tree-v5.dll`, `5c7402ea...`):** **18 / 18** native Windows Job Object trees (`docker-1`..`docker-17` + `phasea` Jest) verified cleanly (`rootExited: true`, `activeProcesses: 0`, `verified: true`, `hostDescendantsVerifiedEmpty: true`).
5. **Teardown (`teardown.json`):** `cleanupErrors: []`, `remainingOwnedContainers: 0`, `unresolvedCreateIntents: []`, `ownershipReconciled: true`, `port5562Free: true`, `port6396Free: true`.
6. **Strict verifier fail-closed check:** `verify-m6-protocol.mjs --verify-run` exited with code `1` as required.

---

## 2. Exact Root Cause + Two Proactive Test Findings (`test/region-lab-s9-m6.e2e-spec.ts` Only; Zero Backend Defects)

1. **Reproduced in V7 `run1` — `M4-G2.1` (`test/region-lab-s9-m6.e2e-spec.ts:320`):**
   - Sent `.post("/v1/region-lab/validate").send({ scenario: v2 }).expect(200)` and received `422 Unprocessable Entity`.
   - `region.controller.ts:154-159` and `region.dto.ts:39-47` (`ValidateRegionDto = createZodDto(versionedDraftScenarioSchema)`) accept the **scenario object directly** as the request body (`.send(v2)`), unlike `POST /v1/region-lab/experiments` which accepts `{ name, description, scenario }`.
2. **Proactive audit finding — `M6-G1.1` (`line 589`) & `M6-G1.3` (`lines 712, 726, 739, 751`):**
   - All five other `/v1/region-lab/validate` calls in `region-lab-s9-m6.e2e-spec.ts` also wrapped the body in `{ scenario: ... }`. In `M6-G1.3`, that would cause `422` from outer DTO rejection instead of genuinely exercising the 4 adversarial rules (`>90 KiB`, `REGION_PROFILE_UNTRUSTED`, `REGION_ADMISSION_LIMIT`, `REGION_SCENARIO_INVALID`).
   - Proposed fix **strengthens** `M6-G1.3`: send raw scenarios (`.send(huge)`, `.send(tampered)`, `.send(storm)`, `.send(badPool)`) AND assert the exact `error.details.reason` (`REGION_PROFILE_UNTRUSTED`, `REGION_ADMISSION_LIMIT`, `REGION_SCENARIO_INVALID`) + `"Request body is too large"` / `VALIDATION_FAILED` on `huge`.
3. **Proactive audit finding — Phase B `ThrottlerStorage` cross-test pollution (`M6-G1.1` lines 603–625 -> `M6-G1.4` lines 773–788):**
   - Production `app.module.ts:92-93` and the E2E module register `ThrottlerGuard` **before** `AuthGuard` (IP-keyed `6/60 s` on `RegionController.submit`).
   - `M6-G1.1` hits `POST /v1/region-lab/experiments/:id/runs` **6 times** (`1` owner + `5` non-owner 404 probes) within ~2 s, completely filling the `6/60 s` IP bucket before `M6-G1.4` runs — which would cause `M6-G1.4`'s very first `POST /runs` (`i = 0`) to return `429` instead of `202`.
   - Proposed fix: reset the in-memory `ThrottlerStorage` in `beforeEach` (alongside the existing `DELETE FROM users` and execution-slot reset), keeping `ThrottlerGuard` identical to production while ensuring `M6-G1.4` genuinely proves `6` consecutive `202` submissions and `429` on the `7th`.

---

## 3. Preserved Evidence

- Artifact inventory (`45` files hashed, SHA-256 `0ca485e556df471d445d7004d1c3e6ecb6fd289d27153d06032e9f19f8e009fa`): `docs/audit/s9-m6-inv03-v7-run1-result-20261215/artifact-inventory.json`
- Result verification: `docs/audit/s9-m6-inv03-v7-run1-result-20261215/result-verification.json`
- Preserved run1 directory: `docs/audit/s9-m6-inv03-v7-20261215/s9-m6-backend-containment-run1/`

---

## 4. Requested Owner Approval (`AGENTS.md` Wrong-Test Rule)

Request owner approval to apply strictly those 3 corrections to `nest-boilerplate/nest-boilerplate/test/region-lab-s9-m6.e2e-spec.ts` (zero backend production changes), add an offline unit test verifying `ValidateRegionDto` + all 4 `M6-G1.3` adversarial reason codes, and prepare a fresh additive **inactive V8 packet** (`docs/audit/s9-m6-inv03-v8-20261215/`, reusing exact frozen qualified DLL `5c7402ea...`, zero native rebuild, preserving V6/`run1` & V7/`run1` untouched).
