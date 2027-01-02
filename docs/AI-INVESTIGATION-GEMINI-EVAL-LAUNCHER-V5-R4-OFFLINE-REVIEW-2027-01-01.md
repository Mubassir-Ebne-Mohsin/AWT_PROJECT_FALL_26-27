# AI Investigation | Gemini V5 launcher R4 offline review | 2027-01-01

**Status: offline checks passed. HOLD for owner R4 manifest review and sign-off (`r4ReviewApproved: false`).** Zero live Gemini calls were made. Preserved byte-for-byte: V1–V4 evidence, V5 packet (`408eb420...`), V5 Launcher R1 (`74fba75d...`), V5 Launcher R2 (`1c7d29df...`), and V5 Launcher R3 (`9a0f3e36...`). AI Investigation remains disabled in the application (`qualityQualified: false`).

## Frozen review identities

- **V5 packet** ([packet.json](audit/ai-investigation-gemini-eval-20270101-v5/packet.json)): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (unchanged)
- **V5 Launcher R1 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json)): `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5` (unchanged)
- **Preserved V5 Launcher R2 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/manifest.json)): `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1` (preserved byte-for-byte)
- **Preserved V5 Launcher R3 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/manifest.json)): `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8` (preserved byte-for-byte)
- **V5 Launcher R4 code manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/manifest.json)): `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b` (7 pinned R4 code/test files; decoupled from `authorization.v5-r4.json`; verifies V5 packet, R1, preserved R2, and preserved R3 on every invocation)
- **Inactive R4 owner authorization record** ([authorization.v5-r4.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/authorization.v5-r4.json)): `d2d8ef575f4be783dbbaa6e65281e9febf26f54c97ea152e6b3574b6378270ef` (`r4ReviewApproved: false`, `r4ManifestSha256Approved: null`)

## Two R3 independent-review safeguards closed in R4

