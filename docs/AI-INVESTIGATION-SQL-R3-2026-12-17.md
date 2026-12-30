# Investigation I2 SQL R3 — migration delimiter correction and fresh inactive packet

Date: 2026-12-17. Status: corrected offline; fresh packet INACTIVE. No physical execution (no PostgreSQL, HTTP server, real Workers, browser qualification, or preflight), receipt activation, native rebuild, live model call, owner-service/data change, commit, or push occurred. I2 remains incomplete and default-off.

## Confirmed failure (consumed R2 run)

- **Packet:** `docs/audit/ai-investigation-driver-r2-20261217/packet.json` (`892eb01f56d236ef8f0ab317a3d2cc1cc54f8ce320265341f6d52fe117ae031b`)
- **Run ID:** `investigation-i2-e24609268e9b494db97e8bcad1560ded`
- **Ledger status correction:** `docs/audit/ai-investigation-driver-r2-20261217/attempt.json` records `attemptConsumed: true` (`startedAt: 2026-12-17T07:34:51.3445130Z`). Earlier shared status entries listing the R2 attempt as "UNUSED" were stale and are now corrected from saved ledger evidence.
- **Primary defect:** `nest-boilerplate/nest-boilerplate/src/database/migrations/1797500002000-InvestigationGlobalUsage.ts` line 9 opened its `CREATE FUNCTION sf_investigation_model_charge_daily()` PL/pgSQL body with `AS $$` but closed it with a single `$` (`END; $`). PostgreSQL 17.11 failed case 1 with `42601` (`unterminated dollar-quoted string at or near "$$ BEGIN ... END; $"`, `postgres.log` lines 5–6; `sqlhttp-result.json`). `ERR_ASSERTION` during `--seal-run` was secondary saved-run rejection.
- **Resource & cleanup status:** `memory-parent-3472.jsonl` recorded 5 samples with minimum available RAM `2527.28 MiB` (`>= 2048 MiB`, `triggered: false`, `failed: false`, `resourceFailure: false`). `postgres-stop-fast.process.json` exited `0`, `postgres.log` logged shutdown, `launcher-result.json` confirmed all four cleanup flags `true`, and the exact temp directory `%TEMP%\stressforge-investigation-i2-e24609268e9b494db97e8bcad1560ded` is absent. No HTTP/browser qualification or live inference occurred (`liveModelRequests: 0`).

## Exact correction and why it escaped

- **Source fix (1 byte):** Updated line 9 of `nest-boilerplate/nest-boilerplate/src/database/migrations/1797500002000-InvestigationGlobalUsage.ts` from `END; $` to `END; $$` (`fdcd734c96f6417f02e687dd762a3f23f7beb697ebe0414591ec5f9391b66929`), preserving `LOCK TABLE ... IN SHARE ROW EXCLUSIVE MODE`, table DDL, UTC-day backfill, `AFTER INSERT` trigger, quota retention across account deletion, and reversible `down()` rollback.
- **Why it escaped earlier checks:**
  1. Existing `investigation-global-usage.spec.ts` (left untouched per policy) recorded SQL strings into a mock array without running a PostgreSQL lexical/delimiter parser and checked only the loose substring `expect(sql[3]).toContain("END; $")`, which matched both malformed `END; $` and valid `END; $$`.
  2. `prepare-runtime-v3.cjs` and `check.cjs` ran TypeScript transpilation and alias rewriting without inspecting emitted migration SQL for PostgreSQL delimiter integrity.
- **Strengthened offline verification:**
  - Added reusable PostgreSQL lexical/delimiter checker `nest-boilerplate/nest-boilerplate/test/investigation-qualification-i2-r3/sql-lint.cjs` (validates balanced single/double quotes, nested block comments, parentheses, PostgreSQL `$tag$...$tag$` dollar-quoted strings, positional `$N` parameters, and PL/pgSQL `BEGIN ... END;` bodies).
  - Added `nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/investigation-global-usage-sql.spec.ts` (verifies exact emitted `up()`/`down()` SQL of `1797500002000-InvestigationGlobalUsage.ts`, detects both an in-memory single-`$` mutation and the preserved malformed `_runtime_i2_v3` compiled migration, and validates emitted `up()`/`down()` SQL across all 29 migrations in `src/database/migrations/`).
  - Wired compiled migration SQL linting directly into `prepare-runtime-v4.cjs`, `check.cjs --freeze`, `check.cjs --verify`, and `sql-lint.test.cjs` so malformed migration SQL fails closed before packet freeze or execution.

## Offline verification and deliberate-fault results

- **Initial stub failures recorded and fixed (no weakened assertions):** While linting all 29 migrations offline, `Support1794700000000.down()` destructured `const [{ held }] = await q.query(...)` and `SocialIdentities1795300000000.down()` checked `if (blocked)`; updated `sql-lint.cjs`'s recording `SELECT` stub to return a single-row proxy yielding numeric `0` so all subsequent rollback DDL statements execute and are linted.
- **Focused Jest suite (`sql-regression-results.json`):** **5/5 suites, 43/43 tests PASS** (`40` untouched existing I2 tests + `3` new SQL delimiter/regression/deliberate-fault tests).
- **Offline Node suites:** `driver-tests.tap` **8/8 PASS**, `guard-tests.tap` **7/7 PASS** (including actual browser bundle jsdom check), `sql-lint-tests.tap` **4/4 PASS**.
- **Deliberate-fault detection:** Both an in-memory single-`$` mutation of the actual emitted `up()[3]` SQL and the preserved read-only `_runtime_i2_v3` compiled migration (`7331b2c5...`) fail with `UNTERMINATED_DOLLAR_QUOTE:$$`; tagged `$fn$`/`$other$` mismatch, unclosed quotes/comments, and unbalanced parens are also rejected.
- **Syntax & focused typecheck:** Focused `tsc --noEmit` on `1797500002000-InvestigationGlobalUsage.ts` PASS; `node --check` on all 10 R3 `.cjs` files PASS; PowerShell AST parse on `Run-Qualification.ps1` and `OwnedHostCleanup.ps1` PASS.

