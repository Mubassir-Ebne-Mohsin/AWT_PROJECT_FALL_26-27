# AI Investigation I2 Browser R4 Harness Correction & Inactive Package (2026-12-17)

## 1. Consumed SQL R3 Run Summary (`investigation-i2-0f497e08d7fd4e9f80e19f14943b0e17`)

- **Packet:** `docs/audit/ai-investigation-sql-r3-20261217/packet.json` (`e531da1f12bb8cebe64b7e6fb7825d5969ff07a1074775c511e9a435e9f6f1de`)
- **Attempt status:** Consumed (`docs/audit/ai-investigation-sql-r3-20261217/attempt.json`); all `36/36` sealed files in `saved-run-hashes.json` verified intact; temp cluster directory removed (`clusterDirectoryRemoved: true`, `hostProcessesStopped: true`, `browserStopped: true`, `postgresStopped: true`).
- **SQL/HTTP phase (`sqlhttp-result.json`):** **PASSED 8/8 cases** on real PostgreSQL 17.11 and the registered API (`compilerFree: true`, `hostCleanupVerified: true`, `resourceFailure: false`, `liveModelRequests: 0`). The R3 SQL delimiter fix (`END; $$` in `1797500002000-InvestigationGlobalUsage.ts`) is live-verified.
- **Browser phase (`browser-result.json`):** **FAILED** Case 1 with `TimeoutError: locator.waitFor: Timeout 12000ms exceeded. - waiting for getByText('Live model calls are disabled.') to be visible`. RAM remained safely above the 2048 MiB floor (`resourceFailure: false`, min `~2310 MiB`), `blockedPageRequests: 0`, `pageErrors: []`, `browser-host.log: 0 bytes`, `liveModelRequests: 0`.

## 2. Confirmed Root Cause (Reproduced & Proven)

This was a **browser qualification harness bootstrap defect**, not a backend, PostgreSQL, RAM, CORS, auth, or production Next.js defect:

1. `browser.cjs` serves the UI page under strict CSP forbidding `'unsafe-eval'`: `default-src 'none'; script-src 'self'; style-src 'self'; connect-src http://127.0.0.1:55444; base-uri 'none'; frame-ancestors 'none'`.
2. Legacy `prepare-browser.cjs` deferred all `__require(...)` calls until `window.sfI2Mount(fixture)` was invoked. At `<script src="/browser.bundle.js">` load time, zero application modules executed.
3. `browser.cjs` invoked `window.sfI2Mount(f)` synchronously inside Playwright's `page.evaluate(...)`, which executes over Chromium DevTools Protocol with CSP `unsafe-eval` temporarily bypassed (`allowUnsafeEvalBlockedByCSP`).
4. Inside `window.sfI2Mount(f)`, `__require(0)` (`investigation-review.tsx`) -> `__require(7)` (`investigation.ts`) constructed top-level `z.object(...)` schemas, causing Zod v4's one-time cached `allowsEval` probe (`new Function("")`) to run inside the CDP-privileged `page.evaluate(...)` frame and permanently cache `allowsEval.value = true`.
5. After clicking `"Open investigation"`, `GET http://127.0.0.1:55444/v1/ai/investigation-model/readiness` succeeded with HTTP 200 and valid JSON. Then, inside the normal page microtask (outside `page.evaluate`, where Edge strictly enforces `script-src 'self'`), `investigationApi.readiness` executed `z.object(...).parse(...)` -> `generateFastpass` -> `Doc.compile` -> `new Function(...)`, which threw `EvalError: Evaluating a string as JavaScript violates the following Content Security Policy directive because 'unsafe-eval' is not an allowed source of script: script-src 'self'"`.
6. `investigation-review.tsx:32` caught the rejection silently via `.catch(() => setError("Investigation is unavailable. Your design and results are unaffected."))`, keeping `pageErrors: []` and leaving `ready === null` (`"Checking availability…"`), causing `waitFor('Live model calls are disabled.')` to time out after 12,000 ms.
7. Offline `guards.test.cjs` missed this because JSDOM does not enforce HTTP CSP headers. Real Next.js loads `<script>` chunks in normal page execution (never inside CDP `page.evaluate`).

## 3. Browser R4 Correction & Reuse Lineage