| Safeguard from R3 review | Fix implemented in R4 | Offline test & mutation coverage |
|---|---|---|
| **Shared Gemini quota (file lock vs. Assistant Redis + default-zero fallback)** | Replaced R3's local file lock and `--assistant-daily-used` default-zero fallback with `shared-capacity-redis.cjs`: coordinates directly with Assistant's `ChatQuota` (`nest-boilerplate/nest-boilerplate/src/modules/ai/chat/chat-quota.ts`) on the exact same Redis keys (`stressforge:{ai-chat}:daily` and `stressforge:{ai-chat}:running:*`) via atomic Lua scripts (`RESERVE_SHARED_LUA`, `VERIFY_SHARED_LUA`, `RELEASE_SHARED_LUA`) over a built-in zero-dependency RESP2 client. Refuses admission if any Assistant request is in flight (`SHARED_REDIS_CAPACITY_BUSY`), if the shared project daily budget is exhausted (`SHARED_REDIS_DAILY_BUDGET_EXHAUSTED`), if `--redis-url`/`REDIS_URL` is omitted (`REDIS_SHARED_RESERVATION_REQUIRED`), or if Redis is unreachable (`REDIS_SHARED_QUOTA_UNAVAILABLE`). Re-verifies exclusive ownership right before provider transport (`SHARED_REDIS_LEASE_CONTENDED`) and releases only the in-flight lock in `finally` (never resets `stressforge:{ai-chat}:daily`). | `r4.test.cjs` verifies bidirectional Redis sharing against a faithful `ChatQuota` simulator (busy Assistant, 24/24 exhausted, 23→24 increment blocking Assistant's next call, mid-flight Assistant contention caught by `verifyActive`, missing Redis URL refused, Redis outage refused, RESP2 codec round-trip). Caught by `M1`–`M4`. |
| **Rollback protection (operator independent chain-head custody process)** | Added structured `custodyReceipt` output on `--init-run`, `--dispatch-case`, and `--record-review` plus a read-only `--verify-checkpoint` CLI command (`verifyCheckpointCustody`) so the operator can document, record out-of-band, and verify the independent chain-head anchor before G1 and before every subsequent case with zero dispatches. | `r4.test.cjs` exercises `--init-run` → `--verify-checkpoint` PASS → G1 dispatch → simultaneous restore of both `live-eval.sqlite` and `trusted-checkpoint.jsonl` → confirms both `--verify-checkpoint` and `--dispatch-case` fail closed with `DUAL_FILE_ROLLBACK_DETECTED` and `0` dispatches. Caught by `M7`. |
| **Feature-flag checks (already passed in R3)** | Preserved `AI_INVESTIGATION_ENABLED`, `AI_INVESTIGATION_LIVE_ENABLED`, `AI_CHAT_LIVE_ENABLED`, and legacy `AI_INVESTIGATION_GEMINI_ENABLED` off checks in `live-preflight.cjs`, plus rejection of Redis credentials or API keys in CLI arguments. | `r4.test.cjs` verifies all four flag blocks and CLI secret rejections with `0` reservations and `0` dispatches. Caught by `M5`, `M6`, `M10`. |

## Operator independent chain-head custody procedure (verify before G1)

Because restoring both `live-eval.sqlite` and `trusted-checkpoint.jsonl` together to an earlier matching snapshot cannot be detected by local files alone, the operator must maintain the latest `nextIndependentHead` SHA-256 **outside** both directories (for example, in a separate physical/cloud note, password manager entry, or separate device log):

1. **Initialize fresh R4 state (once, outside `docs/audit/`):**
   ```powershell
   Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
   node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/run-live-eval-r4.cjs --init-run --ledger 'C:\sf-v5-r4-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-r4-checkpoint\trusted-checkpoint.jsonl'
   ```
   Copy `custodyReceipt.nextIndependentHead` (seq `0`) into your independent out-of-band custody log.
2. **Verify custody BEFORE G1 (read-only, zero dispatches):**
   ```powershell
   node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/run-live-eval-r4.cjs --verify-checkpoint --ledger 'C:\sf-v5-r4-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-r4-checkpoint\trusted-checkpoint.jsonl' --expected-head '<INIT_HEAD_FROM_OUT_OF_BAND_LOG>'
   ```
   Confirm `"custodyVerified": true`, `"phase": "READY"`, `"nextCase": "G1"`, `"dispatches": 0`.
3. **Update custody log after EVERY step (no skipping):**
   - After each `--dispatch-case` (`G1`–`G6`), record the returned `custodyReceipt.nextIndependentHead` in the independent out-of-band log and pass it as `--expected-head` to `--record-review`.
   - After each `--record-review`, record the returned `custodyReceipt.nextIndependentHead` in the independent out-of-band log and verify it with `--verify-checkpoint` before dispatching the next case.
   - If `--verify-checkpoint`, `--dispatch-case`, or `--record-review` ever returns `DUAL_FILE_ROLLBACK_DETECTED` or `LEDGER_ROLLBACK_DETECTED`, **halt immediately** and do not re-initialize or retry.

## Offline verification results

- `run-live-eval-r4.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r4ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`; verifies V5 packet, R1, preserved R2, and preserved R3).
- `r4.test.cjs` (global `fetch`, `net.connect`, and `tls.connect` blocked): **8/8 PASS**, covering verify-only, missing Redis reservation refusal (no default-zero fallback), unapproved R4 refusal, actual feature-flag blocks, bidirectional Redis shared-quota coordination with Assistant `ChatQuota`, RESP2 wire codec, `--init-run` → `--verify-checkpoint` → dual-file rollback detection, full 6-case G1–G6 run through real `GeminiInvestigationProvider` across `2027-01-03`–`2027-01-05` UTC, and `2027-01-01` UTC / attestation / model-404 blocks.
- `mutation-check.cjs` (disposable copies in `os.tmpdir()`): **10/10 behavioral mutations caught** (`M1_drop_redis_busy_check` through `M10_allow_api_key_in_cli_args`).

## Read-only verification commands

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/run-live-eval-r4.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6
node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r4/r4.test.cjs
```

## Owner R4 sign-off required before any live dispatch

Live dispatch stays blocked (`r4ReviewApproved: false`) until the owner reviews and approves R4 code manifest SHA-256 `1e037fb2c43c6f96b20b07f6e88659c4237dd63374e31eebc72b2b2d64a7196b` for the scheduled `2027-01-03`–`2027-01-05` UTC window (with StressForge's local Redis running so R4 and Assistant share `stressforge:{ai-chat}:daily` atomically). If the `2027-01-03`–`2027-01-05` UTC dates lapse before execution, re-register a fresh packet schedule.
