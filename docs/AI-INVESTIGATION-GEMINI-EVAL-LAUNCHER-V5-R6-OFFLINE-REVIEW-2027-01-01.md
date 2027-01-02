# AI Investigation | Gemini V5 launcher R6 offline review | 2027-01-01

**Status: offline checks passed. HOLD for independent R6 review and owner sign-off (`r6ReviewApproved: false`).** Zero live Gemini calls were made. Preserved byte-for-byte: V1–V4 evidence, V5 packet (`408eb420...`), V5 Launcher R1 (`74fba75d...`), V5 Launcher R2 (`1c7d29df...`), V5 Launcher R3 (`9a0f3e36...`), V5 Launcher R4 (`1e037fb2...`), and V5 Launcher R5 (`f597ffe8...`). AI Investigation remains disabled in the application (`qualityQualified: false`).

## Frozen review identities

- **V5 packet** ([packet.json](audit/ai-investigation-gemini-eval-20270101-v5/packet.json)): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (unchanged)
- **V5 Launcher R1 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json)): `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5` (unchanged)
- **Preserved V5 Launcher R2 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/manifest.json)): `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1` (preserved byte-for-byte)
- **Preserved V5 Launcher R3 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/manifest.json)): `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8` (preserved byte-for-byte)
- **Preserved V5 Launcher R4 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/manifest.json)): `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b` (preserved byte-for-byte)
- **Preserved V5 Launcher R5 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/manifest.json)): `f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb` (preserved byte-for-byte)
- **V5 Launcher R6 code manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r6/manifest.json)): `fb5a5cd236a347a31d0d269a557d42e3f0306a00676102c5866dd352aa791d3f` (7 pinned R6 code/test files; decoupled from `authorization.v5-r6.json`; verifies V5 packet and R1–R5 on every invocation)
- **Inactive R6 owner authorization record** ([authorization.v5-r6.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r6/authorization.v5-r6.json)): `1a3535a61283f9a0efcc4834fb72cb4cd5819bb74b8083392877a814ddae202b` (`r6ReviewApproved: false`, `r6ManifestSha256Approved: null`)

## Two R5 independent-review findings closed in R6

| Finding from R5 review | Fix implemented in R6 | Offline test & mutation coverage |
|---|---|---|
| **Cleanup failure still allowed progress** (`shared-capacity-redis.cjs:267`, `live-adapter.cjs:215`) | `shared-capacity-redis.cjs` `release(lease)` no longer swallows Redis errors and requires confirmed deletion (`DEL === 1`), throwing `SHARED_REDIS_RELEASE_FAILED` on error or `SHARED_REDIS_RELEASE_UNCONFIRMED` if `released !== 1`. In `live-adapter.cjs`, `finally` captures any failure in `onModuleDestroy()`, `quotaProvider.release(lease)`, or `onExitCleanup()`; if `!cleanupConfirmed`, R6 forces `code = 'CRITICAL'`, `evidence = []`, `transientReviewView = null`, commits `RESERVED` (`code: 'CRITICAL'`) so both SQLite and `trusted-checkpoint.jsonl` transition permanently to `phase = 'HALTED'`, and throws `CLEANUP_FAILED` (with `haltedState`, `nextIndependentHead`, and `cleanupError`). | `r6.test.cjs` simulates both a Redis outage during `release()` (lock remains held) and `release()` returning `0`, proving `dispatchSingleCase` rejects with `CLEANUP_FAILED`, persisted state is `HALTED` (never `AWAITING_REVIEW`), and `recordHumanReview` is rejected with `NO_CASE_AWAITING_REVIEW`. Caught by `M1`–`M3`. |
| **Mutation checker counted unchanged scratch copy failures (`R5_MANIFEST_DRIFT`) as caught faults** (`mutation-check.cjs:87`) | Updated `run-live-eval-r6.cjs` `computeManifest()` to use canonical `MANIFEST_PREFIX` paths and rewrote `mutation-check.cjs` to: (1) re-freeze the scratch `manifest.json` after rewriting relative `require()` paths, (2) run the **entire `r6.test.cjs` on an unchanged scratch copy first** as a mandatory baseline gate (exiting `1` if any test fails or `R6_MANIFEST_DRIFT` occurs), and (3) count each mutation as caught **only** when its specific `expectedFailedTest` fails AND neither `R6_MANIFEST_DRIFT` nor `SyntaxError` appears. | `mutation-check.cjs` proved **unchanged scratch baseline `10/10 PASS` (`0` failed, `exitCode: 0`)**, followed by **`14/14` behavioral mutations caught** (`matchedExpectedTest: true` and `manifestDriftFree: true` for all 14). |

## Pre-dispatch operator note on effective daily cap

R6 enforces `AI_CHAT_PROJECT_DAILY_LIMIT` supplied to its process (`1..24`, defaulting to `24` when omitted, matching `app.config.ts:60`). Before any live dispatch, verify that the `AI_CHAT_PROJECT_DAILY_LIMIT` environment variable passed to R6 matches the running StressForge app's effective project daily limit.

## Offline verification results

- Preserved R5 `run-live-eval-r5.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r5ManifestSha256: f597ffe8...`, `r5ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`).
- New R6 `run-live-eval-r6.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r6ManifestSha256: fb5a5cd2...`, `r6ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`).
- `r6.test.cjs` (global `fetch`, `net.connect`, and `tls.connect` blocked): **10/10 PASS**.
- `mutation-check.cjs`: **unchanged scratch baseline `10/10 PASS`**, **`14/14` behavioral mutations caught** (`matchedExpectedTest: true`, `manifestDriftFree: true`).
- Backend Jest (`chat.http.spec.ts` + `chat.settings.spec.ts`, unchanged from R5): **2/2 suites, 54/54 tests PASS**.

## Read-only verification commands

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r6/run-live-eval-r6.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6
node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r6/r6.test.cjs
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r6/mutation-check.cjs
```

## Independent review & owner sign-off required before any live dispatch

Live dispatch stays blocked (`r6ReviewApproved: false`) until independent review clears R6 and the owner signs off on R6 code manifest SHA-256 `fb5a5cd236a347a31d0d269a557d42e3f0306a00676102c5866dd352aa791d3f` for the scheduled `2027-01-03`–`2027-01-05` UTC window.
