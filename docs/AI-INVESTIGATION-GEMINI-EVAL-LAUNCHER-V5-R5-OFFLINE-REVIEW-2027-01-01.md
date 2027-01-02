# AI Investigation | Gemini V5 launcher R5 offline review | 2027-01-01

**Status: offline checks passed. HOLD for owner R5 manifest review and sign-off (`r5ReviewApproved: false`).** Zero live Gemini calls were made. Preserved byte-for-byte: V1–V4 evidence, V5 packet (`408eb420...`), V5 Launcher R1 (`74fba75d...`), V5 Launcher R2 (`1c7d29df...`), V5 Launcher R3 (`9a0f3e36...`), and V5 Launcher R4 (`1e037fb2...`). AI Investigation remains disabled in the application (`qualityQualified: false`).

## Frozen review identities

- **V5 packet** ([packet.json](audit/ai-investigation-gemini-eval-20270101-v5/packet.json)): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (unchanged)
- **V5 Launcher R1 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json)): `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5` (unchanged)
- **Preserved V5 Launcher R2 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/manifest.json)): `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1` (preserved byte-for-byte)
- **Preserved V5 Launcher R3 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/manifest.json)): `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8` (preserved byte-for-byte)
- **Preserved V5 Launcher R4 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/manifest.json)): `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b` (preserved byte-for-byte)
- **V5 Launcher R5 code manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/manifest.json)): `f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb` (7 pinned R5 code/test files; decoupled from `authorization.v5-r5.json`; verifies V5 packet, R1, preserved R2, preserved R3, and preserved R4 on every invocation)
- **Inactive R5 owner authorization record** ([authorization.v5-r5.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/authorization.v5-r5.json)): `acc03bdd3e0ebb1f672708e1b96b2fe28275faf5afdfe0129b039cba89d23c49` (`r5ReviewApproved: false`, `r5ManifestSha256Approved: null`)

## Two R4 independent-review quota safeguards closed in R5

| Safeguard from R4 review | Fix implemented in R5 + Assistant `ChatQuota` | Offline test & mutation coverage |
|---|---|---|
| **Daily limit could exceed the app's configured cap** | Added `MAX_APP_PROJECT_DAILY_LIMIT = 24` and `resolveEffectiveSharedDailyLimit({ env, cliLimit })` in `shared-capacity-redis.cjs`, enforced at both the CLI boundary (`run-live-eval-r5.cjs`) and provider constructor/reservation boundary (`createRedisSharedCapacityProvider`). Reads the app's `AI_CHAT_PROJECT_DAILY_LIMIT` (`1..24`, default `24`, matching `nest-boilerplate/nest-boilerplate/src/config/app.config.ts:60`), rejects invalid app caps (`APP_PROJECT_DAILY_LIMIT_INVALID`), and rejects any `--shared-daily-limit` exceeding the app's effective cap (`SHARED_LIMIT_EXCEEDS_APP_CAP`) or `24`. | `r5.test.cjs` verifies `AI_CHAT_PROJECT_DAILY_LIMIT=10` blocks `--shared-daily-limit 11` and `25`, allows `<= 10`, and blocks dispatch at `10/10` with `0` reservations and `0` dispatches. Caught by `M1`–`M3`. |
| **In-flight lock worked in only one direction** | Updated Assistant's `ChatQuota` (`nest-boilerplate/nest-boilerplate/src/modules/ai/chat/chat-quota.ts`, which is not in the 35 V5 packet `sourcePins`) so its atomic `RESERVE` Lua script also inspects `KEYS[4] = stressforge:{ai-chat}:running:v5-eval` (`PTTL ~= -2`) and returns `['busy', retryAfterSeconds]` (`429`) whenever a V5 evaluation holds the lock—even when daily budget remains. | Backend Jest (`chat.http.spec.ts` + `chat.settings.spec.ts`, `--runInBand`) passed **54/54**, including new regression *"blocks Assistant requests with 429 busy while a V5 evaluation lock is held and daily quota remains"*. `r5.test.cjs` also checks `chat-quota.ts` source and invokes `assistantReserve()` inside `fetchImpl` while R5 holds `running:v5-eval` with `1/10` daily usage, asserting Assistant receives `busy` (`429`) and daily count stays at `1`. |
| **Feature-flag & dual-file rollback custody (already passed in R4)** | Preserved `AI_INVESTIGATION_ENABLED`, `AI_INVESTIGATION_LIVE_ENABLED`, `AI_CHAT_LIVE_ENABLED`, and legacy `AI_INVESTIGATION_GEMINI_ENABLED` checks, CLI secret/Redis-credential rejection, `--init-run` / `--verify-checkpoint` / `custodyReceipt`, and dual-file rollback detection (`DUAL_FILE_ROLLBACK_DETECTED`). | Verified in `r5.test.cjs` (**9/9 PASS**) and `mutation-check.cjs` (**12/12 caught**: `M1`–`M12`). |

## Operator independent chain-head custody procedure (verify before G1)

1. **Initialize fresh R5 state (once, outside `docs/audit/`):**
   ```powershell
   Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
   node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/run-live-eval-r5.cjs --init-run --ledger 'C:\sf-v5-r5-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-r5-checkpoint\trusted-checkpoint.jsonl'
   ```
   Copy `custodyReceipt.nextIndependentHead` (seq `0`) into an independent out-of-band custody log.
2. **Verify custody before G1 (read-only, zero dispatches):**
   ```powershell
   node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/run-live-eval-r5.cjs --verify-checkpoint --ledger 'C:\sf-v5-r5-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-r5-checkpoint\trusted-checkpoint.jsonl' --expected-head '<INIT_HEAD_FROM_OUT_OF_BAND_LOG>'
   ```
3. **Update the out-of-band log after every `--dispatch-case` and `--record-review`**, verifying with `--verify-checkpoint` before dispatching the next case. Halt immediately if `DUAL_FILE_ROLLBACK_DETECTED` or `LEDGER_ROLLBACK_DETECTED` is returned.

## Offline verification results

- Backend Jest (`chat.http.spec.ts` + `chat.settings.spec.ts`, `NODE_OPTIONS='--max-old-space-size=1024'`, `--runInBand`): **2/2 suites, 54/54 tests PASS** (including the bidirectional lock regression).
- Preserved R4 `run-live-eval-r4.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r4ManifestSha256: 1e037fb2...`, `r4ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`).
- New R5 `run-live-eval-r5.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r5ManifestSha256: f597ffe8...`, `r5ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`).
- `r5.test.cjs` (global `fetch`, `net.connect`, and `tls.connect` blocked): **9/9 PASS**.
- `mutation-check.cjs` (disposable copies in `os.tmpdir()`): **12/12 behavioral mutations caught** (`M1_drop_shared_limit_exceeds_app_cap_resolver` through `M12_skip_model_availability_check`).

## Read-only verification commands

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/run-live-eval-r5.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6
node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r5/r5.test.cjs
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\nest-boilerplate\nest-boilerplate'
$env:NODE_OPTIONS='--max-old-space-size=1024'; pnpm exec jest --runInBand src/modules/ai/chat/chat.http.spec.ts src/config/chat.settings.spec.ts
```

## Owner R5 sign-off required before any live dispatch

Live dispatch stays blocked (`r5ReviewApproved: false`) until the owner reviews and approves R5 code manifest SHA-256 `f597ffe817ce212c9baa7a412bc66242d06c2aec1ce879aee9543210b8c61deb` for the scheduled `2027-01-03`–`2027-01-05` UTC window. If those dates lapse before execution, re-register a fresh packet schedule.
