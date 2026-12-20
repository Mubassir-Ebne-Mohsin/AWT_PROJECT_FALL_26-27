# AI Investigation CSS-Adapter v2 Correction (Source-Only) — 2026-12-20

**Status:** COMPLETE SOURCE-ONLY. AI Investigation remains **INCOMPLETE** with live model calls disabled. Do not rerun the consumed W8 Build attempt.

## Root Cause and Limits of Attribution

- In the consumed W8 Build run (`investigation-workspace-w8-20261218-screen1`, packet `795e64614dd57b6d4d2d3111d58e83e978c80f3878c1028ac8b0ccbc2e82e33f`), preparation passed (`64344` inventory targets verified, `65152` opens = closes, `0` close failures, `8x64KiB` scratch pool). Compilation then stopped with `DYNAMIC_CSS_CHAIN_UNSUPPORTED` in frozen `nest-boilerplate/nest-boilerplate/test/investigation-webpack-bridge-v1/css-bridge.cjs:5`.
- Frozen `css-bridge.cjs` asserted `Array.isArray(rule.use)` on every matching nested CSS rule **before** classifying whether the rule is an actual CSS processing chain.
- Installed Next.js 16.4.6 (`web/node_modules/next/dist/build/webpack/config/blocks/css/index.js`) legitimately emits:
  - Object-shaped `error-loader` rules (`_document`, out-of-scope CSS modules, `node_modules` global CSS, non-layout global CSS).
  - String-shaped `ignore-loader` rules (server global CSS).
  - Object-shaped `next-flight-css-loader` rules (server dev app-dir global CSS).
  - Array-shaped CSS processing chains (`css-loader` or `lightningcss-loader` + `postcss-loader` where applicable).
- **Attribution limit:** W8's saved compiler failure did not serialize the specific offending runtime rule object. Its exact runtime identity therefore remains unverified; calling frozen `css-bridge.cjs` on the actual installed Client+App+Prod rule set reproduces `DYNAMIC_CSS_CHAIN_UNSUPPORTED` offline.
- This was **not** a sampled RAM-floor failure; all saved W8 roles remained above `2048 MiB`.

## Additive Versioned Implementation

Frozen `investigation-webpack-bridge-v1/`, `investigation-workspace-w8/`, `docs/audit/ai-investigation-workspace-w8-20261218/`, `docs/audit/ai-investigation-browser-r5-20261217/`, and `web/next.config.ts` were left untouched.

New additive directory: `nest-boilerplate/nest-boilerplate/test/investigation-webpack-bridge-v2/`

| File | Bytes | SHA-256 | Role |
|---|---:|---|---|
| `config-derive-v2.cjs` | 2625 | `c8a128b23ec0e71f146c501c55a0e4421acce1be6bc1a993f5cc21dbaab29904` | Versioned isolated config derivation targeting `profile-v2.cjs` and mandatory build-log typecheck validation |
| `css-bridge-v2.cjs` | 7801 | `bf912fd1075a6ee58fca0481c52cd945b8b62a123a2e0efb6065348dea5218de` | Classifies `rule.use` before augmentation; preserves known `error-loader`, `ignore-loader`, and `next-flight-css-loader` rules; atomically augments only supported CSS chains after full graph validation |
| `css-bridge-v2.test.cjs` | 19650 | `33dec0d2326edc74e45e45c22ec83a1e37c08d4e1da168db372ac4c1585fb9fe` | W8 reproduction, installed-source matrix regressions, loader order/metadata/importLoaders checks, fail-closed rejection and zero-partial-mutation checks |
| `fault-check-v2.cjs` | 3003 | `03175585b9269635b00d06c7fc9cd9c137c80401d8a8f59d664183e89d1dc356` | Runs syntax checks, passing baseline, and 15 isolated syntax-valid mutation checks |
| `fault-preload-v2.cjs` | 4279 | `d8508d5981f229b4821fa36acf64bd0da336401edddfa060a3ed65729a41153d` | In-memory `fs.readFileSync` mutator gated by `vm.Script` syntax validation and `FAULT_APPLIED:<name>` |
| `installed-css-fixture.cjs` | 1865 | `cc22f464b90374a4ecdc7afe285e67f3160d17b1d3cb0a8cd1a1ee24f9fbd93f` | Loads actual installed `next/dist/build/webpack/config/blocks/css` (`ACTUAL_INSTALLED_NEXT_CSS_BLOCK`) purely in JS |
| `integration-v2.test.cjs` | 8987 | `4c275cd6c3299071ed7fc39858ea5e9083e467365c09120e6ddb0a082d400585` | Schema validation, `profile-v2` safety guards, and `config-derive-v2` derivation from real `web/next.config.ts` proving `css-bridge-v2` (not v1) runs |
| `profile-v2.cjs` | 2264 | `8c5bb229285d99a60edff8d9d31b5d4a83fcfe03859f4dc80095ea1498d183fa` | `WEBPACK_SERIAL_TAILWIND_V2` profile binding `css-bridge-v2.cjs` with unchanged `2048 MiB`, `768 MiB`, `500 ms`, `cpus: 1`, `ignoreBuildErrors: false`, `--webpack` flags |

