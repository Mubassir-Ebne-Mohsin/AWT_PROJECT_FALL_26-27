# AI Investigation | Gemini V5 launcher R7 offline review | 2027-01-01

**Status: offline checks passed. HOLD for independent R7 review and owner sign-off (`r7ReviewApproved: false`).** Zero live Gemini calls were made. Preserved byte-for-byte: V1–V4 evidence, V5 packet (`408eb420...`), V5 Launcher R1 (`74fba75d...`), V5 Launcher R2 (`1c7d29df...`), V5 Launcher R3 (`9a0f3e36...`), V5 Launcher R4 (`1e037fb2...`), V5 Launcher R5 (`f597ffe8...`), and V5 Launcher R6 (`fb5a5cd2...`). AI Investigation remains disabled in the application (`qualityQualified: false`).

## Frozen review identities

- **V5 packet** ([packet.json](audit/ai-investigation-gemini-eval-20270101-v5/packet.json)): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (unchanged)
- **V5 Launcher R1 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json)): `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5` (unchanged)
- **Preserved V5 Launcher R2 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/manifest.json)): `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1` (preserved byte-for-byte)
- **Preserved V5 Launcher R3 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/manifest.json)): `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8` (preserved byte-for-byte)
- **Preserved V5 Launcher R4 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/manifest.json)): `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b` (preserved byte-for-byte)
- **Preserved V5 Launcher R5 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/manifest.json)): `f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb` (preserved byte-for-byte)
- **Preserved V5 Launcher R6 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r6/manifest.json)): `fb5a5cd236a347a31d0d269a557d42e3f0306a00676102c5866dd352aa791d3f` (preserved byte-for-byte)
- **V5 Launcher R7 code manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r7/manifest.json)): `0dbb71e3af9d5986271683a5d653c5bf4c54b35afdb5ba27b2c34ea656c3d5fb` (7 pinned R7 code/test files; decoupled from `authorization.v5-r7.json`; verifies V5 packet and R1–R6 on every invocation)
- **Inactive R7 owner authorization record** ([authorization.v5-r7.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r7/authorization.v5-r7.json)): `82ff5ef1db8ebfadd6b12822ed2d61082ec6c341c1cbcdda9d48dc728f11add8` (`r7ReviewApproved: false`, `r7ManifestSha256Approved: null`, `boundRunId: null`, `boundInitHead: null`)

## Five R6 independent-review findings + ordering note closed in R7

