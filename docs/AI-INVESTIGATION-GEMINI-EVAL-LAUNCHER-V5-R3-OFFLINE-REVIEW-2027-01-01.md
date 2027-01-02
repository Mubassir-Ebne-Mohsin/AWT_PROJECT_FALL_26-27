# AI Investigation | Gemini V5 launcher R3 offline review | 2027-01-01

**Status: offline checks passed. HOLD for owner R3 manifest review and sign-off (`r3ReviewApproved: false`).** Zero live Gemini calls were made. Preserved byte-for-byte: V1–V4 evidence, V5 packet (`408eb420...`), V5 Launcher R1 (`74fba75d...`), and V5 Launcher R2 (`1c7d29df...`). AI Investigation remains disabled in the application (`qualityQualified: false`).

## Frozen review identities

- **V5 packet** ([packet.json](audit/ai-investigation-gemini-eval-20270101-v5/packet.json)): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (unchanged)
- **V5 Launcher R1 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json)): `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5` (unchanged)
- **Preserved V5 Launcher R2 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/manifest.json)): `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1` (preserved byte-for-byte)
- **V5 Launcher R3 code manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/manifest.json)): `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8` (7 pinned R3 code/test files; decoupled from `authorization.v5-r3.json`; verifies V5 packet, R1, and preserved R2 on every invocation)
- **Inactive R3 owner authorization record** ([authorization.v5-r3.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/authorization.v5-r3.json)): `eefb3024d226fe24d17a18046b250c224c774c93cee07a8716e30e4c9d68a759` (`r3ReviewApproved: false`, `r3ManifestSha256Approved: null`)

## Three R2 independent-review gaps closed in R3

| Gap from R2 review | Fix implemented in R3 | Offline test & mutation coverage |
|---|---|---|
| **Shared Gemini quota (60s static snapshot TOCTOU)** | Replaced static 60s JSON snapshots with `shared-capacity-lease.cjs`: acquires an OS-level atomic exclusive lock (`O_CREAT \| O_EXCL`) + durable UTC-day shared counter immediately before SQLite reservation, re-verifies lease ownership (`verifyActive`) immediately before provider transport, requires `AI_CHAT_LIVE_ENABLED !== 'true'`, and releases only the in-flight lock in `finally` (never resets daily usage). | `r3.test.cjs` blocks concurrent holder (`SHARED_CAPACITY_LOCK_HELD`), exhausted daily budget (`SHARED_PROVIDER_DAILY_BUDGET_EXHAUSTED`), stolen lease before transport (`CRITICAL`, 0 `genCalls`), and `AI_CHAT_LIVE_ENABLED=true`. Caught by `M2`, `M4`, `M5`. |
| **Investigation feature flag (`AI_INVESTIGATION_GEMINI_ENABLED` vs. `AI_INVESTIGATION_ENABLED`)** | `live-preflight.cjs` checks the actual app flag `AI_INVESTIGATION_ENABLED` (`investigation-gemini.settings.ts:4,11`) plus `AI_INVESTIGATION_LIVE_ENABLED`, `AI_CHAT_LIVE_ENABLED`, and legacy `AI_INVESTIGATION_GEMINI_ENABLED`. | `r3.test.cjs` blocks dispatch with zero reservations when `AI_INVESTIGATION_ENABLED=true` (`APP_INVESTIGATION_FLAG_MUST_STAY_OFF`), `AI_INVESTIGATION_LIVE_ENABLED=true`, or `AI_CHAT_LIVE_ENABLED=true`. Caught by `M1`, `M2`. |
| **Dual-file rollback protection (both SQLite + local checkpoint restored together)** | `external-checkpoint.cjs` requires an independent out-of-band chain-head anchor (`--expected-head <sha256>`) on every inspect/append call in addition to cross-checking SQLite against the separate local checkpoint file. | `r3.test.cjs` backs up **both** `live-eval.sqlite` and `trusted-checkpoint.jsonl` before G1, runs G1, restores **both** files together to their matching pre-G1 state, and verifies R3 halts with `DUAL_FILE_ROLLBACK_DETECTED`. Caught by `M3`. |

## Offline verification results

- `run-live-eval-r3.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r3ReviewApproved: false`, `filesPinned: 7`, `dispatches: 0`; verifies V5 packet, R1, and preserved R2).
- `r3.test.cjs` (global `fetch`, `net.connect`, and `tls.connect` blocked): **7/7 PASS**, including verify-only, CLI rejection while `r3ReviewApproved=false`, actual `AI_INVESTIGATION_ENABLED` / `AI_CHAT_LIVE_ENABLED` blocks, atomic shared-capacity lease blocks (concurrent lock, exhausted daily cap, stolen lease), dual-file rollback detection, full 6-case G1–G6 run through real `GeminiInvestigationProvider` across `2027-01-03`–`2027-01-05` UTC, and `2027-01-01` UTC / attestation / model-404 blocks.
- `mutation-check.cjs` (disposable copies in `os.tmpdir()`): **8/8 behavioral mutations caught** (`M1_drop_actual_AI_INVESTIGATION_ENABLED_check` through `M8_allow_api_key_in_cli_args`).

## Read-only verification commands

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/run-live-eval-r3.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6
node --max-old-space-size=512 --test docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r3/r3.test.cjs
```

## Owner R3 sign-off required before any live dispatch

Live dispatch stays blocked (`r3ReviewApproved: false`) until the owner reviews and approves R3 code manifest SHA-256 `9a0f3e36c1bf4bdba49c00874d42d4fb8f59b05d67ac68a2bd3e2216adfff0b8` for the scheduled `2027-01-03`–`2027-01-05` UTC window (note: if using R3, initialize fresh R3 ledger and checkpoint paths outside `docs/audit/` because R3 binds `V5_R3_INIT` separately from R2). If the `2027-01-03`–`2027-01-05` UTC dates lapse before execution, re-register a fresh packet schedule.
