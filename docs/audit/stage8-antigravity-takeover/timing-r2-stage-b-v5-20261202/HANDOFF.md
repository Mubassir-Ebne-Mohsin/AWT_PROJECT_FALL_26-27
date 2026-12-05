# Stage B V5 Source-Only Handoff (Versioned Broker V4 + Real CLI Emergency Verifier)

- **Date:** 2026-12-02
- **Owner:** Antigravity (sole Stage 8 implementation owner)
- **Basis:** Accepted Option B design review [CODEX-R2-EMERGENCY-VERIFIER-DESIGN-REVIEW-2026-12-02.md](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/CODEX-R2-EMERGENCY-VERIFIER-DESIGN-REVIEW-2026-12-02.md) (`d75e46a4...`)
- **Scope:** Strictly **source-only** (`stageBCompilationExecuted: false`, `stageBNativeExecuted: false`, `stageCExecuted: false`, `attemptsAuthorized: 0`, `stage8Complete: false`). Zero compilation, zero native execution, zero measurements, zero receipt activation, zero commits/pushes.

## All 5 Binding Codex Design Review Requirements Implemented

1. **Checked conservative milliseconds-to-ticks conversion (`/ 1000.0`)**:
   - `TryConvertMsToTicksConservative(double ms, long frequency, out long ticks)` in `timing-r2-win32-job-broker-v4.cs` (`Math.Floor((ms * (double)frequency) / 1000.0)` with finite, `-1e15..1e15`, and `checked((long)raw)` overflow guards) and matching JS helper `convertMsToStopwatchTicksConservativeR2` in `timing-r2-win32-broker-client-v4.mjs`.
   - Zero `MaxCleanupMs * _freq` without `/ 1000.0` (verified by C# contract test, boundary/overflow unit test `V4-1`, and assertion mutation `R4M13_OMIT_MS_TO_TICKS_DIVIDE_BY_1000`).
2. **Acknowledged parent cutoff binding BEFORE Check 10a/10b channel destruction**:
   - Check 10a and Check 10b bind and require affirmative broker acknowledgement of `set-cleanup-cutoff` (`cutoffBoundByParent: true`, `brokerCutoffTicks`) before writing raw `>4096 B` or closing stdin for EOF, aborting fail-closed (`EMERGENCY_CUTOFF_BIND_FAILED`) without destroying the control channel if binding fails (`R4-3` subcase 6).
   - Broker-local 5000ms fallback (`cutoffBoundByParent: false`) is best-effort only for unexpected emergencies and is strictly rejected by `Win32JobBrokerClientV4.getVerifiedEmergencyJobProof`.
3. **Versioned Broker V4 bounded `10ms` descendant-drain polling loop**:
   - Documented explicitly as versioned new V4 behavior (`EmergencyPollSliceMs = 10`, clamped by `GetRemainingWaitMsLocked(EmergencyPollSliceMs)`) while kernel Job and Process handles remain open, rechecking `IsCutoffExpiredLocked()` before and after every `QueryJobPids` / `WaitForSingleObject` call, enforcing `<= 4096 B` UTF-8 framing with compact negative `PROOF_FRAME_TOO_LARGE` on overflow, and emitting `emergency-cleanup-proof` **before** `fatal:true` on `CONTROL_LINE_TOO_LARGE`/`INVALID_UTF8` (exit `1`) and before exit `0` on `STDIN_EOF` (`emitProof: false` on clean `shutdown`).
4. **Complete wire/identity/schema/parent-cutoff/exit-code validation**:
   - `Win32JobBrokerClientV4` enforces `protocolVersion === 5 && brokerVersion === 4 && emergencyCleanupProofSupported === true`, captures a write-once deep-frozen `emergency-cleanup-proof` before `fatal:true` (dropping post-fatal proofs and flagging duplicate replays), and checks exact OS broker exit code, `cutoffBoundByParent === true`, `brokerCutoffTicks`, `sessionId`, `trigger`, parent monotonic clock at both receipt and verify time, complete 1:1 `jobs[]` coverage (zero duplicates/missing/extra), strict R1a raw `Array.isArray(j.remainingPids)`, non-negative `assignedCount === 0`, `rootExited`, `descendantsChecked`, and handle identity (`V4-3`, `V4-4`, `V4-5`, mutations `R4M14`–`R4M17`).
5. **Real CLI default V4 client + real default emergency verifier + freshly pinned Stage B V5 packet**:
   - `timing-feasibility-r2-stage-b.mjs` defaults to `Win32JobBrokerClientV4` and `createBrokerV4EmergencyExitVerifierR2()` (zero `null` default, zero synthetic fallback).
   - `R3-1` exercises the **real CLI default verifier** (no `verifyOwnedEmergencyExit` override) over C#-exact raw Buffers (`10/10` Phase 3, `13` launches, `6` rejected RPCs), verified by mutation `R4M18_CLI_OMITS_DEFAULT_EMERGENCY_VERIFIER`.

## Changed & New Files (SHA-256)

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/native/timing-r2-win32-job-broker-v4.cs` (NEW) | `636018e8440bd3e2d447da3454361528beb8db8b04d55fda5150926c86865ac8` |
| `calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs` (NEW) | `f79bf82d9b58a964af502067a89d0e1b0cee001835dbb681cd4aa1064e2f586a` |
| `calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs` | `084d2996dd71f75784e457577f58c6d58cea4e14a4d35da3c5a6a3053f87f681` |
| `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` | `e69f9701162cb6654c7caee0a40140cea4279da3d403a466705674cb38b4cbbd` |
| `calibration/region-lab/lib/timing-r2-harness.mjs` | `17a2ae9eb01c2a5df95cbe590a4e1c77f397337f469ca63f1fb2a67c1852c48e` |
| `calibration/region-lab/timing-feasibility-r2-stage-b.mjs` | `356979a4949830dac88d2eba2e4887fcd9b6657ee754c57f8b04100147c4be73` |
| `calibration/region-lab/test/timing-r2-broker-v4-emergency-proof.test.mjs` (NEW) | `81190c1fcfc2a4ce707fb5857e61a0e0acc3e9aed1b0691e62d1b820fdca3645` |
| `calibration/region-lab/test/timing-r2-csharp-contract.test.mjs` | `e396505bc1cefea48ec8ed5fdbcf0c1f5b7458f16a113477e857388a10fafec3` |
| `calibration/region-lab/test/timing-r2-stage-b-integration.test.mjs` | `cb48e56313947f9b5f4fea559162c295c2e17c9be0d136455b1c9299b5768677` |
| `calibration/region-lab/timing-feasibility-r2-stage-b-v5.proposed.json` (NEW) | `78ec7084502ff1dabd8ac7fbc7cecb99f1b6f2291e47bdfa674e49dfdcf3cb34` |
| `docs/REGION-LAB-TIMING-R2-STAGE-B-V5-PROPOSAL.md` (NEW) | `5a977cfd27845f2459e0168dfbec0e738ba321512982c2819dcc9c199b37c73f` |
| `docs/audit/stage8-antigravity-takeover/timing-r2-stage-b-v5-20261202/stage-b-v5-verification.json` (NEW) | `ed6afd470d11a9d6a29ae9e923d72f129e481833f3921fdfca0134bc4758483c` |

## Verification Summary (`stage-b-v5-verification.json` `ed6afd47...`)

- **33-file Stage B V5 closure:** `383fc48ee26354f8e701bb4f6c09f3d3883922e8e43cbbc8a8d5a15ec6eb4b87` (`28` local ESM closure modules, `0` missing, `packetPinsMatchLive: true`).
- **Syntax checks:** `20/20` R2 `.mjs` files pass `node --check`.
- **Test suites:** `59/59` R2 synthetic tests (all `10` suites) + `53/53` compatible frozen R1/V4 tests = **`112/112` pass**.
- **Mutations:** `18/18` targeted runtime mutations (`R3M1`–`R4M18`, all caught via `AssertionError`, `exitStatus: 1`, `timedOut: false`) + `7/7` Stage B V5 packet mutations (`PM1`–`PM7`) = **`25/25` caught**.
- **Deferred CLI fail-closed checks:** Stage B V5 `--build-and-validate`, Stage C `--preflight`, Stage C `--measure` all exit `2`.
- **Initial failures recorded & fixed honestly:**
  1. `R3-1` Check 10a initially failed with `BROKER_UNEXPECTED_EXIT_CODE:0` because the synthetic transport emitted `fatal:true` synchronously into `Win32JobBrokerClientV3.triggerProtocolFault()`, invoking `child.stdin.destroy()` before `closeChild(1)` ran -> added `closing=true` guard in `createCSharpExactSyntheticBrokerTransport` matching C# `Environment.Exit(1)`.
  2. `R4-3` subcase 6 (rejected `setCleanupCutoff`) initially saw `observedReason: 'BROKER_NOT_EXITED'` because `makeCheck10FakeBrokerFactory.shutdown()` did not close an intact un-exited broker cleanly when the control channel was preserved -> updated `shutdown()` for intact `rejectCutoffBind` brokers while keeping already-exited emergency brokers strictly negative.
- **Preservation & isolation:** `0` Stage B binaries (`power-status.exe`, `job-broker-v3.exe`, `job-broker-v4.exe`), `0` R2 ledger, `13/13` `screen1` manifest + `report.json` (`076ab7ea...`), `44/44` frozen V4 pins (`c857ca48...`), and all `20/20` preserved artifacts intact (including Broker V3 C# `cfbade5b...`, helper C# `c1dc900f...`, accepted R1a V3 client `1a6974e5...`, V3 wire test `8e2d8bc2...`, design doc `ad91354b...`, Stage B V1–V4 packets & V4 audit `093ea010...`, deferred receipt `9debada6...`, frozen V1/V2 binaries, R1 ledger).

## Next Step & Remaining Limitations

- Return this source-only Stage B V5 checkpoint to **Codex** for full source + packet review before requesting separate explicit owner Stage B compilation and isolated native validation authorization.
- Ungraceful external broker kills before proof emission remain honestly unresolved/inconclusive (`EMERGENCY_PROOF_FRAME_MISSING`).
- Native Windows compilation and execution of Broker V4 remain mandatory after separate owner authorization. Stage C physical 9-cell measurements remain future work, and **Stage 8 remains incomplete** (latest full reported simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).