Inventory JSON: `docs/audit/ai-investigation-webpack-bridge-v2-20261220/source-inventory.json`.

### Key Design Properties

- **Classification before augmentation:** `classifyRule(rule, { loaderPath, snapshotRoot })` explicitly separates `preserve-error` (`error-loader` with non-empty string `options.reason`), `preserve-ignore` (Next compiled `ignore-loader`), `preserve-flight-only` (`next-flight-css-loader` with boolean `options.cssModules`), and `augment` (array chain containing exactly one `css-loader` or `lightningcss-loader` entry, integer `importLoaders` in `[0, 31]`, non-font, non-Sass, non-duplicate Tailwind).
- **No silent skips:** Unknown strings, unknown objects, legacy `rule.loader` shorthand, arrays without `css-loader`/`lightningcss-loader`, functions, missing `Symbol.for('__next_css_remove')`, ambiguous chains, Sass chains, duplicate Tailwind entries (exact path or `@tailwindcss/turbopack`), top-level CSS overrides, cycles, graph limit (`> 512`), and chain count limits (`0` or `> 64`) all throw.
- **Atomic commit:** All rules and bounds are validated in pass 1 before any `rule.use` reference is replaced in pass 2, preventing partial graph mutation on error.
- **No top-level override:** Preserves Next's built-in CSS rule graph and extraction semantics.

## Fixture Classification

- **Actual installed-source fixtures (`ACTUAL_INSTALLED_NEXT_CSS_BLOCK`):** Invoked `web/node_modules/next/dist/build/webpack/config/blocks/css` with `process.dlopen`, `child_process.spawn`, `spawnSync`, and `fork` all overridden to throw. All 5 variants executed purely in JS with zero native loading or process spawning:
  - Client + App + Prod: `chains: 4`, `preserved: { error: 4, ignore: 0, flightOnly: 0 }`
  - Server + App + Prod: `chains: 2`, `preserved: { error: 4, ignore: 1, flightOnly: 0 }`
  - Server + App + Dev: `chains: 2`, `preserved: { error: 4, ignore: 1, flightOnly: 1 }`
  - Client + Pages + custom `_app` + Prod: `chains: 3`, `preserved: { error: 4, ignore: 0, flightOnly: 0 }`
  - Client + App + Prod + `useLightningcss: true`: `chains: 4`, `preserved: { error: 4, ignore: 0, flightOnly: 0 }`
