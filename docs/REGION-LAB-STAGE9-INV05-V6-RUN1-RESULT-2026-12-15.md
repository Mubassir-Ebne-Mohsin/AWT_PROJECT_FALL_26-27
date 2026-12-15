# Stage 9 M7 — INV-05 V6 Run 1 Saved-Evidence Audit (`FAILED_START_AND_TLS_PG_TLS_PROBE_SERVERNAME_AND_INTERMEDIATE_CHAIN`)

**Date:** 2026-12-15  
**Scope:** Independent read-only saved-evidence audit & preservation of consumed failed `INV-05 V6` (`s9-m7-rehearsal-20261215-run1`)  
**Verdict:** `FAILED_START_AND_TLS_PG_TLS_PROBE_SERVERNAME_AND_INTERMEDIATE_CHAIN` (attempt consumed; preserved untouched; zero retry)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Execution & Fail-Closed Summary

- **Packet:** `docs/audit/s9-m7-inv05-v6-20261215/release-packet.proposed.json` (`d656385c7d76ddb2d67ccca6f0bd20b45b622546335e5cb4703a31f9563188a6`)
- **Active Receipt:** `docs/audit/s9-m7-inv05-v6-20261215/approval.active.json` (`41891f38...`, `attemptsAuthorized: 1`)
- **Consumption Marker:** `docs/audit/s9-m7-inv05-v6-20261215/invocation-consumed.json` (`consumed: true`; single attempt consumed)
- **Workload Result (`workload-result.json`):** `status: FAILED_OR_INCOMPLETE`, `reason: REHEARSAL_PHASE_FAILED:start-and-tls`, `failureCode: Error`, `resourcesClean: true`
- **Strict Verifier (`rehearse-release.cjs --verify-saved`):** **FAILS CLOSED** (`exit 2`, `INV05_SAVED_VERIFICATION_FAILED`)
- **Saved Audit Artifacts:**
  - `docs/audit/s9-m7-inv05-v6-run1-result-20261215/result-verification.json`
  - `docs/audit/s9-m7-inv05-v6-run1-result-20261215/artifact-inventory.json` (`1cc917c566b2538812f21447dcd0979c56c751217244d822f29b281dd4fc4d6f`, `98` preserved files)

## 2. What Passed Live & Clean Teardown

All V6 fixes worked end-to-end on real hardware:
1. **Preflight & Resource Safety (`inv05-host-result.json`):** `11` samples (`2,180 MiB` preflight -> `1,585 MiB` min, `12` CPUs, AC `Online` throughout); `2/2` native Job trees clean (`hostDescendantsVerifiedEmpty: true`, `cleanupErrors: []`).
2. **Owned Docker & Port Teardown (`external-cleanup.json` & `owned-cleanup.json`):** `ownedContainers: 0`, `ownedVolumes: 0`, `ownedNetworks: 0`, `portsFree: true`, `errors: []`.
3. **Steps Verified Live Inside `start-and-tls` (`docker-0005.log`–`docker-0016.log`):**
   - `validate` (`docker-0005.log`): PASS
   - `postgres` & `redis` (`docker-0006.log`): Healthy
   - `probe('migrate-prior')` (`docker-0007.log`): `{"priorSchemaApplied":true,"regionTableAbsent":true}` -> PASS
   - `probe('seed-prior')` (`docker-0008.log`): `{"seededPrior":true,"regionTableAbsent":true,"userId":"43b81186-...","designId":"3893b3e3-..."}` -> PASS
   - `probe('migrate-all')` (`docker-0009.log`): `{"migrationsCurrent":true}` -> PASS
   - `api`, `web`, `proxy` (`docker-0010.log`): **ALL THREE HEALTHY**
   - Caddy CA copy (`public-ca.crt` = `CN=Caddy Local Authority - 2026 ECC Root`), trusted HTTPS `/v1/health`, untrusted HTTPS rejected, hostile `Origin` CSRF (`403`), `/v1/auth/register` (`HttpOnly`/`Secure`/`SameSite=Lax`), `/v1/templates`, `POST /v1/designs`: **ALL PASSED**
   - `find localhost.crt` (`docker-0014.log`) and `tls-postgres` (`docker-0015.log`): **Healthy**
   - `probe('pg-tls')` (`docker-0016.log`): `{"passed":false,"reason":"REHEARSAL_PROBE_FAILED"}`

