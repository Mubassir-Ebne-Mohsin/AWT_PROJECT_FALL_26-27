# Stage 9 `INV-05 V11` `run1` Read-Only Saved-Evidence Audit & Preservation (2026-12-15)

- **Scope:** Read-only offline audit and preservation of owner-executed standalone isolated release rehearsal `INV-05 V11` (`s9-m7-rehearsal-20261215-run1`). Zero edits to `INV-05 V11`, `INV-04 V4–V6`, `INV-05 V4–V10`, source files, or tests; zero Docker/rehearsal/native/activation/commit/push actions.
- **Verdict:** **`FAILED_RESTART_REPLAY_HTTP_200_VS_202_ASSERTION`** (attempt **CONSUMED**; do not rerun `INV-05 V11`).
- **Stage 8:** `COMPLETE` (`1baef714...`, unchanged). **Stage 9:** `INCOMPLETE`. **`productionCalibrated: false`**.

## 1. Exact Identities & Strict Fail-Closed Verification

| Artifact | Value / SHA-256 |
| --- | --- |
| `INV-05 V11` packet | `docs/audit/s9-m7-inv05-v11-20261215/release-packet.proposed.json` (`083eeeef86602da4c30adde3a2061e9a0fca53dd21d3b94f3bd1cf076dc05c84`) |
| Active receipt | `docs/audit/s9-m7-inv05-v11-20261215/approval.active.json` (`eab4a324d86800c1c8e8461140b83bf0005d5f8dbe4725e079a3ddd76fb95ba1`) |
| `rehearse-release.cjs --verify-saved` | **Failed closed** (`exit 2`, `INV05_SAVED_VERIFICATION_FAILED`) |
| Preserved `INV-05 V11` inventory | `docs/audit/s9-m7-inv05-v11-run1-result-20261215/artifact-inventory.json` (`bdc8c855f132beef9d1094894780d7a2e3392f328279b6c7e9bc973dd9b6fa67`, `122` files) |
| Audit verification JSON | `docs/audit/s9-m7-inv05-v11-run1-result-20261215/result-verification.json` (`2078aed05244d06e10f3758f5ab4224fcf35ed6b9378d348256d3f88ab6ae190`) |
| Preserved `INV-04 V6` image manifest | `592b5db9134ff9dad3dc9b906af1555b6a685d8f951ddf16312066a22d170d30` (intact) |
| Preserved `INV-03 V9` saved hashes | `495/495` verified intact |
| Unbound `INV-05 V4` | `approval.active.json` absent (untouched/inactive) |

## 2. What Passed Live (`12/19` Registered Checks + Host/Cleanup Proof)

- **Host safety (`inv05-host-result.json`):** `18` samples over `84.8 s`, `2,224 -> 759 -> 1,092 MiB` available RAM (preflight `>= 2,048 MiB`, mid-run min `759 >= 512 MiB`), `12` logical CPUs, AC `Online` throughout.
- **Native Job & Docker teardown (`inv05-host-result.json`, `owned-cleanup.json`, `external-cleanup.json`):** `2/2` native Job trees (`inv05-parent` exit `2`, `inv05-cleanup` exit `0`), `activeProcesses: 0`, `hostDescendantsVerifiedEmpty: true`, `cleanupErrors: []`; `0` owned containers, `0` owned volumes, `0` owned networks, all 6 isolated ports `[5552, 6392, 5014, 15443, 15080, 5553]` free, `errors: []`.
- **Phase 1 `start-and-tls` (`6/6` PASS — `tls-and-proxy.json`):** `https-trusted-ca`, `https-untrusted-ca-rejected`, `pg-tls-trusted`, `pg-tls-untrusted-rejected`, `pg-tls-hostname-rejected`, `proxy-csrf-and-forwarding`.
- **Phase 2 `migrate-populated` (`3/3` PASS — `migration-and-roles.json`):** `least-privilege`, `populated-prior-schema-migration`, `populated-rollback-refused`.
- **Phase 3 `browser` (`3/3` PASS — `real-auth-browser.json`):** `real-auth-region-v2-browser`, `designs-browser-smoke`, `zero-page-errors` (`schemaVersion: 2`, `savedRevision: 2`, `realLogin: true`, `canvasVisible: true`, `reopened: true`, `completedRuns: 2`, `comparison: true`, `cancelled: true`, `designsSmoke: true`, `pageErrors: []`, `region-run.json` `44,385 B`, `region-run.pdf` `7,608 B`, `region-v2-real-auth.png` `78,915 B`, `designs-real-auth.png` `169,532 B`).
- **Phase 4 `restart` (passed up to line 50):** logout `204`, `GET /v1/auth/me` `401`, Redis restart (`docker-0025/0026`), revocation survival `401`, re-login `200`, `region-worker` stop (`docker-0027/0028`), queued run enqueue `202`, `api` restart (`docker-0029/0030`) preserving `queued` state, `region-worker` restart (`docker-0031`), and run completion (`status === 'completed'`).