- **Synthetic fixtures:** Used for fail-closed negative cases (duplicate Tailwind, unknown string/object/array/legacy shorthand, function forms, missing removable metadata, ambiguous chains, Sass, fontLoader, invalid `importLoaders`, top-level overrides, cycles, `> 512` nodes, `> 64` chains, zero chains, unsupported versions).
- **Unverified runtime assumptions:** Actual Next.js Webpack compilation, PostCSS/Tailwind oxide execution, CSS extraction/bundling parity, full TypeScript typechecking, and physical memory consumption under `2048 MiB` available RAM / `768 MiB` compiler heap remain unverified until a separately approved physical build.

## Verification Results

- **Syntax checks (`node --check`):** `8/8` passed (`docs/audit/ai-investigation-webpack-bridge-v2-20261220/syntax-verification.json`).
- **Baseline offline tests (`--max-old-space-size=192 --test`):** `13/13` passed (`docs/audit/ai-investigation-webpack-bridge-v2-20261220/offline-tests.tap`).
  - **Initial failure recorded:** First baseline run passed `12/13`; `config-derive-v2` test failed `assert.deepEqual` on `nextConfig.turbopack` due to `vm.runInNewContext` realm prototype mismatch. Fixed in `integration-v2.test.cjs` via `JSON.parse(JSON.stringify(nextConfig.turbopack))`; re-run passed `13/13`.
- **Syntax-valid deliberate faults (`fault-check-v2.cjs`):** `15/15` detected (`status: 1`, `FAULT_APPLIED:<name>`, `AssertionError`) in `docs/audit/ai-investigation-webpack-bridge-v2-20261220/fault-results.json`:
  - `brokenErrorClassify`, `brokenIgnoreClassify`, `brokenFlightClassify`
  - `blanketSkipUnknownObject`, `blanketSkipUnknownString`, `blanketSkipUnknownArray`
  - `wrongLoaderOrder`, `wrongImportLoaders`, `lostMetadataGuard`
  - `allowDuplicateTailwind`, `allowTopLevelOverride`, `partialMutationOnError`
  - `weakenedGraphLimit`, `profileWrongBridge`, `profileSkipTypecheck`
- **Preserved evidence reverified:**
  - W8 sealed hashes: `29/29` verified via `investigation-workspace-w8/common.cjs` `verify()`.
  - R5 saved checks: `12/12` verified via `investigation-qualification-i2-r5/check.cjs --verify-run`.
  - Frozen `investigation-webpack-bridge-v1` offline tests: `31/31` passed.

## Safety Gates Preserved

No gate, budget, deadline, cleanup rule, ownership check, or live-model setting was changed:
- Available RAM minimum `2048 MiB`, logical CPUs `>= 4`, AC power required.
- `768 MiB` compiler heap, `500 ms` observation interval, existing graph/evidence bounds.
- Original preparation/compiler/phase deadlines, cleanup budgets, integrity verification, mandatory typechecking, and no-retry rules.
- Live model access remains disabled (`liveModelCallsAuthorized: false`).
- No production build, native loading, real workers, PostgreSQL, Redis, Docker, browser rehearsal, host preflight, packet creation, receipt activation, commit, or push occurred.

## Remaining Risks and Exact Next Step

- **Remaining risks:**
  - Offline verification covers rule construction/classification/augmentation only; actual Webpack loader execution (including `@tailwindcss/turbopack` + `postcss-loader` + `css-loader` interaction), Next.js CSS extraction, full TypeScript checking, and runtime RAM headroom remain unverified.
  - Later Webpack config plugins/hooks or runtime-only rule mutations outside `blocks/css/index.js` could introduce shapes not yet observed offline.
  - No CSS parity, compilation success, memory savings, or guaranteed 8 GiB laptop fit is claimed.
- **One exact next task:** Prepare and review a **fresh inactive execution packet** wiring `investigation-webpack-bridge-v2/` (and its `profile-v2.cjs` / `css-bridge-v2.cjs` binding closure) without activating receipts or executing a build. Await owner **"Proceed"** before starting packet preparation.
