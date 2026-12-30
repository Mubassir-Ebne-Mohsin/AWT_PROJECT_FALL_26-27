# Handoff: `timing-feasibility-r2` Stage A Implementation & Synthetic Verification

- **Date:** 2026-12-01
- **From:** Antigravity (sole Stage 8 implementation owner)
- **To:** Codex (checkpoint reviewer)
- **Owner authorization:** Stage A ONLY for exact R2 packet `5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b` (new source implementation and synthetic tests only; zero compilation, zero native execution, zero physical preflight/measurements, zero R1/V3/V4 or ledger edits).
- **Stage 8 status:** **INCOMPLETE.** Latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42` (separate from timing screening).

## New Stage A Artifacts (All Uncommitted; Zero Binaries Compiled)

| Artifact | SHA-256 |
|---|---|
| `calibration/region-lab/native/timing-r2-win32-power-status.cs` | `c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36` |
| `calibration/region-lab/native/timing-r2-win32-job-broker-v3.cs` | `cfbade5b7d7448ecf7436a15b14c0b33654dece0bbd840c9249ffedefc7f4723` |
| `calibration/region-lab/approval.timing-feasibility-r2.json` | `9debada6a56be5e2da523d8c4c5785a6efb5a0440426358344513d49c9a24a37` |
| `calibration/region-lab/timing-feasibility-r2.mjs` | `7b5aee0523a3c3e14f05f6cff2f0f90f6ff7b4f58428c68916b040f606c12a31` |
| `calibration/region-lab/lib/timing-r2-core.mjs` | `a64039db7879f7c468c9127b028fb0c054f053ba02bf13c2271e9ce61590d0fa` |
| `calibration/region-lab/lib/timing-r2-host-sampler.mjs` | `94c21df3fda366d252b8579adb7c4abab195593855de1d19551d15dcb7eac8fb` |
| `calibration/region-lab/lib/timing-r2-package-binding.mjs` | `8efdac784d189a5f0cc7cd72373c68fe7092510e03cea8aa9e5693c7576d38fc` |
| `calibration/region-lab/lib/timing-r2-harness.mjs` | `73e0aa544fa3b32c1474a1c485631c832173d173d5c49c22a8e43809cfe33d0e` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-20261201/run-stage-a-verification.mjs` | `5a1adf72d286985a26572b6110b9f7b61653c86c71069f21e758e2079b120c76` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-20261201/mutant-loader.mjs` | `af51df38f6c47eb5d5ee584b7232782e1370216eafbcd470e4b8398b805e3995` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-a-20261201/stage-a-verification.json` | `626402b62333ca78a3364aec722ce29afb4619a7e99e4e102740d23216a711f8` |
| Stage A 14-file source inventory SHA-256 (`timingSourcesStageAR2()`) | `dcccaefd4f5ad6dc2805b29b4cf6617dda2a0d41d970c74d1452e455746843cc` |

New zero-native test suites (included in the 14-file Stage A inventory):
- `calibration/region-lab/test/timing-r2-core-and-parser.test.mjs`
- `calibration/region-lab/test/timing-r2-host-sampler.test.mjs`
- `calibration/region-lab/test/timing-r2-package-binding.test.mjs`
- `calibration/region-lab/test/timing-r2-csharp-contract.test.mjs`

## Codex Engineering Requirements Addressed (`docs/CODEX-DIAGNOSIS-V2-R2-PROPOSAL-REVIEW-2026-12-01.md`)

1. **Explicit sub-phase clock domains & in-flight progress preservation:**
   - `timing-r2-host-sampler.mjs` defines `SUBPHASE_SEMANTICS_R2` and records `clockDomain` (`worker_monotonic_ms` / `parent_monotonic_ms`) on every sample and ledger record.
   - Renamed resume timestamp to `brokerResumeAckAt` with explicit documentation that it is the sampler-clock observation of broker resume acknowledgement, **not** a measured child API-start timestamp.
   - Emits `sample-start` immediately upon `perform()` entry and exposes `getInFlightSnapshot()` (recorded automatically inside `skipped-tick` on overlap) so incomplete/overlapping samples never recreate the missing-start gap seen in `screen1`.
