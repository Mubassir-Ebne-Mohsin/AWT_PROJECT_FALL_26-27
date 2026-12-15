# Stage 9 `INV-05 V12` Zero-Rebuild Harness Fixes & Fresh Inactive Packet (2026-12-15)

- **Scope:** Owner-approved source-only harness fixes strictly inside `deploy/stage9/{live-adapters.cjs,adapter-fixture.cjs,live-adapters.test.cjs}` + offline verification + binding a fresh **INACTIVE** `INV-05 V12` packet to the 3 accepted `INV-04 V6` immutable images. Zero app/image-context edits, zero native/image rebuilds, zero `INV-04 V4–V6` or `INV-05 V4–V11` modifications, zero activation/Docker/rehearsal/commit/push.
- **Stage 8:** `COMPLETE` (`1baef714...`, unchanged). **Stage 9:** `INCOMPLETE`. **`productionCalibrated: false`**.

## 1. Exact Harness Edits (Zero Image/Native Rebuild)

| File | SHA-256 | Change |
| --- | --- | --- |
| `deploy/stage9/live-adapters.cjs` | `91ce9357f5316a2b5cce56e804dc4d23b00176bcc38844cf109338f35f0f0e97` | (1) Phase 4 `restart`: expect HTTP `200` on idempotent `requestId` replay (matching `region.controller.ts:219`); (2) Phase 5 `backup-restore`: read `/tmp/s9-m7.dump` via `docker exec pg base64` (avoiding `docker cp` on `/tmp` `tmpfs`), assert `PGDMP` header & size `1..64 MiB`, stamp `verifiedAt` from container `clock_timestamp()`; (3) Phase 6 `operations`: read `/tmp/region-lab-worker-health.json` via `docker exec worker cat` (`allowedCodes: [0, 1]`, `<= 4,096 B` JSON), bump `operations` `compose run` timeout to `30 s`. |
| `deploy/stage9/adapter-fixture.cjs` | `a4f4f5c5931f850b6293ad883b13cbaf7082017484eabbb44d531de0d5389a13` | Return HTTP `200` on duplicate `requestId` replay (`202` on first submit), reject `ctx.copy` on `/tmp/*`, mock `exec base64 /tmp/s9-m7.dump`, `exec cat /tmp/region-lab-worker-health.json` (preserving `heartbeatTransient`), and container `clock_timestamp()`. |
| `deploy/stage9/live-adapters.test.cjs` | `dbdfa70c25ef88d44cfbee70dbe0342b176382468c000fbd681f86acffeaafbc` | Added regressions verifying HTTP `200` replay (rejecting `202`), `docker exec base64`/`cat` reads with zero `/tmp` `ctx.copy`, and container-clock `verifiedAt` tolerance when container clock trails host by `60 s`. |

## 2. Offline Verification Evidence

- **CommonJS syntax:** `24/24` PASS.
- **Unit/contract/adapter/PS5 lifecycle suite (`node --test deploy/stage9/*.test.cjs`):** `103/103` PASS (`0` failed, `0` skipped).
- **Adapter source faults (`node deploy/stage9/fault-live-adapters.cjs`):** `9/9` detected, `sourceMutated: false`.
- **Readiness source faults (`node deploy/stage9/fault-readiness.cjs`):** `6/6` detected, `sourceMutated: false`.
- **Bound `INV-05 V12` packet:** `docs/audit/s9-m7-inv05-v12-20261215/release-packet.proposed.json`
  - **SHA-256:** `177035871e781d8f5dfae7faa7894e71206e4c087e67a3eb1254b8d694c8b6f5`
  - **Inactive receipt:** `docs/audit/s9-m7-inv05-v12-20261215/approval.inactive.json` (`6d40afd9cf36ec11809f9a7bcbb4095cc1e16240e836a48c478c71e9f97ebb49`, `attemptsAuthorized: 0`)
  - **`approval.active.json` / `invocation-consumed.json` / run dir:** all **absent**
  - **Pins:** `1,231` source pins, `14` control pins, `489` host-tool pins, `docker.exe` `4726a71db9216b18ca4b7608dfcd49b9ef403c2f1c15e6f576d4c4a2db2bac1e`, frozen native DLL `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20`
  - **Bound `INV-04 V6` immutable images (`imageSourceHash` `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81`, unchanged):**
    - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8`
    - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d`
    - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5`
  - **Checks / limits:** `19` checks, `--no-build`, isolated ports `[5552, 6392, 5014, 15443, 15080, 5553]`, `wallMs: 840000` (`14 min`), `cleanupMs: 120000` (`120 s`), preflight `>= 2,048 MiB`, mid-run OOM floor `>= 512 MiB`, `>= 4` CPUs, AC `Online`, `automaticRetry: false`
  - **`registry.cjs --verify`:** PASS (`verified: true, physicalExecution: false`)
  - **`registry.cjs --check-approval`:** FAILS CLOSED (`exit 1`)
  - **`Run-Release.ps1` review-only from `C:\WINDOWS\system32` (relative `-Packet`):** PASS (`verified: true, physicalExecution: false`)
  - **Preservation:** `INV-04 V6` (`f82010c9...`), `INV-05 V11` (`083eeeef...`), and `INV-05 V4` (`approval.active.json` absent) untouched.

## 3. Next Step

Await explicit separate owner execution authorization to activate ONLY `docs/audit/s9-m7-inv05-v12-20261215/approval.active.json` for one standalone `INV-05 V12` rehearsal (`s9-m7-rehearsal-20261215-run1`).
