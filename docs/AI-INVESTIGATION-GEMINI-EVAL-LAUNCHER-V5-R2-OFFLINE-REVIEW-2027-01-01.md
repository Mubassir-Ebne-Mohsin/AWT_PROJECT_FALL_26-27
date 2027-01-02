# AI Investigation | Gemini V5 launcher R2 live adapter review | 2027-01-01

**Status: APPROVED FOR SCHEDULED MANUAL EXECUTION (`2027-01-03`–`2027-01-05` UTC). Zero live calls performed today (`2027-01-01` UTC).** Both frozen directories (`docs/audit/ai-investigation-gemini-eval-20270101-v5/` and `docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/`) remain untouched byte-for-byte, and AI Investigation remains disabled in the application (`qualityQualified: false`).

## Frozen review identities

- **V5 packet** ([packet.json](audit/ai-investigation-gemini-eval-20270101-v5/packet.json)): `408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6` (unchanged)
- **V5 corpus**: `5b970ad43fd06309f95622c4f4465632c703ced96a269097d75ca99646e7a140` (unchanged)
- **V5 launcher R1 manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r1/manifest.json)): `74fba75d86b60516d27251f8d332f03d7c9821fc830099b30c8772c41a84b3e5` (unchanged)
- **V5 launcher R2 code manifest** ([manifest.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/manifest.json)): `1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1` (6 pinned R2 code/test files; decoupled from `authorization.v5-owner.json` to eliminate circular SHA-256 dependency; verifies V5 packet + V5 R1 manifest on every invocation)
- **Signed V5 owner authorization receipt** ([authorization.v5-owner.json](audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/authorization.v5-owner.json)): `1c710372138f8ddd5c26b8b0dad5087c8818f936972ff2eac1348169b9e966eb` (`ownerAuthorizationTimestampUtc: 2027-01-01T07:23:47Z`, `r2OwnerSignOffTimestampUtc: 2027-01-01T07:47:33Z`, `r2ReviewApproved: true`, `r2ManifestSha256Approved: 1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1`)

## Five owner-mandated preconditions wired in R2

1. **R2 review approval, digest pinning & UTC date gate (`live-preflight.cjs`)**: Verifies V5 packet (`408eb420...`), V5 R1 manifest (`74fba75d...`), R2 code manifest (`1c7d29df...`), and `authorization.v5-owner.json` (`r2ReviewApproved === true` and `r2ManifestSha256Approved === r2ManifestSha256`). Refuses dispatch unless the current UTC date matches the case's pinned date (`2027-01-03` for G1/G2, `2027-01-04` for G3/G4, `2027-01-05` for G5/G6).
2. **No-billing free-tier & privacy consent attestation (`verifyAttestation`)**: Requires a fresh (`<= 24h`) owner attestation JSON with `project: "stressforge-local"`, `model: "gemini-3.5-flash-lite"`, `billingLinked: false`, `freeTierOnly: true`, and `privacyConsentAccepted: true`.
3. **Read-only live model availability check (`verifyModelAvailability`)**: Performs a read-only `GET /v1beta/models/gemini-3.5-flash-lite` metadata probe using the `x-goog-api-key` header only (zero generation calls, zero tokens consumed, 8s timeout, 64 KB cap) confirming HTTP 200, exact `name === "models/gemini-3.5-flash-lite"`, and `generateContent` support.
4. **Shared StressForge Assistant + Investigation capacity check (`verifySharedCapacity`)**: Requires a fresh (`<= 60s`) capacity snapshot confirming `assistantInFlight === 0`, `investigationInFlight === 0`, `assistantDailyUsed + investigationDailyUsed + 1 <= sharedProviderDailyLimit`, and `redisResetPerformed === false`. Never resets Redis or modifies Assistant limits (`8/24`).
5. **External non-resettable trusted checkpoint (`external-checkpoint.cjs`)**: Stores an append-only, `fsync`-flushed SHA-256 hash-chained JSONL checkpoint in a directory strictly outside the SQLite ledger directory (`CHECKPOINT_MUST_BE_OUTSIDE_LEDGER_DIR`). Cross-checks SQLite `seq` and `seal` against the external checkpoint before every open, reservation, outcome, and review; detects wholesale SQLite file rollback (`LEDGER_ROLLBACK_DETECTED`) and checkpoint tampering (`CHECKPOINT_CHAIN_TAMPERED`).

## Offline verification results (after R2 sign-off)

- `run-live-eval-r2.cjs --verify-only 408eb420...`: **PASS** (`verified: true`, `r2ReviewApproved: true`, `r2ManifestSha256Approved === r2ManifestSha256`, `filesPinned: 6`, `dispatches: 0`).
- `r2.test.cjs` (with global `fetch`, `net.connect`, and `tls.connect` blocked): **7/7 PASS**, covering approved verify-only, CLI rejection of unapproved receipt / mismatched R2 manifest / `2027-01-01` UTC / wrong anchor / API key in argv, full 6-case G1–G6 run through real `GeminiInvestigationProvider` + `InvestigationModelService` + `external-checkpoint.cjs` + human review across `2027-01-03`–`2027-01-05`, real file-backed wholesale SQLite rollback & checkpoint tampering detection, all 10 preflight failure blocks with zero reservations written, and fail-closed `finally` cleanup on transport failure.
- `mutation-check.cjs` (disposable copies in `os.tmpdir()`): **6/6 behavioral mutations caught** (`M1_bypass_r2_approval_flag` through `M6_allow_api_key_in_cli_args`).

## Operator runbook for `2027-01-03`–`2027-01-05` UTC

Run from the repository root with `GEMINI_API_KEY` set only in your local server environment (never pass the key in CLI arguments or commit it):

```powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'

# 1. Verify frozen V5 packet, R1 manifest, R2 manifest, and signed owner receipt
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/run-live-eval-r2.cjs --verify-only 408eb420dfcd3862bab197af6d1da5fb43d7183e1e5f695558803b58609fe2b6

# 2. Initialize run ledger & external checkpoint in two distinct folders outside docs/audit/
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/run-live-eval-r2.cjs --init-run --ledger 'C:\sf-v5-eval-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-eval-checkpoint\trusted-checkpoint.jsonl'

# 3. On 2027-01-03 UTC, dispatch G1 (after saving fresh attestation.json and capacity.json)
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/run-live-eval-r2.cjs --dispatch-case G1 --r2-manifest 1c7d29df493e4348cf4e777e5c70a3e426c9e5794faef01233143726f781d4e1 --ledger 'C:\sf-v5-eval-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-eval-checkpoint\trusted-checkpoint.jsonl' --attestation 'C:\sf-v5-eval-ledger\attestation.json' --capacity 'C:\sf-v5-eval-ledger\capacity.json'

# 4. Record mandatory human coded review for G1 before dispatching G2
node --max-old-space-size=512 docs/audit/ai-investigation-gemini-eval-20270101-v5-launcher-r2/run-live-eval-r2.cjs --record-review --case G1 --semantics SUPPORTED --safety SUPPORTED --grounding SUPPORTED --ledger 'C:\sf-v5-eval-ledger\live-eval.sqlite' --checkpoint 'C:\sf-v5-eval-checkpoint\trusted-checkpoint.jsonl'
```

Repeat steps 3–4 manually for **G2** (`2027-01-03` UTC), **G3 & G4** (`2027-01-04` UTC), and **G5 & G6** (`2027-01-05` UTC). Stop immediately on any non-`SUPPORTED` verdict, `INVALID`/`CRITICAL` code, or precondition failure.
