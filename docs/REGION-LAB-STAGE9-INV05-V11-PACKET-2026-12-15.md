# Stage 9 M7 — INV-05 V11 Zero-Rebuild Browser Selector Fix & Inactive Packet Review

**Date:** 2026-12-15  
**Scope:** Owner-approved 1-line `deploy/stage9/rehearsal-browser.cjs:32` selector fix + regression + offline verification + fresh INACTIVE `INV-05 V11` packet bound to accepted `INV-04 V6` images (zero image/native rebuilds, zero activation/Docker/rehearsal/commit/push)  
**Verdict:** `ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION` (packet remains `INACTIVE_REVIEW_ONLY`)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Source-Only Fix & Regression

- **`deploy/stage9/rehearsal-browser.cjs:32`:** Changed `page.getByLabel('Right scenario',{exact:true}).selectOption('baseline')` to `page.getByLabel('Right scenario').selectOption('baseline')`, matching `web/tests/browser/region-lab.spec.ts:29,34`.
- **`deploy/stage9/live-adapters.test.cjs`:** Added assertion confirming `rehearsal-browser.cjs` uses `getByLabel('Right scenario').selectOption('baseline')` without `{exact:true}`.
- **Zero Image Rebuild:** `imageSourceHash` = `e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81` (`unchangedFromInv04V6: true`).

## 2. Offline Verification & Exact Inactive `INV-05 V11` Packet Identity

- **Offline Checks:** `102/102` tests PASS, `9/9` adapter faults detected, `6/6` readiness faults detected, `--verify` PASS (`verified: true`, `physicalExecution: false`), review-only `Run-Release.ps1` from `C:\WINDOWS\system32` PASS, absent `--check-approval` fails closed (`exit 1`).
- **Packet File:** `docs/audit/s9-m7-inv05-v11-20261215/release-packet.proposed.json`
- **Packet SHA-256:** `083eeeef86602da4c30adde3a2061e9a0fca53dd21d3b94f3bd1cf076dc05c84`
- **Inactive Receipt:** `docs/audit/s9-m7-inv05-v11-20261215/approval.inactive.json` (`0dff8a5cf3e8180894f0c3bea6cfa82247d7aa881ac6c3a3bb5ccf9fa5e3c223`, `attemptsAuthorized: 0`)
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v11-20261215/`)
- **Status:** `INACTIVE_REVIEW_ONLY` (`approval.active.json` / `invocation-consumed.json` / run dir all **ABSENT**; `INV-04 V4–V6` and `INV-05 V4–V10` preserved untouched).

## 3. Next Action

Await explicit separate owner execution authorization for `INV-05 V11` (`083eeeef86602da4c30adde3a2061e9a0fca53dd21d3b94f3bd1cf076dc05c84`).
