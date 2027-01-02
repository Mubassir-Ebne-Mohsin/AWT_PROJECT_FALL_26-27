# StressForge AI Investigation — V5 Launcher R8 Offline Review (2027-01-01)

**Status:** **HOLD — offline review candidate only (`r8ReviewApproved: false`, `boundRunId: null`, `boundInitHead: null`, `r8ManifestSha256Approved: null`).** Zero live Gemini calls, zero `.env` reads, zero Redis resets, and AI Investigation remains disabled (`qualityQualified: false`).

## 1. Frozen Identities (All Preserved Byte-for-Byte)
- **V5 Packet (`eval-gemini-35-flash-lite-20270101-v5`):** `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6`
- **V5 Corpus (`corpusSha256`):** `5b970ad43fd06309f95622c4f4465632c703ced96a269097d75ca99646e7a140`
- **Preserved R1–R7 Manifests:**
  - R1: `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5`
  - R2: `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1`
  - R3: `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8`
  - R4: `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b`
  - R5: `f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb`
  - R6: `fb5a5cd236a347a31d0d269a557d42e3f0306a00676102c5866dd352aa791d3f` (`r6ReviewApproved: false`)
  - R7: `0dbb71e3af9d5986271683a5d653c5bf4c54b35afdb5ba27b2c34ea656c3d5fb` (`r7ReviewApproved: false`)
- **Current Candidate R8 (`docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r8/`):**
  - `manifest.json` SHA-256: `9c2afbcb5485dfc284b23a7485af1949d73a3a98ef9de0765cb5f662ab2c29ff` (7 pinned code/test files)
  - `authorization.v5-r8.json` SHA-256: `3b5b8ebc4f2aeee85696a263a90fe9298221377d20f2352d956b7b634178cac6` (`r8ReviewApproved: false`)

## 2. R7 Independent-Review Blocking Findings Closed in R8
1. **High · Final fetch-boundary UTC & deadline rechecks (`live-adapter.cjs`):** `createScopedFetch` rechecks abort signal (`ABORTED_BEFORE_FETCH`), scheduled UTC day (`WRONG_UTC_DAY_AT_FETCH_BOUNDARY`), remaining UTC-day window against `transportDeadlineMs` (`INSUFFICIENT_UTC_DAY_WINDOW_AT_FETCH_BOUNDARY`), and lifecycle deadline (`LIFECYCLE_DEADLINE_AT_FETCH_BOUNDARY`) immediately before invoking `fetchImpl`. Advancing the clock to `00:00:00.025Z` or `7,999 ms` remaining produces **0 generations** and halts the run.
2. **High · Non-throwing independent cleanup + awaited setup hook (`live-adapter.cjs`):** Replaced `formatThrown()` in cleanup paths with fixed ASCII codes (`DESTROY_HOOK_FAILED`, `REDIS_RELEASE_FAILED`, `EXIT_HOOK_FAILED`) so null-prototype rejections (`Object.create(null)`) or hostile getters never abort subsequent cleanup steps. Each cleanup step runs independently, `HALTED` is persisted before throwing `CLEANUP_FAILED`, and `_onPostAcquireSetup()` is awaited via `await Promise.resolve(...)`.
3. **High · Durable `DISPATCHING` phase & no resume on interruption (`external-checkpoint.cjs`, `live-adapter.cjs`, `run-live-eval-r8.cjs`):** Durably records `RESERVED -> DISPATCHING` (`DISPATCH_ENTER`) in SQLite and checkpoint **before** `verifyModelAvailability()` and `quotaProvider.acquire()`. Probe failures (e.g. HTTP 503) and acquisition errors run inside the failure handler and persist `HALTED`. Any interrupted `DISPATCHING` state blocks both `--reserve-case` and `--dispatch-case` (`INTERRUPTED_DISPATCH_REQUIRES_RECONCILIATION`) until explicit `--reconcile-interrupted` transitions it to `HALTED`.
4. **High · Dual-store durable replay protection + persistent Redis run anchor (`shared-capacity-redis.cjs`, `external-checkpoint.cjs`, `live-adapter.cjs`, `run-live-eval-r8.cjs`):**
   - Binds Redis to the approved run via persistent `stressforge:{ai-chat}:v5-r8:run:<runId>` (`initHead`, no TTL) via `--bind-redis-run` and sets persistent `stressforge:{ai-chat}:v5-r8:consumed:<runId>:<caseId>` (NX, no TTL). Both `RESERVE_SHARED_LUA` and `VERIFY_SHARED_LUA` fail closed (`REDIS_RUN_ANCHOR_MISSING`) if Redis loses state.
   - Adds a third independent append-only hash-chained consumption log (`--consumed-log`, in a distinct directory from both ledger and checkpoint) checked **before** the model probe (`CASE_ALREADY_CONSUMED_IN_DURABLE_LOG` -> `0` extra model checks, `0` generations) and re-verified before transport.
5. **Medium · All-URL Redis validation + strict Lua daily counter (`shared-capacity-redis.cjs`):** Validates every supplied URL (`--redis-url` and `env.REDIS_URL`) independently against `(host, port, tls, db === 0)` so conflicting URLs fail closed. `RESERVE_SHARED_LUA` rejects non-integer/malformed current-day counts (`REDIS_DAILY_COUNTER_MALFORMED`) instead of coercing them to `0`.
6. **Medium · Strict mutation-check scoring (`mutation-check.cjs`):** `scoreBaseline()` and `scoreMutation()` require a normal integer exit code (`exitCode === 0` / `exitCode > 0`, `signal == null`), exact unique set equality against `EXPECTED_TEST_NAMES` (rejecting duplicates, missing, or extra test names), and zero `skip`, `todo`, `cancelled`, `R8_MANIFEST_DRIFT`, or infra errors across both `test:pass` and `test:fail` events.

## 3. Offline Verification Log
- `run-live-eval-r8.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r8ManifestSha256: 9c2afbcb5485dfc284b23a7485af1949d73a3a98ef9de0765cb5f662ab2c29ff`, `authorizationSha256: 3b5b8ebc4f2aeee85696a263a90fe9298221377d20f2352d956b7b634178cac6`, `r8ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`).
- `node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r8/r8.test.cjs`: **15/15 PASS** (`0` failed, `0` skipped, `0` todo, `0` cancelled).
- `node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r8/mutation-check.cjs`: **baseline 15/15 PASS** (`exitCode: 0`, `signal: null`, `exactUniqueTestSet: true`, `manifestDriftFree: true`, `infraErrorFree: true`) + **20/20 caught** (`matchedExpectedTest: true`, `assertionFailureVerified: true`, `exactUniqueTestSet: true`, `manifestDriftFree: true`, `infraErrorFree: true`, `exitCode: 1`, `signal: null`).
