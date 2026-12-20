# W10 inactive packet review — 2026-12-20

Verdict: **ACCEPTED_SOURCE_ONLY** for the declared isolated harness and inactive packet. Identical code/profile/gates to W9 (`WEBPACK_SERIAL_TAILWIND_V2` / `css-bridge-v2.cjs`), superseding consumed W9 packet `9a9d99a4...` which cleared CSS/spawn guards and stopped on the unchanged `2048 MiB` available RAM floor after starting with thin headroom (`2099.95 MiB` preflight).

## Identity
- Packet SHA-256: `4d6ac1842f2e5e9a1eba8baf46fa89b0f96b36d347bf7c80c45488837117a0a6`
- Run: `investigation-workspace-w10-20261220-screen1` · Profile: `WEBPACK_SERIAL_TAILWIND_V2`
- `64,478` pins · `72,763`-byte metadata packet · `52` explicit compiler binding sources.
- Supersedes consumed W9 packet `9a9d99a4130b77803fc8bad81ee67f93f864af9dd4876f3ef8264a96881b37f4` (`28` sealed hashes verified, `attemptConsumed: true`, unchanged).
- Both receipts (`approval.build.json`, `approval.rehearsal.json`) are **INACTIVE** (`authorized: false`, `liveModelCallsAuthorized: false`); `attempt.build.json`, `attempt.rehearsal.json`, and `runs/` do not exist.

## What changed from W9 (new `test/investigation-workspace-w10/`, copy of W9 with identifiers renamed)
- Identifier renaming only (`W9` -> `W10`, `w9` -> `w10`, `iw9` -> `iw10`) and `freeze()` supersession target updated to consumed W9 packet `9a9d99a4...`.
- `WEBPACK_SERIAL_TAILWIND_V2` (`profile-v2.cjs` / `css-bridge-v2.cjs`), pooled-hash `inventory-memory-v2`, `52` binding sources, and all gates (`2048 MiB` available RAM floor, `>= 4` CPUs, AC power, `500 ms` observer, `768 MiB` heap, `--webpack`, mandatory typechecking, deadlines, cleanup, no-retry, live-off) are unchanged.

## Verification
- **Offline tests (`final/offline-tests.tap`):** `164/164` PASS (10 suites including W10 integration, `bridge-v2` installed-rule regressions/integration, and `bridge-v1` policy/runtime worker tests).
- **Syntax-valid deliberate faults (`final/fault-results-final.json`):** `39/39` detected (`status: 1`, `FAULT_APPLIED:<name>`, `AssertionError`).
- **JS syntax checks (`syntax-verification.json`):** `31/31` PASS (`investigation-workspace-w10` + `investigation-webpack-bridge-v2`).
- **PowerShell launcher offline tests (`powershell-tests.json`):** `8/8` PASS (`nativeLoaded: false`, `servicesStarted: false`, `fakeOnly: true`).
- **Actual review-only launcher (`Run-NextBuild.ps1` without `-Execute`):** verified all `64,478` pins in `21 s` and exited cleanly with `"Review only. No resource preflight, native loading, Docker, build, browser or attempt consumption."`
- **Fail-closed receipts:** `check.cjs --approval build` and `--approval rehearsal` both exited `2` (`OWNER_AUTHORIZATION_REQUIRED`); `attempt.*.json` and `runs/` absent.
- **Preserved evidence reverified:** W9 `28/28` sealed hashes verified; R5 `12/12` saved checks verified; zero live model calls.

## Operational guidance before activating/running W10
- W9 dipped `~28 MiB` below `2048 MiB` while Webpack worker `18792` was at `448 MiB` RSS (starting from `2099.95–2274 MiB` available). Free background RAM to reach **`~2800–3000+ MiB` available** before running W10 (or use a higher-RAM host) so the unchanged `2048 MiB` floor has comfortable headroom.
- Full-build completion, CSS output parity, TypeScript completion marker, peak memory, and 8 GiB fit remain unverified until a physical build completes cleanly.

## Next step requires separate exact owner authorization
> I authorize activating only the W10 Build receipt for packet 4d6ac1842f2e5e9a1eba8baf46fa89b0f96b36d347bf7c80c45488837117a0a6, run investigation-workspace-w10-20261220-screen1, and exactly one Docker-free isolated full Next.js Webpack build using profile WEBPACK_SERIAL_TAILWIND_V2, the corrected CSS rule classifier/adapter (css-bridge-v2.cjs), the reviewed early worker recorder, the versioned pooled-hash verifier/preparation path, streamed integrity inventory and exact source/deadline bindings. Mandatory type checking and all existing safety gates remain enabled. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not rerun consumed W5/W7/W8/W9. Do not execute the inactive W10 launcher. Uncommitted: additive W10 tooling/tests/audit, this report, and shared docs; no commit/push. Claim released.