## 3. Exact Dual Root Cause (Zero Image Rebuild Required)

1. **`pg@8.23.1` unconditionally overwrites `options.servername = host`:**
   - Verified in `nest-boilerplate/nest-boilerplate/node_modules/.pnpm/pg@8.23.1/node_modules/pg/lib/connection.js:107-125`: after `Object.assign(options, self.ssl)`, `pg` unconditionally executes `if (net.isIP(host) === 0) options.servername = host`.
   - `deploy/stage9/rehearsal-probe.cjs:29-31` connected with `host: 'tls-postgres'` and tried to override `ssl.servername = 'localhost'`. `pg@8.23.1` overwrote `servername` back to `'tls-postgres'`, causing the `localhost`-SAN cert to fail with `ERR_TLS_CERT_ALTNAME_INVALID`.
2. **Missing Caddy intermediate CA in PostgreSQL `ssl_cert_file`:**
   - Caddy's local PKI uses a two-tier chain (`root.crt` -> `intermediate.crt` -> leaf `.crt`). `tls-start.sh` copied only the leaf cert into `/tmp/server.crt`, omitting `/caddy/caddy/pki/authorities/local/intermediate.crt`, so a client trusting only `public-ca.crt` (`root.crt`) cannot verify the leaf certificate chain.

## 4. Zero-Image-Rebuild Source-Only Fix Plan (`INV-05 V7`)

All fixes live strictly under `deploy/stage9/` (`imageSourceHash: e42a2485...` remains byte-identical; reuses accepted `INV-04 V6` images with **zero image rebuilds**):

1. **`deploy/stage9/rehearsal-context.cjs`:**
   - Append isolated site block `tls-postgres { respond 204 }` to the generated `run/private/Caddyfile` (leaving `deploy/caddy/Caddyfile` untouched!) so Caddy's local PKI issues a genuine cert with SAN=`tls-postgres` signed by the exact same Caddy local CA.
   - Give `tls-postgres` Docker network aliases `networks: { data: { aliases: ['tls-postgres', 'wrong.invalid'] } }` so `wrong.invalid` resolves to the exact same `tls-postgres` container over TCP for a genuine `ERR_TLS_CERT_ALTNAME_INVALID` negative test.
2. **`deploy/stage9/live-adapters.cjs`:**
   - Locate Caddy's `tls-postgres.crt` (bounded `waitFor`) and write `tls-start.sh` to concatenate the leaf cert + `/caddy/caddy/pki/authorities/local/intermediate.crt` into `/tmp/server.crt` (full chain) while keeping `public-ca.crt` as `root.crt` only.
3. **`deploy/stage9/rehearsal-probe.cjs`:**
   - Remove the ignored `servername` hack in `tlsProbe`; test real `pg@8.23.1` behavior directly using unmodified `databaseTls(true, caFile)`:
     - Trusted: `host: 'tls-postgres'` + `databaseTls(true, '/run/stage9/public-ca.crt')` -> **PASS**
     - Wrong CA: `host: 'tls-postgres'` + `{ rejectUnauthorized: true, ca: tls.rootCertificates[0] }` -> **REJECTED (cert error)**
     - Wrong hostname: `host: 'wrong.invalid'` + `databaseTls(true, '/run/stage9/public-ca.crt')` -> **REJECTED (`ERR_TLS_CERT_ALTNAME_INVALID`)**
   - Include sanitized non-secret `code` in `probe.cjs` error JSON (no env/secrets).
4. **Offline regressions & fresh inactive `INV-05 V7` packet:** Update `live-probes.test.cjs` and `live-adapters.test.cjs` to enforce real `pg` `host`-based SNI + intermediate-chain inclusion, run full `deploy/stage9/` offline test/fault/syntax checks, and bind fresh inactive `INV-05 V7` to the accepted `INV-04 V6` images for separate owner execution authorization.
