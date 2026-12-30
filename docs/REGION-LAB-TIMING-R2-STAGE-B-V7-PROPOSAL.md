# Timing-R2 Stage B V7 Proposed Packet (Source-Only Compiler-Pin Refresh)

- **Packet:** [timing-feasibility-r2-stage-b-v7.proposed.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b-v7.proposed.json)
- **Status:** `proposed-not-approved-not-executable` (`stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`, `r2ConsumptionLedgerMustRemainAbsent: true`)
- **Supersedes:** Stage B V6 ([timing-feasibility-r2-stage-b-v6.proposed.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/timing-feasibility-r2-stage-b-v6.proposed.json), `b2873bfe...`), preserving Stage B V1–V6 packets/guides/audits, V6 prerequisite-block audit (`723a60a4...`), Broker V4 C# (`636018e8...`), Broker V3 C# (`cfbade5b...`), helper C# (`c1dc900f...`), accepted R1/R1a V3 client (`1a6974e5...`), accepted V4 client (`be0d8e85...`), and deferred receipt (`9debada6...`) byte-for-byte.
- **Addresses:** Authorized narrow source-only compiler-pin refresh per [CODEX-R2-STAGE-B-V6-PREREQUISITE-REVIEW-2026-12-02.md](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/CODEX-R2-STAGE-B-V6-PREREQUISITE-REVIEW-2026-12-02.md) (`8f3e3348...`).

## Read-Only Compiler Identity Verification (Zero Compiler Invocation)

- **Executable:** `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe`
- **SHA-256:** `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`
- **PE Metadata:** `FileVersion: 14.8.10001.0 built by: bd501acdc000004`, `ProductVersion: 14.8.10001.0`, `FileDescription: Visual C# Command Line Compiler`, `CompanyName: Microsoft Corporation`
- **Authenticode Signature:** `Status: Valid` (`Signature verified.`), Subject `CN=Microsoft Windows, O=Microsoft Corporation, L=Redmond, S=Washington, C=US`, Issuer `CN=Windows Production PCA 2023, O=Microsoft Corporation, C=US`, Thumbprint `A28356221F80483A8509067973B88770557C9300`
- **No conflation with Framework32:** The distinct 32-bit `Framework/v4.0.30319/csc.exe` hash (`9e1257ca87282caebce4a04894a51c594a0453b287cd199c0c8e8bb3b0d6a19f`) and the superseded V1–V6 hash (`46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`) are both explicitly rejected by `buildStageBBinariesR2` before spawning any compiler process.

## Narrow Delta from Stage B V6

1. **Active Compiler Pin** ([timing-r2-stage-b-runner.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/lib/timing-r2-stage-b-runner.mjs), `6fc716ef...`): updated `PINNED_CSC_SHA256` from `46809206...` to `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`. All compiler flags (`/nologo /target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`, `/deterministic` forbidden) and mismatch refusal checks remain unchanged.
2. **Regression & Mutation Coverage** ([timing-r2-stage-b-runner.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/test/timing-r2-stage-b-runner.test.mjs) `b3d0392b...`, [timing-r2-stage-b-integration.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs) `ebb1b09a...`): updated synthetic fixture compiler version metadata to `14.8.10001.0`, added explicit mismatch refusal assertions for both superseded `46809206...` and distinct Framework32 `9e1257ca...` hashes (preserving all existing assertions), and added targeted runtime mutation `R4M20_COMPILER_SHA256_MISMATCH_BYPASS` + packet mutation `PM8_REVERT_STALE_COMPILER_PIN`.
3. **Freshly Pinned V7 Closure**: exact 33-file inventory `65c1d1f32c837788f102d6c67513a11e2af61c18134cb1640a241e5fc4e47509` (`28` local ESM modules, `0` missing), exclusive run output directory `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v7-run-20261202/`, all host (`>= 2048 MiB` pre-phase / `>= 1536 MiB` during / `>= 4` CPUs), power, timing, accuracy, and cleanup gates unchanged.

## Deferred Scope

- Zero C# compilation, native execution, physical measurements, receipt activation, commits, or pushes.
- Stage B V7 build-and-freeze and Phases 1–3 isolated native validation require Codex review and fresh explicit owner authorization (plus adequate free host RAM above `2048 MiB` and AC power Online). Stage C remains separate, and **Stage 8 remains incomplete** (`29 passed, 9 failed, 4 inconclusive of 42`).
