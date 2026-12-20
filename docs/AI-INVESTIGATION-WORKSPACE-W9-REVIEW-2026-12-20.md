# W9 CSS-adapter-v2 inactive packet review — 2026-12-20

Verdict: **ACCEPTED_SOURCE_ONLY** for the declared isolated harness and inactive packet. Not a physical build, not a memory measurement, not proof of CSS parity, and not proof of fit on the 8 GiB laptop.

## Identity
- Packet SHA-256: `9a9d99a4130b77803fc8bad81ee67f93f864af9dd4876f3ef8264a96881b37f4`
- Run: `investigation-workspace-w9-20261220-screen1` · Profile: `WEBPACK_SERIAL_TAILWIND_V2`
- `64,413` pins · `72,735`-byte metadata packet · `52` explicit compiler binding sources (within `[8, 64]` and `<= 30,000` bytes).
- Supersedes consumed W8 packet `795e64614dd57b6d4d2d3111d58e83e978c80f3878c1028ac8b0ccbc2e82e33f` (`attemptConsumed: true`, unchanged).
- Both receipts (`approval.build.json`, `approval.rehearsal.json`) are **INACTIVE** (`authorized: false`, `liveModelCallsAuthorized: false`); `attempt.build.json`, `attempt.rehearsal.json`, and `runs/` do not exist.

## What changed from W8 (new `test/investigation-workspace-w9/`, copy of W8 with identifiers renamed)
- `profile.cjs` and `binding.cjs`: wired to `../investigation-webpack-bridge-v2/profile-v2.cjs` (`WEBPACK_SERIAL_TAILWIND_V2`), replacing `../investigation-webpack-bridge-v1/profile.cjs`. Derived snapshot `next.config.ts` now invokes `css-bridge-v2.cjs`, which classifies `rule.use` before augmentation (preserving installed Next.js 16.4.6 object `error-loader`, string `ignore-loader`, and object `next-flight-css-loader` rules) and atomically augments only supported CSS chains after full graph validation.
- `check.cjs`: `bindingSourceFiles()` pins all `23` W9 files, all `4` `investigation-inventory-memory-v2` files, all `3` `investigation-webpack-bridge-v2` runtime files (`css-bridge-v2.cjs`, `profile-v2.cjs`, `config-derive-v2.cjs`), the `3` `investigation-webpack-bridge-v1` worker/verify files (`workers.cjs`, `runtime.cjs`, `verify.cjs`), `13` Next.js files (adding `blocks/css/index.js` and `blocks/css/loaders/modules.js`), and `6` TypeScript/Next/Tailwind package files (`52` total). `freeze()` verifies and supersedes consumed W8 packet `795e6461...` (`29` sealed hashes, `64,344` inventory pins, `attemptConsumed: true`).
- `common.cjs`: updated snapshot `configChange` description to reflect `WEBPACK_SERIAL_TAILWIND_V2`.
- `compiler-memory.cjs`: updated `SF_W8_COMPILER_MEMORY_DIR` -> `SF_W9_COMPILER_MEMORY_DIR` and `20261218` -> `20261220` date stamps.
- All limits unchanged: `2048 MiB` available RAM floor, `>= 4` logical CPUs, AC power checks, `500 ms` observer interval, `768 MiB` compiler V8 heap, `--webpack`, mandatory typechecking (`ignoreBuildErrors: false`), preparation `120000 ms`, compiler `510000 ms`, native Build `540000 ms`, Rehearsal `360000 ms`, cleanup `120000 ms`, evidence bounds, no retry, live model calls disabled.

## Verification
- **Offline test suite (`final/offline-tests.tap`):** `164/164` PASS (10 suites including W9 integration, `bridge-v2` installed-rule regressions/integration, and `bridge-v1` policy/runtime worker tests; `bridge-v2` standalone also saved in `bridge-v2-tests.tap`).
- **Syntax-valid deliberate faults (`final/fault-results-final.json`):** `39/39` detected (`status: 1`, `FAULT_APPLIED:<name>`, `AssertionError`), including 3 new W9 CSS-bridge-v2 integration faults (`profileLegacyV1`, `bindingNoCssV2`, `cssV2ErrorBreak`) and updated `bundlerMode` targeting `profile-v2.cjs`.
- **JavaScript syntax checks (`syntax-verification.json`):** `31/31` PASS (`investigation-workspace-w9` + `investigation-webpack-bridge-v2`).
- **PowerShell launcher offline tests (`powershell-tests.json`):** `8/8` PASS (AST parse, quoting, cleanup deadline, expired phase stop, non-temp guard, phase dispatch isolation; `nativeLoaded: false`, `servicesStarted: false`, `fakeOnly: true`).
- **Actual review-only launcher (`Run-NextBuild.ps1` without `-Execute`):** verified all `64,413` pins in `36 s` and exited cleanly with `"Review only. No resource preflight, native loading, Docker, build, browser or attempt consumption."`
- **Fail-closed receipts:** `check.cjs --approval build` exit `2` (`OWNER_AUTHORIZATION_REQUIRED`); `check.cjs --approval rehearsal` exit `2` (`OWNER_AUTHORIZATION_REQUIRED`); `attempt.build.json`, `attempt.rehearsal.json`, and `runs/` absent.
- **Preserved evidence reverified:** W8 `29/29` sealed hashes verified; R5 `12/12` saved checks verified; zero live model calls.

## Initial adaptation failure (recorded)
- First `fault-check.cjs` run passed the baseline and detected `38/39` faults; `bundlerMode` failed with `FAULT_NOT_APPLIED` because `profile-v2.cjs` formats `'build', '--webpack', snapshotRoot` with spaces after commas rather than `'build','--webpack',snapshotRoot`. Updated `fault-preload.cjs` target string; re-run passed baseline (`164/164`) and detected `39/39` faults.

## Limits / remaining
- Real fork/preload/Job/Webpack execution, `@tailwindcss/turbopack` + `postcss-loader` + `css-loader` runtime interaction, CSS extraction parity, full TypeScript checking, actual RSS, peak memory, and 8 GiB laptop fit remain unmeasured offline.
- A later Webpack hook or runtime-only rule mutation outside `blocks/css/index.js` could still encounter an unverified shape.
- Free RAM on the owner's laptop remains a physical constraint; the `2048 MiB` floor is unchanged.
- A successful Build would not complete AI Investigation or authorize Rehearsal. Live model calls stay disabled.

## Next step requires separate exact owner authorization
> I authorize activating only the W9 Build receipt for packet 9a9d99a4130b77803fc8bad81ee67f93f864af9dd4876f3ef8264a96881b37f4, run investigation-workspace-w9-20261220-screen1, and exactly one Docker-free isolated full Next.js Webpack build using profile WEBPACK_SERIAL_TAILWIND_V2, the corrected CSS rule classifier/adapter (css-bridge-v2.cjs), the reviewed early worker recorder, the versioned pooled-hash verifier/preparation path, streamed integrity inventory and exact source/deadline bindings. Mandatory type checking and all existing safety gates remain enabled. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry, gate changes or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not rerun consumed W5/W7/W8. Do not execute the inactive W9 launcher. Uncommitted: additive W9 tooling/tests/audit, this report, and shared docs; no commit/push. Claim released.
