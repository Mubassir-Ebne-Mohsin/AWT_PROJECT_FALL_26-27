# W11 Build-floor-1024 inactive packet review — 2026-12-20

Verdict: **ACCEPTED_SOURCE_ONLY** for the declared isolated harness and inactive packet. Explicitly documents the **owner-requested `1024 MiB` Build-phase compiler/parent RAM floor** (Rehearsal and Preparation floors remain **`2048 MiB`**).

## Identity
- Packet SHA-256: `50affa0fd63117a52453a3bbcd80f6080bb8c4f0c06c94ab0eb3aad1371b074d`
- Run: `investigation-workspace-w11-20261220-screen1` · Profile: `WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024`
- `64,545` pins · `72,819`-byte metadata packet · `52` explicit compiler binding sources.
- Supersedes consumed W10 packet `4d6ac1842f2e5e9a1eba8baf46fa89b0f96b36d347bf7c80c45488837117a0a6` (`27` sealed hashes verified, `attemptConsumed: true`, unchanged).
- Both receipts (`approval.build.json`, `approval.rehearsal.json`) are **INACTIVE** (`authorized: false`, `liveModelCallsAuthorized: false`); `attempt.build.json`, `attempt.rehearsal.json`, and `runs/` do not exist.

## What changed from W10 (strictly additive `test/investigation-workspace-w11/`)
- **Single gate change (explicitly scoped):** Build-phase compiler + parent available RAM floor lowered from `2048 MiB` to **`1024 MiB`** (`buildMinimumAvailableMiB: 1024`, profile `WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024`) to give Webpack + TypeScript `~1.8 GiB` headroom on an 8 GiB laptop with `~2.8 GiB` free while retaining a full `1 GiB` OS safety cushion.
- **Additive local modules** (frozen `memory-r3.cjs`, `bridge-v1/`, `bridge-v2/`, `inventory-memory-v2/`, and W1–W10 untouched):
  - `memory-parent.cjs`: parameterized copy of `memory-r3.cjs` allowing only `1024` (Build) or `2048` (Rehearsal).
  - `workers-w11.cjs`: copy of `bridge-v1/workers.cjs` enforcing `availableMiB >= 1024` and `requiredAvailableMiB === 1024` (all handshake, heap `768 MiB`, parent PID, exit/close, fork/spawn guards identical).
  - `verify-w11.cjs`: copy of `bridge-v1/verify.cjs` wired to `./workers-w11.cjs`.
- **Unchanged gates:** Preparation floor **`2048 MiB`**, Rehearsal floor **`2048 MiB`**, `>= 4` logical CPUs, AC power checks, `768 MiB` compiler V8 heap, `500 ms` observer interval, `cpus: 1`, `webpackBuildWorker`, `webpackMemoryOptimizations`, `css-bridge-v2.cjs`, mandatory `tsc --noEmit` (`ignoreBuildErrors: false`), `HostTrees.ps1` cleanup, original deadlines, no-retry, live model calls disabled.

## Verification
- **Offline tests (`final/offline-tests.tap`):** `164/164` PASS (10 suites including W11 phase-aware floor tests, `workers-w11` boundary tests, `bridge-v2` installed-rule regressions/integration, and frozen `bridge-v1` policy/runtime tests).
- **Syntax-valid deliberate faults (`final/fault-results-final.json`):** `40/40` detected (`status: 1`, `FAULT_APPLIED:<name>`, `AssertionError`), including `buildFloorWeakened` and `workerMemoryFloor` targeting `./workers-w11.cjs`.
- **JS syntax checks (`syntax-verification.json`):** `34/34` PASS (`investigation-workspace-w11` + `investigation-webpack-bridge-v2`). Note: `runtime-integration.test.cjs` and `w11-integration.test.cjs` were subsequently patched for the initial failures below and executed cleanly inside `final/offline-tests.tap` (`164/164` PASS).
- **PowerShell launcher offline tests (`powershell-tests.json`):** `8/8` PASS (`nativeLoaded: false`, `servicesStarted: false`, `fakeOnly: true`).
- **Actual review-only launcher (`Run-NextBuild.ps1` without `-Execute`):** verified all `64,545` pins in `21 s` and exited cleanly with `"Review only. No resource preflight, native loading, Docker, build, browser or attempt consumption."`
- **Fail-closed receipts:** `check.cjs --approval build` and `--approval rehearsal` both exited `2` (`OWNER_AUTHORIZATION_REQUIRED`); `attempt.*.json` and `runs/` absent.
- **Preserved evidence reverified:** W10 `27/27` sealed hashes verified; R5 `12/12` saved checks verified; zero live model calls.

## Initial adaptation failures (recorded)
1. First `fault-check.cjs` run failed baseline because `runtime-integration.test.cjs` still required `../investigation-webpack-bridge-v1/verify.cjs` and tested `2047 MiB` instead of `1023 MiB`. Updated both lines in W11's copy.
2. Second `fault-check.cjs` run passed baseline and detected `39/40` faults; `workerMemoryFloor` survived because no test called `workers-w11.cjs` `memoryRows` directly with a value between `512` and `1023 MiB`. Added direct boundary assertions (`1024` pass, `1023.99` and `768` reject) to `w11-integration.test.cjs`; re-run passed `164/164` baseline and detected `40/40` faults.

## Risks / honesty
- Lowering the Build-phase floor from `2048 MiB` to `1024 MiB` reduces OS headroom during compilation on an 8 GiB laptop; Windows paging may occur if free RAM drops near `1024 MiB`, though the `1024 MiB` watchdog and native Job Object teardown remain active.
- Build success, `tsc --noEmit` completion, CSS output parity, and Rehearsal fit remain unverified until a physical build completes. Rehearsal remains inactive with the unchanged **`2048 MiB`** floor.

## Next step requires separate exact owner authorization
> I authorize activating only the W11 Build receipt for packet 50affa0fd63117a52453a3bbcd80f6080bb8c4f0c06c94ab0eb3aad1371b074d, run investigation-workspace-w11-20261220-screen1, and exactly one Docker-free isolated full Next.js Webpack build using profile WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024 (Build-phase compiler/parent RAM floor explicitly lowered to 1024 MiB; Preparation and Rehearsal remain 2048 MiB), css-bridge-v2.cjs, the reviewed early worker recorder, pooled-hash verifier/preparation path, streamed integrity inventory and exact source/deadline bindings. Mandatory type checking and all other safety gates remain enabled. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not rerun consumed W5/W7/W8/W9/W10. Do not execute the inactive W11 launcher. Uncommitted: additive W11 tooling/tests/audit, this report, and shared docs; no commit/push. Claim released.
