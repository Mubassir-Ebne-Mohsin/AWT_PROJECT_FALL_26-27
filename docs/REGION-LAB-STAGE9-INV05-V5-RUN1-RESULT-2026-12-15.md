# Stage 9 M7 — INV-05 V5 Run 1 Saved-Evidence Audit (`FAILED_START_AND_TLS_PENDING_MIGRATION_BOOT_GUARD`)

**Date:** 2026-12-15  
**Scope:** Independent read-only saved-evidence audit & preservation of consumed failed `INV-05 V5` (`s9-m7-rehearsal-20261215-run1`)  
**Verdict:** `FAILED_START_AND_TLS_PENDING_MIGRATION_BOOT_GUARD` (attempt consumed; preserved untouched; zero retry)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Execution & Fail-Closed Summary

- **Packet:** `docs/audit/s9-m7-inv05-v5-20261215/release-packet.proposed.json` (`6fbe8350535e22059f80a1fc2f0809b437ff55f918ee003752f3f0b46b02a460`)
- **Active Receipt:** `docs/audit/s9-m7-inv05-v5-20261215/approval.active.json` (`f4f46c47...`, `attemptsAuthorized: 1`)
- **Consumption Marker:** `docs/audit/s9-m7-inv05-v5-20261215/invocation-consumed.json` (`consumed: true`; single attempt consumed)
- **Workload Result (`workload-result.json`):** `status: FAILED_OR_INCOMPLETE`, `reason: REHEARSAL_PHASE_FAILED:start-and-tls`, `checks: []`, `resourcesClean: true`
- **Strict Verifier (`rehearse-release.cjs --verify-saved`):** **FAILS CLOSED** (`exit 2`, `INV05_SAVED_VERIFICATION_FAILED`)
- **Saved Audit Artifacts:**
  - `docs/audit/s9-m7-inv05-v5-run1-result-20261215/result-verification.json`
  - `docs/audit/s9-m7-inv05-v5-run1-result-20261215/artifact-inventory.json` (`679ddf5784cbd5e143363684191336b2efba53e7d0803892920152a3ede690ff`, `85` preserved files)

## 2. What Passed Live & Clean Teardown

1. **Preflight & Resource Safety (`inv05-host-result.json`):** `8` samples (`2,343 MiB` preflight -> `1,660 MiB` min, `12` logical CPUs, AC `Online` throughout); `2/2` native Job trees (`inv05-parent` PID 7968 `exitCode: 2`, `inv05-cleanup` PID 15556 `exitCode: 0`, both `rootExited: true`, `activeProcesses: 0`, `verified: true`); `hostDescendantsVerifiedEmpty: true`, `cleanupErrors: []`.
2. **Owned Docker & Port Teardown (`external-cleanup.json` & `owned-cleanup.json`):** `ownedContainers: 0`, `ownedVolumes: 0`, `ownedNetworks: 0`, `portsFree: true`, `errors: []`.
3. **Containers & Steps Verified Live Inside `start-and-tls` (`docker-0005.log`–`docker-0008.log`):**
   - `validate` container (`docker-0005.log`): `Hosting environment validated; no values displayed` -> **PASS**
   - `postgres` & `redis` (`docker-0006.log`): both created, started, and reached **Healthy**
   - `probe('migrate-prior')` (`docker-0007.log`): `{"priorSchemaApplied":true,"regionTableAbsent":true}` -> **PASS**
   - `proxy` & `web` (`docker-0008.log`): both created, started, and reached **Healthy**
   - `api` (`docker-0008.log:38`): `container stressforge-s9-m7-c474d0c06583fb27-api exited (1)`

## 3. Exact Root Cause (Zero Image Rebuild Required)

- **Production boot guard (`nest-boilerplate/nest-boilerplate/src/main.ts:16-19`):**
  ```ts
  if (appConfig.env.HOSTED_MODE && await app.get(DataSource).showMigrations()) {
    await app.close();
    throw new Error("Pending migrations: run the dedicated migration job before starting the API");
  }
  ```
- **Rehearsal ordering bug (`deploy/stage9/live-adapters.cjs:10-11`):**
  - Line 10 runs `ctx.probe('migrate-prior')`, deliberately omitting the final Stage 9 migration (`RegionLabStorage1795600000000`) so `region_lab_experiments` is absent and `DataSource.showMigrations()` returns `true`.
  - Line 11 immediately launches `api` (`HOSTED_MODE=true`) **before** `migrate-all` has run. The production `api` container rightly refuses to boot and exits `(1)`.
- **Additional proactive race conditions identified during full-adapter audit:**
  1. `live-adapters.cjs:49 -> 55`: `backup-restore` stops `region-worker` (unlinking `/tmp/region-lab-worker-health.json` on `SIGTERM`), runs `compose start region-worker`, and `operations` immediately calls `docker cp` before `region-worker` finishes `ds.initialize()` + `heartbeat()`. Needs a bounded `waitFor` poll for the fresh heartbeat file.
  2. `live-adapters.cjs:12`: `docker cp proxy:/data/caddy/pki/authorities/local/root.crt` immediately after `compose up -d --wait` should tolerate brief local-CA initialization via bounded `waitFor`.
  3. Failure diagnostics: `rehearsal-plan.cjs` drops error details (`REHEARSAL_PHASE_FAILED:<phase>` only); recording a sanitized non-secret failure code/name improves auditability without leaking secrets.

## 4. Zero-Image-Rebuild Source-Only Fix Plan (Next Step)

Because `deploy/stage9/source-manifest.cjs:imageSourcePins` includes only `nest-boilerplate/nest-boilerplate/`, `web/`, and `deploy/caddy/`, fixing the rehearsal harness under `deploy/stage9/` leaves `imageSourceHash` (`e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81`) **byte-identical** and reuses all three accepted `INV-04 V6` immutable images with **zero image rebuilds** and **zero weakening** of `src/main.ts`:

1. Keep `src/main.ts:16-19` untouched (production pending-migration refusal stays strictly enforced).
2. In `deploy/stage9/rehearsal-probe.cjs` + `live-adapters.cjs`:
   - After `probe('migrate-prior')` confirms `regionTableAbsent: true`, run a new `probe('seed-prior')` that inserts a real pre-migration `users` row (with bcrypt hash of the rehearsal password) and a real pre-migration `designs` row while `region_lab_experiments` is still **absent**, returning their IDs and pre-migration digests.
   - Run `probe('migrate-all')` in place on that populated prior-schema database (`migrationsCurrent: true`) and confirm the pre-migration `users`/`designs` rows survived identically.
   - Start `api`, `web`, and `proxy` (`--no-build --wait`) — now `api` boots cleanly with current migrations — and run all `start-and-tls` HTTPS/PG-TLS/CSRF/cookie/rate-limit checks.
   - In `migrate-populated`, verify live over HTTPS (`POST /v1/auth/login` as the pre-migration user + `GET /v1/designs/:priorDesignId` -> `200`) that the pre-migration user and design survived `migrate-all`, run `probe('app-role')`, boot `region-worker`, seed a Region Lab experiment via API, and run `probe('refuse-populated-rollback')`.
3. Add bounded `waitFor` around Caddy `root.crt` copy and post-restart `region-worker` heartbeat copy, plus non-secret failure-reason preservation.
4. Add focused offline unit & fault regressions in `deploy/stage9/` covering the new sequence and races, run full offline `deploy/stage9/` test/fault/syntax verification, and bind a fresh **inactive** `INV-05 V6` packet reusing the accepted `INV-04 V6` images (`api`, `web`, `proxy`) for separate owner execution authorization.