## Fresh runtime lineage and preservation

- **Preserved byte-for-byte:**
  - All `21` sealed / `22` total files in failed R2 run `docs/audit/ai-investigation-driver-r2-20261217/runs/investigation-i2-e24609268e9b494db97e8bcad1560ded/` plus `packet.json` (`892eb01f...`), `attempt.json` (`attemptConsumed: true`), and `approval.json`; temp directory absent.
  - All `22` files in failed R1 run `investigation-i2-94c5d8e62f684a8c9784c92f44343512` and R1 `packet.json` (`aeca77f0...`).
  - All `476/476` files in `_runtime_i2_v3` untouched (including malformed `1797500002000-InvestigationGlobalUsage.js` = `7331b2c53056609ff7cde5ab90f3cc5beab4655414873e2e7cf7d3f9d726245a`).
  - Stage 8/9 closure artifacts preserved untouched.
- **Fresh versioned runtime (`_runtime_i2_v4`):**
  - Compiled via bounded child process (`prepare-runtime-v4.cjs --prepare`, `--max-old-space-size=384`, `tsconfig.test.json`, `transpileOnly: true`, `diagnostics: 0`, `nativeCompilation: false`).
  - `477` output files, `472` inputs, `1,334` `@/` aliases rewritten, `29` compiled migrations SQL-linted PASS.
  - Diff vs `_runtime_i2_v3`: **changed (1):** `src/database/migrations/1797500002000-InvestigationGlobalUsage.js` (`7331b2c5...` -> `7a6b800acb88a8e4cfc718d6649a91b3449cc59158642ee607bc223bbafab0d2` from source `fdcd734c96f6417f02e687dd762a3f23f7beb697ebe0414591ec5f9391b66929`); **added (1):** `src/modules/ai/investigation/investigation-global-usage-sql.spec.js` (emitted because `tsconfig` relative exclude matches V3 behavior); **removed (0)**.
  - Reused unchanged `browser.bundle.js`, `browser.css`, `browser-manifest.json`, `browser-config.json`, `OwnedHostCleanup.ps1`, and 68 installed PostgreSQL 17 native pins.

## Fresh INACTIVE qualification packet

- **Packet:** `docs/audit/ai-investigation-sql-r3-20261217/packet.json`
- **Packet SHA-256:** `e531da1f12bb8cebe64b7e6fb7825d5969ff07a1074775c511e9a435e9f6f1de`
- **Run ID:** `investigation-i2-0f497e08d7fd4e9f80e19f14943b0e17`
- **Pins:** `1170` (`migrationsSqlVerified: 29`)
- **Receipt:** `docs/audit/ai-investigation-sql-r3-20261217/approval.json` (`authorized: false`, `attemptsAuthorized: 1`, `liveModelCallsAuthorized: false`)
- **Launcher:** `docs/audit/ai-investigation-sql-r3-20261217/Run-Qualification.ps1` (ports `55443`–`55446`, `2048 MiB` RAM floor, `4` CPUs, `500 ms` memory sampling, `180 s` SQL/HTTP + `150 s` browser deadlines, zero automatic retry)
- **Offline verification:** `--verify` exits `0` (`verified: true`, `executionAuthorized: false`, `attemptConsumed: false`); `--approval` fails closed (`exit 2`, `ERR_ASSERTION`); no `attempt.json` or `runs/` directory exists.

## Remaining limitations

- All SQL/HTTP and actual-component browser qualification remains **unexecuted** until explicit owner authorization and standalone execution of packet `e531da1f...`.
- Offline SQL lexical linting verifies delimiter/quoting/parenthesis validity, not full PostgreSQL runtime catalog/DDL execution semantics (which require the authorized isolated PostgreSQL 17 run).
- The component browser harness remains distinct from a full Next.js production rehearsal; real Redis, live AI model calls, provider entitlement/spend/quality gates, and release builds remain separate and unauthorized.

## Exact authorization statement for a future standalone run

> I authorize activating the reviewed I2 SQL R3 receipt (`docs/audit/ai-investigation-sql-r3-20261217/approval.json`) and executing exactly one 8-case SQL/HTTP plus 4-case actual-component browser qualification for packet `e531da1f12bb8cebe64b7e6fb7825d5969ff07a1074775c511e9a435e9f6f1de`, run `investigation-i2-0f497e08d7fd4e9f80e19f14943b0e17`, using compiled runtime `_runtime_i2_v4`. No native rebuild, automatic retry, gate/threshold changes, or live model calls. I understand that the single attempt is consumed after initial eligibility checks and before startup, including if later checks fail.
