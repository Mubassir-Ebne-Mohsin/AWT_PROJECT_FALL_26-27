# W13 static-worker heap re-injection inactive packet review — 2026-12-20

Verdict: **ACCEPTED_SOURCE_ONLY** for the declared isolated harness and inactive packet. Preserves every W12 gate (`WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024`, `css-bridge-v2.cjs`, bounded parent-initiated `SIGINT` teardown reconciliation, Prep & Rehearsal `2048 MiB`) and handles Next.js 16.4.6 `createStaticWorker`'s `isolatedMemory: true` heap-flag stripping cleanly.

## Identity
- Packet SHA-256: `bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74`
- Run: `investigation-workspace-w13-20261220-screen1` · Profile: `WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024`
- `64,705` pins · `72,819`-byte metadata packet · `52` explicit compiler binding sources.
- Supersedes consumed W12 packet `7dd9caa4a4bd22d3f838629e184f61a7cbc0b21038ae7d68079de3c64aed2b09` (`51` sealed hashes verified, `attemptConsumed: true`, unchanged).
- Both receipts (`approval.build.json`, `approval.rehearsal.json`) are **INACTIVE** (`authorized: false`, `liveModelCallsAuthorized: false`); `attempt.build.json`, `attempt.rehearsal.json`, and `runs/` do not exist.

## What changed from W12 (strictly additive `test/investigation-workspace-w13/`)
- **`workers-w13.cjs`:**
  - `assertNodeFlags(tokens, preloadPath, { allowMissingHeap = false })` keeps all hook/flag/preload guards unchanged, requires `heaps.every(n => n === 768)` always, requires `heaps.length > 0` unless `allowMissingHeap === true`, and returns `{ hasHeap }`.
  - In `guardFork(...)`, when (and **only** when) `options.env?.IS_NEXT_WORKER === 'true'`, our exact `--require <preloadPath>` is present, `0` heap flags exist, and no wrong heap/unreviewed flags exist (exact `next/dist/build/index.js:410` -> `lib/worker.js:73-76` `isolatedMemory: true` shape), `guardFork` clones `options = { ...options, execArgv: ['--max-old-space-size=768', ...execArgv] }` and **re-validates** with `allowMissingHeap: false` before launching the static worker.
  - Wrong heap (`1024`), missing preload (`NODE_OPTIONS: ''`), unreviewed flags/hooks, and non-`IS_NEXT_WORKER` forks omitting heap STILL reject with `WORKER_ARGUMENT_BINDING`.
- Verified `createStaticWorker` (`web/node_modules/next/dist/build/index.js:410`) is the only `isolatedMemory: true` worker in Next.js 16.4.6 (`collect-build-traces` at line `970` sets `isolatedMemory: false`).
- All W12 gates unchanged. All frozen W1–W12, R5, `bridge-v1`, `bridge-v2`, `inventory-memory-v2`, and `memory-r3.cjs` files untouched.

## Verification
- **Offline tests (`final/offline-tests.tap`):** `174/174` PASS on first run (including `3` new W13 `createStaticWorker` tests: re-injects `--max-old-space-size=768` for `IS_NEXT_WORKER: 'true'` with stripped heap, rejects missing preload / wrong heap `1024`, rejects non-`IS_NEXT_WORKER` fork omitting heap).
- **Syntax-valid deliberate faults (`final/fault-results-final.json`):** `45/45` detected on first run (`status: 1`, `FAULT_APPLIED:<name>`, `AssertionError`), including `staticWorkerNoHeapReinject` and `staticWorkerAnyForkMissingHeap`.
- **JS syntax checks (`syntax-verification.json`):** `34/34` PASS (`investigation-workspace-w13` + `investigation-webpack-bridge-v2`).
- **PowerShell launcher offline tests (`powershell-tests.json`):** `8/8` PASS (`nativeLoaded: false`, `servicesStarted: false`, `fakeOnly: true`).
- **Actual review-only launcher (`Run-NextBuild.ps1` without `-Execute`):** verified all `64,705` pins in `20 s`.
- **Fail-closed receipts:** `check.cjs --approval build` and `--approval rehearsal` both exited `2` (`OWNER_AUTHORIZATION_REQUIRED`); `attempt.*.json` and `runs/` absent.
- **Preserved evidence reverified:** W12 `51/51` sealed hashes verified; R5 `12/12` saved checks verified; zero live model calls.

## Next step requires separate exact owner authorization
> I authorize activating only the W13 Build receipt for packet bfe23fcb3e257dee55d4c2e004d4f7ae56f66fa232164efbd544c36ebc1d7f74, run investigation-workspace-w13-20261220-screen1, and exactly one Docker-free isolated full Next.js Webpack build using profile WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024 (Build-phase compiler/parent RAM floor 1024 MiB; Preparation and Rehearsal remain 2048 MiB), bounded static-worker isolatedMemory --max-old-space-size=768 re-injection (workers-w13.cjs), bounded parent-initiated SIGINT worker.end() teardown reconciliation, css-bridge-v2.cjs, the reviewed early worker recorder, pooled-hash verifier/preparation path, streamed integrity inventory and exact source/deadline bindings. Mandatory type checking and all other safety gates remain enabled. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not rerun consumed W5/W7/W8/W9/W10/W11/W12. Do not execute the inactive W13 launcher. Uncommitted: additive W13 tooling/tests/audit, this report, and shared docs; no commit/push. Claim released.
