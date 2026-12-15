# Stage 9 M7 — INV-05 V8 Run 1 Saved-Evidence Audit (`FAILED_MIGRATE_POPULATED_COMPOSE_YAML_UNQUOTED_TMPFS`)

**Date:** 2026-12-15  
**Scope:** Independent read-only saved-evidence audit & preservation of consumed failed `INV-05 V8` (`s9-m7-rehearsal-20261215-run1`)  
**Verdict:** `FAILED_MIGRATE_POPULATED_COMPOSE_YAML_UNQUOTED_TMPFS` (not memory-related; attempt consumed; preserved untouched; zero retry)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Execution & Fail-Closed Summary

- **Packet:** `docs/audit/s9-m7-inv05-v8-20261215/release-packet.proposed.json` (`dca5746d91e489d34a387c4f1701d2f82a84874a5f50e4c4ae27b8354993a68b`)
- **Active Receipt:** `docs/audit/s9-m7-inv05-v8-20261215/approval.active.json` (`92b47075...`, `attemptsAuthorized: 1`)
- **Consumption Marker:** `docs/audit/s9-m7-inv05-v8-20261215/invocation-consumed.json` (`consumed: true`; single attempt consumed)
- **Workload Result (`workload-result.json`):** `status: FAILED_OR_INCOMPLETE`, `reason: REHEARSAL_PHASE_FAILED:migrate-populated`, `failureCode: Error`, `resourcesClean: true`
- **Strict Verifier (`rehearse-release.cjs --verify-saved`):** **FAILS CLOSED** (`exit 2`, `INV05_SAVED_VERIFICATION_FAILED`)
- **Saved Audit Artifacts:**
  - `docs/audit/s9-m7-inv05-v8-run1-result-20261215/result-verification.json`
  - `docs/audit/s9-m7-inv05-v8-run1-result-20261215/artifact-inventory.json` (`a400f9a7753ff68b9bd77e7b7fd9393fc0e1f59a245bdeca63d27ab75d6c3291`, `103` preserved files)

## 2. What Passed Live & Clean Teardown (Not Memory-Related)

1. **Memory & Host Safety (`inv05-host-result.json`):** `12` samples (`2,129 MiB` preflight -> `1,169 MiB` min, well above the `512 MiB` mid-run floor, `12` CPUs, AC `Online` throughout); `2/2` native Job trees clean (`hostDescendantsVerifiedEmpty: true`, `cleanupErrors: []`).
2. **Owned Docker & Port Teardown (`external-cleanup.json` & `owned-cleanup.json`):** `ownedContainers: 0`, `ownedVolumes: 0`, `ownedNetworks: 0`, `portsFree: true`, `errors: []`.
3. **All 6 `start-and-tls` Checks Passed Live (`tls-and-proxy.json` saved):**
   - `https-trusted-ca` (`PASS`)
   - `https-untrusted-ca-rejected` (`PASS`)
   - `pg-tls-trusted` (`PASS` — `docker-0016.log`: `{"trusted":true,"wrongCaRejected":true,"wrongHostnameRejected":true}`)
   - `pg-tls-untrusted-rejected` (`PASS`)
   - `pg-tls-hostname-rejected` (`PASS`)
   - `proxy-csrf-and-forwarding` (`PASS`)
4. **First Half of `migrate-populated` Passed Live:**
   - Pre-migration user live HTTPS login (`POST /v1/auth/login`), `GET /v1/auth/me`, and `GET /v1/designs/:priorDesignId` (`200`) survived `migrate-all` intact.
   - `probe('app-role')` (`docker-0019.log`): `{"leastPrivilege":true}` (`PASS`).

## 3. Exact 1-Line Root Cause (Zero Image Rebuild Required)

- In `deploy/compose.yml:80` (`region-worker`):
  ```yaml
  tmpfs: [/tmp:size=16m,noexec,nosuid,nodev]
  ```
- Because the string inside the YAML flow sequence `[...]` was **unquoted**, `js-yaml` split on the commas into four array elements: `['/tmp:size=16m', 'noexec', 'nosuid', 'nodev']`.
- Docker rejected `region-worker` creation (`docker-0020.log:3`):
  `Error response from daemon: invalid mount path: 'nosuid' mount path must be absolute`.
- Verified via `js-yaml` inspection of all 8 services in `deploy/compose.yml` and `deploy/stage9/operations.override.yml`: `region-worker.tmpfs` is the **only** malformed array entry (lines 115 and 150 already quote their option strings).

## 4. Zero-Image-Rebuild Source-Only Fix Plan (`INV-05 V9`)

`deploy/compose.yml` is outside `imageSourcePins` (`nest-boilerplate/nest-boilerplate/`, `web/`, `deploy/caddy/`), so `imageSourceHash` (`e42a2485...`) stays **byte-identical** and all three accepted `INV-04 V6` images are reused with **zero image rebuilds**:

1. Quote the `tmpfs` mount string in `deploy/compose.yml:80`: `tmpfs: ['/tmp:size=16m,noexec,nosuid,nodev']`.
2. Add a regression assertion in `deploy/stage9/live-adapters.test.cjs` confirming every `service.tmpfs` element in the parsed Compose config starts with `'/'` and that `region-worker.tmpfs` equals `['/tmp:size=16m,noexec,nosuid,nodev']`.
3. Run all offline `deploy/stage9/` unit, fault, and syntax checks, and bind a fresh **inactive** `INV-05 V9` packet reusing the accepted `INV-04 V6` images for separate owner execution authorization.