2. **Non-circular helper-digest binding (zero post-build source edits or rebuilds):**
   - `timing-r2-win32-job-broker-v3.cs` requires `--mode=power-status-v2` (or `--mode=controlled-self-test-v2`) AND `--helper-sha256=<64-lowercase-hex>` on startup, echoes `brokerVersion: 3` and `pinnedHelperSha256` in `hello-ack`, resolves the fixed sibling path `timing-r2-win32-power-status.exe` strictly relative to the broker executable directory (never from CLI/stdin), and verifies live file SHA-256 via `SHA256.Create()` before every `CreateProcessW`. Both `.cs` sources compile ONCE and freeze cleanly in Stage B with zero circular dependency.
3. **Clarification of hello-anchored clock mapping:**
   - The `hello` handshake establishes the monotonic clock-coordinate mapping (`Stopwatch.GetTimestamp()` vs parent `performance.now()`); the immutable `5000 ms` cleanup cutoff is locked when cleanup begins (`set-cleanup-cutoff`) and covers all owned exits inside its `5000 ms` budget.
4. **Stage B exact validation packet prerequisite:**
   - Before requesting separate owner Stage B approval, a concrete Stage B validation packet must define exact sample counts/order, sequential AND dual-sampler coverage, cold/warm definitions, immutable deadlines, stopping rules, and an agreed sufficient-margin criterion (without presenting small-sample nearest-rank p99 as a precise tail estimate).

## Fresh Verification Summary (`stage-a-verification.json` `626402b6...`)

- **ESM syntax checks:** `9/9` new `.mjs` files pass `node --check`.
- **New R2 synthetic tests:** **`16/16` PASS** across 4 suites (zero native workloads).
- **Post-consumption compatible frozen R1/V4 suites:** **`53/53` PASS** across 4 suites; remaining 4 historical R1 suites assert pre-consumption deferred R1 receipt/absent R1 ledger and are preserved byte-for-byte untouched alongside the consumed R1 ledger.
- **Live deferred R2 CLI fail-closed checks:** Both `--preflight` and `--measure timing-r2-20261201-screen1` exit `2` with `TIMING_R2_PHYSICAL_NOT_AUTHORIZED`, `ledgerExists: false`, `attemptConsumed: false`, `allowed: false`.
- **In-memory runtime mutations (`mutant-loader.mjs`):** **`7/7` CAUGHT** (`M1` non-empty stderr on exit 0, `M2` lowercase/malformed token, `M3` unknown power after readable AC, `M4` Stage C single-flag auth bypass, `M5` R1 proposal reuse, `M6` V2 broker reuse, `M7` sub-phase monotonicity check disabled).
- **Initial failures & fixes recorded honestly:**
  1. `timing-r2-csharp-contract.test.mjs` initially scanned XML doc comments in `timing-r2-win32-power-status.cs`; updated to strip comments before scanning executable code.
  2. `timing-r2-harness.mjs` initially validated custom synthetic test `outputRoot` against repo `workspace` instead of `(root === repository ? workspace : root)`.
  3. Initial verification script replayed pre-consumption R1 deferred-receipt tests against the post-consumption on-disk R1 ledger; narrowed replay to the 4 post-consumption-compatible suites while verifying all `44/44` frozen V4 source/test pins byte-identical.
  4. `M4_STAGE_C_AUTH_BYPASS` caught a genuine single-flag boundary gap in `timing-r2-core-and-parser.test.mjs`; added isolated per-flag Stage C refusal assertions so all 7/7 mutants are caught.
- **Preservation & zero-build verification:** `stageBBinariesExist: false`, `r2LedgerExists: false`, `13/13` consumed `screen1` files verified, `44/44` frozen V4 inventory (`c857ca48...`) verified, frozen V2/V3 broker binaries (`3981d195...` / `04bee4e0...`), R1 ledger (`09f2c813...`), and R2 proposal (`5fd608ea...`) byte-identical.

## Next Step
Codex reviews this Stage A checkpoint (`626402b6...`, 14-file inventory `dcccaefd...`). After Codex acceptance, Antigravity will prepare the concrete Stage B build/isolated-native-validation packet for Codex review and separate explicit owner Stage B authorization.