- **Zero application/backend/runtime/native changes:** `web/src/`, `nest-boilerplate/src/`, and the SQL/HTTP-proven `_runtime_i2_v4` (`477` files, `29` SQL-linted migrations) are reused **byte-for-byte unchanged**.
- **Versioned R4 harness (`nest-boilerplate/nest-boilerplate/test/investigation-qualification-i2-r4/`):**
  - `prepare-browser.cjs`: eagerly evaluates `const reviewMod=__require(component), reactMod=__require(react), domMod=__require(dom), clientMod=__require(client);` at top-level `<script src="/browser.bundle.js">` load time under real page CSP, so Zod's `allowsEval` probe runs in normal page context (`false`) and never gets poisoned by `page.evaluate(...)`. Strict `script-src 'self'` CSP is preserved unchanged.
  - `browser.cjs`: preserves all 4 cases, assertions, timeouts, strict CSP, allowlist, and cleanup checks unchanged; adds bounded read-only `consoleErrors` and `failedRequests` capture (max 10 entries) to `browser-result.json`.
  - `guards.test.cjs`: adds strict-CSP + CDP-mount simulation proving R4 (`588b402d...`) parses `readiness` and `list` cleanly (`"Live model calls are disabled."`) and proving the preserved R3 lazy bundle (`301bd46a...`) reproduces the exact `EvalError` / `"Investigation is unavailable."` failure.
  - `check.cjs`: enforces `browserEagerBootstrap: true` alongside all 1,170 pins and 29 compiled migrations.

## 4. Offline Verification Results

- `driver.test.cjs`: **8/8 PASS** (`docs/audit/ai-investigation-browser-r4-20261217/driver-tests.tap`)
- `guards.test.cjs`: **9/9 PASS** including strict-CSP + CDP-bypass regression on R4 and deliberate-fault counterexample on preserved R3 bundle (`docs/audit/ai-investigation-browser-r4-20261217/guard-tests.tap`)
- `sql-lint.test.cjs`: **4/4 PASS** including all 29 `_runtime_i2_v4` migrations + preserved `_runtime_i2_v3` counterexample (`docs/audit/ai-investigation-browser-r4-20261217/sql-lint-tests.tap`)
- JS syntax (`node --check`): **11/11 PASS**; Windows PowerShell 5.1 AST parse: **2/2 PASS**
- Preserved historical runs verified byte-for-byte: R3 `36/36`, R2 `21/21`, R1 `21/21`
- Fresh **INACTIVE** packet verification (`check.cjs --verify`): **PASS** (`verified: true`, `executionAuthorized: false`, `attemptConsumed: false`, `liveModelCallsAuthorized: false`)
- Fail-closed inactive approval check (`check.cjs --approval`): **EXIT 2 (`ERR_ASSERTION`)** as required; `attempt.json` and `runs/` absent

## 5. Fresh Inactive R4 Packet Identity

- **Audit directory:** `docs/audit/ai-investigation-browser-r4-20261217/`
- **Packet:** `docs/audit/ai-investigation-browser-r4-20261217/packet.json`
- **Packet SHA-256:** `46ef55ddc68f0730a51fb8e11c7820e086eabdc2848e97aec3d5e7a433fade98` (`1170` pins, `29` SQL-linted migrations, `browserEagerBootstrap: true`)
- **Browser bundle SHA-256:** `588b402d8a153b2bec44af55e06bae39a3cb62fa0207bbb8f2e5a2293eb58329` (`2,993,128` bytes, `117` modules)
- **Inactive receipt:** `docs/audit/ai-investigation-browser-r4-20261217/approval.json` (`15ce2bcbc5320572e9778a16484098bfd8e825082b04b4b98d75279521a2a9c9`, `authorized: false`)
- **Run ID:** `investigation-i2-c2873afe62256af57a5c768107463a08`
- **Compiled runtime reused:** `nest-boilerplate/nest-boilerplate/test/investigation-qualification-i2-r3/_runtime_i2_v4`
- **Unchanged gates:** `1` attempt, `0` automatic retries, `>= 2048 MiB` available RAM, `>= 4` logical CPUs, `500 ms` memory monitoring, ports `55443`–`55446`, `180 s` SQL/HTTP + `150 s` browser deadlines, `liveModelCallsAuthorized: false`

## 6. Remaining Limitations

- AI Investigation I2 remains **INCOMPLETE** and **default-off** (`productionCalibrated: false`, `liveModelCallsAuthorized: false`).
- Browser R4 has not been physically executed yet; explicit owner authorization is required to activate `approval.json` before a standalone run.
- Even after Browser R4 passes, this qualifies the isolated SQL/HTTP + actual React component harness with inference off, not a full Next.js production release rehearsal or live model entitlement/quality gate.
