# Stage 9 M7 — INV-05 V5 Image-Bound Rehearsal Packet Review (INACTIVE)

**Date:** 2026-12-15  
**Scope:** Offline binding and review of fresh image-bound `INV-05 V5` packet against accepted `INV-04 V6` build evidence  
**Verdict:** `ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION` (packet remains `INACTIVE_REVIEW_ONLY`)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Exact Bound Packet Identity

- **Packet File:** `docs/audit/s9-m7-inv05-v5-20261215/release-packet.proposed.json`
- **Packet SHA-256:** `6fbe8350535e22059f80a1fc2f0809b437ff55f918ee003752f3f0b46b02a460`
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v5-20261215/`)
- **Status:** `INACTIVE_REVIEW_ONLY` (`executionAuthorized: false`, `readyForExecution: true`, `releaseScope: ISOLATED_VERIFICATION_ONLY`, `noNativeRebuild: true`)
- **Inactive Receipt:** `docs/audit/s9-m7-inv05-v5-20261215/approval.inactive.json` (`status: INACTIVE`, `attemptsAuthorized: 0`, `ownerAuthorization: null`)
- **Active Authority / Consumption / Run Directory:** `approval.active.json` **ABSENT**, `invocation-consumed.json` **ABSENT**, `s9-m7-rehearsal-20261215-run1/` **ABSENT**
- **Preserved Unbound Draft:** `docs/audit/s9-m7-inv05-v4-20261215/release-packet.proposed.json` (`08642be81e662316ce91a0ff58d86aa09057357c9a8208d7f0603ff6bd813379`) remains untouched and inactive; never activate `INV-05 V4`.

## 2. Bound `INV-04 V6` Image & Pin Summary

Generated via `deploy/stage9/registry.cjs:bindRehearsal` from accepted `INV-04 V6` packet `f82010c97261e6e11c2c4388ab3859ace5cf3e31631f8e45141fd1812cb56037`:

- **Bound `image-manifest.json` SHA-256:** `592b5db9134ff9dad3dc9b906af1555b6a685d8f951ddf16312066a22d170d30`
- **Bound `inv04-host-result.json` SHA-256:** `acdffd1528e654daac5f3387036bd3a0d00959b4cf8334d923cddc7ad175585e`
- **Bound Source Manifest SHA-256:** `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` (`1,231` source pins)
- **Control Pins:** `14` | **Host Tool Pins:** `489` (`docker.exe`, `chrome.exe`, frozen native DLL `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20` inherited from `INV-03 V9` `aef94b4c...`)
- **Bound Immutable Images (`--no-build`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8` (`user: node`)
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d` (`user: node`)
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5` (`user: 1000:1000`)

## 3. Execution Bounds & 19 Rehearsal Checks

- **Public Origin:** `https://localhost:15443`
- **Isolated Ports:** `[5552, 6392, 5014, 15443, 15080, 5553]` (forbidden owner ports `[3000, 5001]` untouched; `stressforge-dev-*` and `sf-qa-p1-*` untouched)
- **Budgets & Host Safety:** `wallMs: 840000` (14 min, strictly `<= 900,000 ms` frozen DLL cap), `cleanupMs: 120000` (2 min), preflight `availableMiB: 2048`, mid-run OOM-safety floor `midRunMinAvailableMiB: 512`, `cpus: 4`, `ac: Online`, `automaticRetry: false`.
- **19 Registered Checks:**
  1. `start-and-tls` (`6`): `https-trusted-ca`, `https-untrusted-ca-rejected`, `pg-tls-trusted`, `pg-tls-untrusted-rejected`, `pg-tls-hostname-rejected`, `proxy-csrf-and-forwarding`
  2. `migrate-populated` (`3`): `least-privilege`, `populated-prior-schema-migration`, `populated-rollback-refused`
  3. `browser` (`3`): `real-auth-region-v2-browser`, `designs-browser-smoke`, `zero-page-errors`
  4. `restart` (`2`): `redis-revocation-survives-restart`, `api-worker-restart-recovery`
  5. `backup-restore` (`2`): `backup-restored-and-compared`, `safe-clone-rollback-reapply`
  6. `operations` (`2`): `operations-ready`, `operations-faults-rejected`
  7. External & host teardown (`1`): `owned-teardown`

## 4. Offline Verification Evidence (No Host Preflight, Native Load, or Docker)

1. `node deploy/stage9/registry.cjs --verify docs/audit/s9-m7-inv05-v5-20261215/release-packet.proposed.json` -> `PASS` (`verified: true`, `physicalExecution: false`, `packetSha256: 6fbe8350...`).
2. Review-only `Run-Release.ps1 -Packet 'docs\audit\s9-m7-inv05-v5-20261215\release-packet.proposed.json'` executed from `C:\WINDOWS\system32` -> `PASS` (`Review only; no host check, native loading, Docker or attempt consumption`), confirming relative `-Packet` resolution.
3. `node deploy/stage9/registry.cjs --check-approval` against absent `approval.active.json` -> `EXIT 1` (fail-closed).
4. Static launch inspection (`Run-Release.ps1`, `rehearse-release.cjs`, `live-adapters.cjs`, `rehearsal-context.cjs`, `rehearsal-browser.cjs`, `rehearsal-plan.cjs`): confirmed `wallMs = 840000 <= 900000`, `cleanupMs = 120000 <= 900000`, `--no-build` with exact bound image IDs, `midRunMinAvailableMiB = 512`, and external cleanup + host-tree proof write in `finally`.

## 5. Pre-Consumption vs Consumed-Attempt Rules

- **Attempt Unused (Eligibility Failure):** Any failure before `node registry.cjs --consume` writes `invocation-consumed.json` — including packet/pin mismatch, missing receipt, any isolated port (`5552, 6392, 5014, 15443, 15080, 5553`) already listening, RAM `< 2,048 MiB`, `< 4` logical CPUs, AC not `Online`, or Docker Desktop Linux engine pipe absent — stops before consumption and leaves the single attempt unused.
- **Attempt Consumed:** Once `invocation-consumed.json` is written, the single attempt is permanently consumed. Any phase failure, resource-floor trip (`< 512 MiB` or AC loss), timeout, or cleanup error triggers bounded external/host cleanup, writes `inv05-host-result.json`, preserves all evidence, and does **not** retry.

## 6. Next Action

Await explicit separate owner execution authorization for `INV-05 V5` (`6fbe8350535e22059f80a1fc2f0809b437ff55f918ee003752f3f0b46b02a460`). Do not activate `approval.active.json` until explicitly authorized.