## 3. Exact Root Cause & Proactive Audit of Remaining Phases 5–6

### Primary V11 Failure (Phase 4 `restart`, `workload-result.json`: `REHEARSAL_PHASE_FAILED:restart`, `ERR_ASSERTION`)
- `nest-boilerplate/nest-boilerplate/src/modules/region-lab/region.controller.ts:219` explicitly returns **HTTP `200`** when an idempotent `requestId` submission is replayed (`res.status(accepted.replayed ? 200 : 202)`).
- `deploy/stage9/live-adapters.cjs:50` asserted HTTP **`202`** (`requestData(await ctx.api('POST', ..., { expectedRevision, requestId }), 202)`), throwing `ERR_ASSERTION` on the valid `200` replay response.
- Offline fake `deploy/stage9/adapter-fixture.cjs:14` returned `202` even on duplicate `requestId`, masking the mismatch offline.

### Proactive Latent Bugs Found in Remaining Phases 5–6 (Preventing a Follow-Up Failure in V12)
1. **`docker cp` cannot read files inside `tmpfs` mounts (`deploy/stage9/live-adapters.cjs:53` & `:59`):**
   - Both `postgres` (`deploy/compose.yml:150`: `tmpfs: ['/var/run/postgresql:uid=70,gid=70', /tmp]`) and `region-worker` (`deploy/compose.yml:80`: `tmpfs: ['/tmp:size=16m,noexec,nosuid,nodev']`) mount `/tmp` as `tmpfs`.
   - Docker Engine's `docker cp` reads from container rootfs/volumes and cannot see files inside `tmpfs` mounts. Both `ctx.copy('postgres', '/tmp/s9-m7.dump', dump)` (Phase 5) and `ctx.copy('region-worker', '/tmp/region-lab-worker-health.json', file)` (Phase 6) would fail live.
   - **Zero-rebuild fix:** Read inside each owned container's mount namespace via `docker exec`:
     - Phase 5: `ctx.docker(['exec', pg, 'base64', '/tmp/s9-m7.dump'], { timeoutMs: 30000 })`, decode base64, verify `PGDMP` custom-dump header and size `1..64 MiB`, write `backup.dump`, hash bytes.
     - Phase 6: `ctx.docker(['exec', workerId, 'cat', '/tmp/region-lab-worker-health.json'], { allowedCodes: [0, 1], timeoutMs: 5000 })`, verify bounded valid JSON `<= 4,096 B`, write `private/operator/worker-health.json`.
2. **WSL2 vs. Windows host clock skew on `verifiedAt` (`deploy/stage9/live-adapters.cjs:55`):**
   - `nest-boilerplate/nest-boilerplate/src/modules/operations/readiness.ts:17` requires `at <= now && now - at <= maximum` evaluated inside the WSL2 Linux `operations` container.
   - `live-adapters.cjs:55` stamped `verifiedAt: Date.now()` on the Windows host; if WSL2's clock lags Windows by even milliseconds, `operations` would reject the fresh backup receipt.
   - **Zero-rebuild fix:** Query the container clock (`SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint`) via `ctx.sql(...)` (falling back to `Date.now()` only in offline fixtures).
3. **Verified safe without edits:** All 26 migrations contain zero `CREATE EXTENSION` statements (`gen_random_uuid()` and `sha256()` are built into PostgreSQL 16); `sf_migrator` owns `stressforge_restore` and `stressforge_empty` (hence schema `public`); TypeORM `showMigrations()` checks `hasTable('migrations')` before creating anything, so `sf_app` succeeds in `operations`; `dist/script/region-operations.js` and `readiness.ts` are pinned inside the accepted `INV-04 V6` `api` image.

## 4. Proposed Zero-Rebuild Fix Plan (`INV-05 V12`) — Awaiting Owner `"Proceed"`

- Edit **only** `deploy/stage9/{live-adapters.cjs,adapter-fixture.cjs,live-adapters.test.cjs}` (all outside `imageSourcePins`, leaving `imageSourceHash` `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` byte-identical — **zero image rebuilds, zero native rebuilds**, reusing the 3 accepted `INV-04 V6` immutable images).
- Run full offline suite (`deploy/stage9/` tests + adapter/readiness faults + syntax) and bind a fresh **INACTIVE** `INV-05 V12` packet for separate owner execution authorization.
