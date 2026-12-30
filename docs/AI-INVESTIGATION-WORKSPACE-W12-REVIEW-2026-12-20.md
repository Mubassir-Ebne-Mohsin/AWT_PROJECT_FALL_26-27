# W12 parent-initiated `SIGINT` teardown inactive packet review — 2026-12-20

Verdict: **ACCEPTED_SOURCE_ONLY** for the declared isolated harness and inactive packet. Preserves W11's `1024 MiB` Build-phase floor (Preparation & Rehearsal stay **`2048 MiB`**) and adds bounded parent-initiated `SIGINT` teardown reconciliation matching Next.js 16.4.6 `worker.end()`.

## Identity
- Packet SHA-256: `7dd9caa4a4bd22d3f838629e184f61a7cbc0b21038ae7d68079de3c64aed2b09`
- Run: `investigation-workspace-w12-20261220-screen1` · Profile: `WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024`
- `64,614` pins · `72,819`-byte metadata packet · `52` explicit compiler binding sources.
- Supersedes consumed W11 packet `50affa0fd63117a52453a3bbcd80f6080bb8c4f0c06c94ab0eb3aad1371b074d` (`29` sealed hashes verified, `attemptConsumed: true`, unchanged).
- Both receipts (`approval.build.json`, `approval.rehearsal.json`) are **INACTIVE** (`authorized: false`, `liveModelCallsAuthorized: false`); `attempt.build.json`, `attempt.rehearsal.json`, and `runs/` do not exist.

## What changed from W11 (strictly additive `test/investigation-workspace-w12/`)
- **`workers-w12.cjs`:** Wraps `child.kill` on owned forked children. When Next.js calls `child.kill('SIGINT')` (inside `worker.end()`), `beforeShutdown(child.pid)` loads `worker-hello-<child.pid>.json` (handling fast passes that complete before the `500 ms` poll!) and records `shutdown_signal: 'SIGINT'` in the parent journal. `exit()` accepts `(null, 'SIGINT')` **only** when `c.hello` is present AND `c.shutdownSignal === 'SIGINT'`. Unrequested `SIGINT`, `SIGTERM`, `SIGKILL`, nonzero exit codes, and missing `hello`/`close` still reject with `WORKER_ABNORMAL_OR_UNOBSERVED_EXIT`.
- **`compiler-runtime.cjs`:** Adds `reconcileSigintChild(...)`. If a child terminated by parent-initiated `SIGINT` did not get to write `worker-complete-<child.pid>.json` (Windows `TerminateProcess`), the parent validates `memory-compiler-<child.pid>.jsonl`, parses and strictly verifies `workers-<child.pid>.jsonl` (every grandchild must have valid `hello`, `exit`, `close`, and no trailing `complete` event on the killed child), and writes `worker-complete-<child.pid>.json` with `terminationMode: 'PARENT_INITIATED_SIGINT'` and `reconciledByParentPid`. Normal exits are unchanged.
- **`verify-w12.cjs`:** Allows optional `shutdown_signal` (`'SIGINT'`) strictly between `hello` and `exit` (event cap raised `130 -> 162` for `32 * 5 + 1 = 161` max events), verifies `(null, 'SIGINT')` ONLY when `shutdown_signal: 'SIGINT'` exists in the parent journal, requires `reconciledByParentPid` and `terminationMode: 'PARENT_INITIATED_SIGINT'` for `SIGINT`-terminated children, and keeps normal-exit checks (including root compiler) strictly unchanged.
- All W11 gates preserved: Build floor `1024 MiB`, Prep/Rehearsal `2048 MiB`, `>= 4` CPUs, AC power, `768 MiB` V8 heap, `500 ms` observer, `css-bridge-v2.cjs`, mandatory `tsc --noEmit`, `HostTrees.ps1` cleanup, original deadlines, no-retry, live-off. All frozen W1–W11, R5, `bridge-v1`, `bridge-v2`, `inventory-memory-v2`, and `memory-r3.cjs` files untouched.

