# Stage 9 M7 — INV-05 V9 Zero-Rebuild `compose.yml` `tmpfs` Quote Fix & Inactive Packet Review

**Date:** 2026-12-15  
**Scope:** Owner-approved 1-line `deploy/compose.yml:80` `tmpfs` quote fix + regression + offline verification + fresh INACTIVE `INV-05 V9` packet bound to accepted `INV-04 V6` images (zero image/native rebuilds, zero activation/Docker/rehearsal/commit/push)  
**Verdict:** `ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION` (packet remains `INACTIVE_REVIEW_ONLY`)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Source-Only Fix & Regression

- **`deploy/compose.yml:80`:** Quoted `region-worker` `tmpfs` mount option string: `tmpfs: ['/tmp:size=16m,noexec,nosuid,nodev']`.
- **`deploy/stage9/live-adapters.test.cjs`:** Asserted every parsed `service.tmpfs` element starts with `'/'` and `region-worker.tmpfs` deep-equals `['/tmp:size=16m,noexec,nosuid,nodev']`.
- **Zero Image Rebuild:** `imageSourceHash` = `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` (`unchangedFromInv04V6: true`).

## 2. Offline Verification & Exact Inactive `INV-05 V9` Packet Identity

- **Offline Checks:** `102/102` tests PASS, `9/9` adapter faults detected, `6/6` readiness faults detected, `--verify` PASS (`verified: true`, `physicalExecution: false`), review-only `Run-Release.ps1` from `C:\WINDOWS\system32` PASS, absent `--check-approval` fails closed (`exit 1`).
- **Packet File:** `docs/audit/s9-m7-inv05-v9-20261215/release-packet.proposed.json`
- **Packet SHA-256:** `25d619b35d78c6608da0a422c9107243ea72b2910469c4ad9591d76cace7e973`
- **Inactive Receipt:** `docs/audit/s9-m7-inv05-v9-20261215/approval.inactive.json` (`969c1805f7bfea475c3b1e42a34b514b27f68d165118a2a3106ff7f66c1472aa`, `attemptsAuthorized: 0`)
- **Host Docker Pin:** `4726a71db9216b18ca4b7608dfcd49b9ef403c2f1c15e6f576d4c4a2db2bac1e`
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v9-20261215/`)
- **Status:** `INACTIVE_REVIEW_ONLY` (`approval.active.json` / `invocation-consumed.json` / run dir all **ABSENT**; `INV-04 V4–V6` and `INV-05 V4–V8` preserved untouched).

## 3. Next Action

Await explicit separate owner execution authorization for `INV-05 V9` (`25d619b35d78c6608da0a422c9107243ea72b2910469c4ad9591d76cace7e973`).
