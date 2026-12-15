# Stage 9 M7 — INV-05 V8 Re-Pinned Inactive Packet Review (Docker Desktop Binary Update)

**Date:** 2026-12-15  
**Scope:** Re-binding a fresh **INACTIVE** `INV-05 V8` packet against the updated host `docker.exe` binary (`4726a71db9216b18ca4b7608dfcd49b9ef403c2f1c15e6f576d4c4a2db2bac1e`) and accepted `INV-04 V6` immutable images (zero source/test/image/native edits, zero activation/Docker/rehearsal/commit/push)  
**Verdict:** `ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION` (packet remains `INACTIVE_REVIEW_ONLY`)  
**Stage 8:** `COMPLETE` (`1baef714...`, unchanged)  
**Stage 9:** `INCOMPLETE` (`productionCalibrated: false`, `stage9Complete: false`)

## 1. Why `INV-05 V7` Stopped Pre-Consumption (Attempt Unused)

- Between `INV-05 V7` creation (`4ee65a51...`) and owner execution, Docker Desktop updated `C:\Program Files\Docker\Docker\resources\bin\docker.exe` from SHA-256 `17cbf2f5f5f7693bbeda46e35dc930050b40aff06f41f9f5a69e4e2dd7fc12aa` to `4726a71db9216b18ca4b7608dfcd49b9ef403c2f1c15e6f576d4c4a2db2bac1e`.
- `registry.cjs --verify` rejected the mismatch before `--consume`, leaving `INV-05 V7`'s attempt **unused** (`invocation-consumed.json` and run dir absent). `INV-05 V7` is preserved untouched as superseded-unused.
- `nodeSha256`, `browser.sha256`, all `489` `hostToolPins`, all `1,231` `sourcePins`, all `14` `controlPins`, and `imageSourceHash` (`e42a2485...`) are unchanged; zero source edits or image rebuilds are required.

## 2. Exact Inactive `INV-05 V8` Packet Identity

- **Packet File:** `docs/audit/s9-m7-inv05-v8-20261215/release-packet.proposed.json`
- **Packet SHA-256:** `dca5746d91e489d34a387c4f1701d2f82a84874a5f50e4c4ae27b8354993a68b`
- **Inactive Receipt:** `docs/audit/s9-m7-inv05-v8-20261215/approval.inactive.json` (`830d6b029772aecd1dd5fd272a34d15d82fb0ab78049c7c7f55ae47ea8273356`, `attemptsAuthorized: 0`)
- **Run ID:** `s9-m7-rehearsal-20261215-run1` (under `docs/audit/s9-m7-inv05-v8-20261215/`)
- **Updated Host Docker Pin:** `C:\Program Files\Docker\Docker\resources\bin\docker.exe` (`4726a71db9216b18ca4b7608dfcd49b9ef403c2f1c15e6f576d4c4a2db2bac1e`)
- **Status:** `INACTIVE_REVIEW_ONLY` (`readyForExecution: true`, `executionAuthorized: false`, `approval.active.json` / `invocation-consumed.json` / run dir all **ABSENT**)
- **Offline Verification:** `--verify` PASS (`exit 0`, `physicalExecution: false`), review-only `Run-Release.ps1` from `C:\WINDOWS\system32` PASS (`exit 0`), `--check-approval` without active receipt FAILS CLOSED (`exit 1`).
- **Bound Accepted `INV-04 V6` Immutable Images (`--no-build`):**
  - `api`: `sha256:f9f27a341adb108ae8f55e61659eb06981f8a4a9f6f7b1bddca2a82b9d217ea8`
  - `web`: `sha256:7250a91f6624f142bde69fd72061fccd30d70e77d02b73a3cd802b20f776971d`
  - `proxy`: `sha256:cd5fe614a58493d97d94a9968c650781ca4b250b560c21bdafa7381038e570f5`

## 3. Next Action

Await explicit separate owner execution authorization for `INV-05 V8` (`dca5746d91e489d34a387c4f1701d2f82a84874a5f50e4c4ae27b8354993a68b`). Do not activate `approval.active.json` until explicitly authorized.