## Verification
- **Offline tests (`final/offline-tests.tap`):** `171/171` PASS (including `7` new W12 `SIGINT` tests: 0-grandchild fast-pass before `poll()`, exact W11 `6824 -> 17228 -> 16228` topology, unrequested `SIGINT` reject, `SIGTERM`/`SIGKILL`/`code: 1` reject with direct `shutdownSignal === null` check, `SIGINT` before `hello` reject, unclosed grandchild reject, and forged `PARENT_INITIATED_SIGINT` without parent journal event reject).
- **Syntax-valid deliberate faults (`final/fault-results-final.json`):** `43/43` detected (`status: 1`, `FAULT_APPLIED:<name>`, `AssertionError`), including `unrequestedSigintAllowed`, `sigtermAllowedAsSigint`, and `verifyForgetsShutdownEvent`.
- **JS syntax checks (`syntax-verification.json`):** `34/34` PASS on final frozen bytes (`investigation-workspace-w12` + `investigation-webpack-bridge-v2`).
- **PowerShell launcher offline tests (`powershell-tests.json`):** `8/8` PASS (`nativeLoaded: false`, `servicesStarted: false`, `fakeOnly: true`).
- **Actual review-only launcher (`Run-NextBuild.ps1` without `-Execute`):** verified all `64,614` pins in `20 s`.
- **Fail-closed receipts:** `check.cjs --approval build` and `--approval rehearsal` both exited `2` (`OWNER_AUTHORIZATION_REQUIRED`); `attempt.*.json` and `runs/` absent.
- **Preserved evidence reverified:** W11 `29/29` sealed hashes verified; R5 `12/12` saved checks verified; zero live model calls.

## Initial adaptation failures (recorded)
- First `fault-check.cjs` run passed baseline (`171/171`) and detected `41/43` faults: `spawnHook` had `FAULT_NOT_APPLIED` due to spaces around `=` in `compiler-runtime.cjs`; `sigtermAllowedAsSigint` survived because `exit(null, 'SIGTERM')` still rejected even after `wrappedKill` treated `SIGTERM` as `SIGINT`. Fixed `spawnHook` whitespace and added direct `assert.equal(ledger.snapshot().workers[0].shutdownSignal, null)` inside the `SIGTERM`/`SIGKILL` test; refreshed `syntax-verification.json` (`34/34` PASS) and re-ran `fault-check.cjs` (`171/171` PASS, `43/43` detected).

## Next step requires separate exact owner authorization
> I authorize activating only the W12 Build receipt for packet 7dd9caa4a4bd22d3f838629e184f61a7cbc0b21038ae7d68079de3c64aed2b09, run investigation-workspace-w12-20261220-screen1, and exactly one Docker-free isolated full Next.js Webpack build using profile WEBPACK_SERIAL_TAILWIND_V2_BUILD_FLOOR_1024 (Build-phase compiler/parent RAM floor 1024 MiB; Preparation and Rehearsal remain 2048 MiB), bounded parent-initiated SIGINT worker.end() teardown reconciliation (workers-w12.cjs / verify-w12.cjs), css-bridge-v2.cjs, the reviewed early worker recorder, pooled-hash verifier/preparation path, streamed integrity inventory and exact source/deadline bindings. Mandatory type checking and all other safety gates remain enabled. Existing frozen containment and power tools may be loaded. No Docker, PostgreSQL, backend/browser rehearsal, native rebuild, dependency/image pull, automatic retry or live model calls. I understand that failures after the Build ledger is created consume that attempt. The rehearsal receipt stays inactive pending exact successful-build review.

Do not rerun consumed W5/W7/W8/W9/W10/W11. Do not execute the inactive W12 launcher. Uncommitted: additive W12 tooling/tests/audit, this report, and shared docs; no commit/push. Claim released.
