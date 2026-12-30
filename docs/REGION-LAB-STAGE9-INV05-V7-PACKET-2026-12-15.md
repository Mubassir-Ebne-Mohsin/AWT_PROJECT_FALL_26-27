# Stage 9 M7 — INV-05 V7 Zero-Rebuild `pg-tls` Fix & Inactive Packet Review

**Date:** 2026-12-15  
**Scope:** Owner-approved source-only `pg-tls` fix under `deploy/stage9/` + offline regressions + fresh INACTIVE `INV-05 V7` packet bound to accepted `INV-04 V6` images (zero image rebuilds, zero native rebuild, zero activation/Docker/rehearsal/commit/push)  
**Verdict:** `ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION` (packet remains `INACTIVE_REVIEW_ONLY`)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Source-Only Fixes (`deploy/stage9/` Only)

Zero application/image-context files were edited (`imageSourceHash: e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` byte-identical to `INV-04 V6`; `deploy/caddy/Caddyfile` untouched):

1. **`deploy/stage9/rehearsal-context.cjs`:**
   - Appended isolated `https://pg-tls.internal { respond 204 }` to generated `run/private/Caddyfile` so Caddy's local PKI issues a `pg-tls.internal`-SAN leaf cert signed by the same Caddy local CA.
   - Configured `tls-postgres` Docker network aliases `networks: { data: { aliases: ['tls-postgres', 'pg-tls.internal', 'wrong.invalid'] } }`.
2. **`deploy/stage9/live-adapters.cjs`:**
   - Located `pg-tls.internal.crt` via bounded `waitFor` and generated `tls-start.sh` to concatenate leaf + `/caddy/caddy/pki/authorities/local/intermediate.crt` into `/tmp/server.crt` (full chain for clients trusting `public-ca.crt` = `root.crt`).
3. **`deploy/stage9/rehearsal-probe.cjs`:**
   - Removed the ignored `ssl.servername` override (`pg@8.23.1/lib/connection.js:124` unconditionally sets `options.servername = host`).
   - Tested real `pg@8.23.1` host-based TLS using unmodified `databaseTls(true, caFile)`:
     - `host: 'pg-tls.internal'` + trusted `public-ca.crt` -> PASS
     - `host: 'pg-tls.internal'` + wrong CA -> cert rejection
     - `host: 'wrong.invalid'` + trusted `public-ca.crt` -> `ERR_TLS_CERT_ALTNAME_INVALID`
   - Added sanitized non-secret `code` to `probe.cjs` error JSON.
4. **Tests (`adapter-fixture.cjs`, `live-adapters.test.cjs`, `live-probes.test.cjs`):** Asserted `ssl.servername === undefined` in `tlsProbe`, asserted `intermediate.crt` chain concatenation in `tls-start.sh`, and asserted Docker `tls-postgres` aliases `['tls-postgres', 'pg-tls.internal', 'wrong.invalid']`.

## 2. Offline Verification Evidence

- **Unit & Fake-Native Lifecycle Suite:** `102/102` PASS (`0` failed, `0` skipped)
- **Adapter Mutation Faults (`fault-live-adapters.cjs`):** `9/9` detected (`sourceMutated: false`)
- **Readiness Mutation Faults (`fault-readiness.cjs`):** `6/6` detected (`sourceMutated: false`)
- **CommonJS Syntax Checks:** `24/24` PASS
- **Image Source Manifest Parity:** `imageSourceHash` = `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` (`unchangedFromInv04V6: true`)
- **Packet Verification:** `--verify` PASS (`verified: true`, `physicalExecution: false`), review-only `Run-Release.ps1` from `C:\WINDOWS\system32` PASS, absent `--check-approval` fails closed (`exit 1`).

## 3. Exact Inactive `INV-05 V7` Packet Identity

- **Packet File:** `docs/audit/s9-m7-inv05-v7-20261215/release-packet.proposed.json`
- **Packet SHA-256:** `4ee65a51425da2bfabe746f106112fbf90b2a155b725a4a087b0b0d5d17815cb`
- **Inactive Receipt:** `docs/audit/s9-m7-inv05-v7-20261215/approval.inactive.json` (`c193b57869eb2cc3b23552f5a3d9ab960ed9ef4a418966beb5005645f5e9917a`, `attemptsAuthorized: 0`)
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v7-20261215/`)
- **Status:** `INACTIVE_REVIEW_ONLY` (`readyForExecution: true`, `executionAuthorized: false`, `approval.active.json` / `invocation-consumed.json` / run dir all **ABSENT**)
- **Pins & Bounds:** `1,231` source pins, `14` control pins, `489` host-tool pins, `19` checks, `6` ports `[5552, 6392, 5014, 15443, 15080, 5553]`, `wallMs: 840000`, `cleanupMs: 120000`, preflight `>= 2,048 MiB`, mid-run floor `>= 512 MiB`, `>= 4` CPUs, AC `Online`, `automaticRetry: false`, frozen DLL `5c7402ea...`.
- **Bound Accepted `INV-04 V6` Immutable Images (`--no-build`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8`
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d`
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5`

## 4. Next Action

Await explicit separate owner execution authorization for `INV-05 V7` (`4ee65a51425da2bfabe746f106112fbf90b2a155b725a4a087b0b0d5d17815cb`). Do not activate `approval.active.json` until explicitly authorized.