| Finding from R6 review | Fix implemented in R7 | Offline test & mutation coverage |
|---|---|---|
| **1. Cleanup can still fail without halting** (`live-adapter.cjs:113,214`: unawaited `onModuleDestroy`/`onExitCleanup`, falsy `throw null` treated as no error, unguarded post-acquire setup) | Enters `try/finally` immediately after `quotaProvider.acquire(...)` so any post-acquire setup exception releases the Redis lock and halts the reserved attempt. Awaits `Promise.resolve(service.onModuleDestroy())`, `quotaProvider.release(lease)`, and `Promise.resolve(onExitCleanup())`, tracking failure via a dedicated boolean `cleanupFailed` (immune to falsy throws and rejected promises). | `r7.test.cjs` tests Redis release outage, `DEL === 0`, rejected `onModuleDestroy()`, rejected `onExitCleanup()`, synchronous `throw null`, and post-acquire setup exceptions. Caught by `M1`–`M5`. |
| **2. Interrupted attempt can be repeated after rollback** (`external-checkpoint.cjs:74`, `live-adapter.cjs:150,275`: deterministic initial hash, unpinned run, no independent reservation confirmation) | `initRunState()` generates a unique cryptographic `runId` (`v5-r7-<32 hex>`) embedded with `initTimeMs` into SQLite row `0` and checkpoint `INIT`. `authorization.v5-r7.json` binds `boundRunId` and `boundInitHead` to one unique run. Splits `--reserve-case` (`READY -> RESERVED`) from `--dispatch-case` (which rejects `READY` and requires the confirmed `RESERVED` head). `RESERVE_SHARED_LUA` atomically sets durable `stressforge:{ai-chat}:v5-r7:consumed:<runId>:<caseId>` (`NX`, 7-day TTL, never deleted by `release()`). | `r7.test.cjs` verifies distinct initial hashes, run-binding mismatch rejection, `READY`-dispatch refusal, unresolved `RESERVED` blocking, and replay refusal after full dual-file rollback. Caught by `M6`–`M8`. |
| **3. Case can dispatch on the wrong UTC day** (`live-adapter.cjs:111,168`: no remaining-window admission guard, no pre-transport UTC day/window recheck) | Enforces `remainingUtcDayMs(nowStart) > q.requestLifecycleDeadlineMs` at admission (`INSUFFICIENT_UTC_DAY_WINDOW`) and rechecks both `day(sent) === scheduledDate` (`WRONG_UTC_DAY_AT_TRANSPORT`) and `remainingUtcDayMs(sent) > q.transportDeadlineMs` (`INSUFFICIENT_UTC_DAY_WINDOW_AT_TRANSPORT`) immediately before transport (`genCalls === 0`). | `r7.test.cjs` reproduces `2027-01-03T23:59:59.950Z` (refused at admission), midnight jump during `verifyActive`, and window-shrinking advance (`23:59:49Z` → `23:59:53Z`) refused before transport. Caught by `M9`–`M10`. |
| **4. Mutation checker false positives** (`mutation-check.cjs:172,207`: accepted 0 passed + 10 skipped baseline, passing target + teardown failure, and `MODULE_NOT_FOUND`) | Rewrote `mutation-check.cjs` around programmatic `node:test` `run({ isolation: 'none' })` emitting structured JSON events. `scoreBaseline()` requires exact `13/13` passes with `0` failed, `0` skipped, `0` todo, `0` cancelled, `exitCode === 0`, zero `R7_MANIFEST_DRIFT`, and zero infra errors. `scoreMutation()` requires `exitCode !== 0`, target test failed with `testCodeFailure` + `AssertionError`/`ERR_ASSERTION`, target not passed, all failures are code assertions, `0` skips, and zero infra/drift/hook failures. | `r7.test.cjs` unit-tests `scoreBaseline` and `scoreMutation` directly against skipped baselines, teardown failures, `MODULE_NOT_FOUND`, and `R7_MANIFEST_DRIFT`. |
| **5. Effective quota depends on unverified operator settings** (`shared-capacity-redis.cjs:62`, `run-live-eval-r6.cjs:159`: silent default to 24, unverified `--redis-url` target/DB) | Removed silent default to 24 (`APP_PROJECT_DAILY_LIMIT_UNVERIFIED` when omitted). Requires exact agreement on `appProjectDailyLimit` (`1..24`) and Redis `(host, port, tls, db === 0)` across `env` (`AI_CHAT_PROJECT_DAILY_LIMIT`, `REDIS_HOST`, `REDIS_PORT`, `REDIS_TLS`), `attestation.sharedQuotaTarget`, and any `--redis-url` / `env.REDIS_URL` (`REDIS_TARGET_MISMATCH`, `REDIS_DB_MISMATCH`). Also checks optional `stressforge:{ai-chat}:config` in Lua. | `r7.test.cjs` verifies omitted cap fails closed, mismatched cap or Redis host/port/TLS/DB fails closed, and agreeing config enforces limits cleanly. Caught by `M11`–`M14`. |
| **Model-availability probe ordering** (`live-adapter.cjs:101`) | Moved `verifyModelAvailability()` after `inspectRunState()` and local admission checks so halted, unreserved, or out-of-window states trigger zero network probes. | `r7.test.cjs` verifies `modelChecks === 0` and `genCalls === 0` on a halted run. |

## Offline verification results

- **Preserved R6** `run-live-eval-r6.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r6ManifestSha256: fb5a5cd2...`, `r6ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`).
- **New R7** `run-live-eval-r7.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r7ManifestSha256: 0dbb71e3...`, `authorizationSha256: 82ff5ef1...`, `r7ReviewApproved: false`, `boundRunId: null`, `filesPinned: 7`, `dispatches: 0`).
- **`r7.test.cjs`** (global `fetch`, `net.connect`, and `tls.connect` blocked): **13/13 PASS** (`0` failed, `0` skipped).
- **`mutation-check.cjs`**: **unchanged scratch baseline `13/13 PASS` (`0` failed, `0` skipped, `exitCode: 0`, `manifestDriftFree: true`, `infraErrorFree: true`)**, **`18/18` behavioral mutations caught** (`matchedExpectedTest: true`, `assertionFailureVerified: true`, `manifestDriftFree: true`, `infraErrorFree: true`, `exitCode: 1` for all `M1`–`M18`).
- **Backend Jest** (`chat.http.spec.ts` + `chat.settings.spec.ts`, unchanged from R5): **2/2 suites, 54/54 tests PASS**.

## Read-only verification commands

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r7/run-live-eval-r7.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6
node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r7/r7.test.cjs
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r7/mutation-check.cjs
```

## Independent review & owner sign-off required before any live dispatch

Live dispatch stays blocked (`r7ReviewApproved: false`) until independent review clears R7 and the owner binds `boundRunId` + `boundInitHead` (after `--init-run`) and signs off on R7 code manifest SHA-256 `0dbb71e3af9d5986271683a5d653c5bf4c54b35afdb5ba27b2c34ea656c3d5fb` for the scheduled `2027-01-03`–`2027-01-05` UTC window.
