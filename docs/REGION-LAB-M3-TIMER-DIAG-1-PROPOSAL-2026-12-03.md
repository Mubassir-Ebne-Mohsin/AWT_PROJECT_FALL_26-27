# M3 Timer-Resolution & High-Res Waitable-Timer Micro-Diagnostic Proposal (`m3-timer-diag-1`) — 2026-12-03

**Status:** Non-executable source-only proposal (`compiledBinaries: false`, `nativeExecuted: false`, `receiptActivated: false`, `attemptsAuthorized: 0`).  
**Scope:** Strictly a ~5-second read-only Windows timer-resolution query + process-scoped `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION` wakeup benchmark comparing stock Node `setTimeout` against C# high-res waitable-timer pipe wakeups. **Zero R2 workload, zero R2 ledger touch, zero global Windows timer/power setting changes (`timeBeginPeriod` / `NtSetTimerResolution` / `powercfg` statically forbidden).**

---

## 1. Exact Proposal Identities

| Item | Path / Value |
|---|---|
| Packet | `calibration/region-lab/m3-timer-diag-1.proposed.json` (`478a45070a8eb08a926484f79de680f7460123aef9d0da1e110d0d641a8c6cb0`) |
| 5-file additive inventory | `aa36710a9ab29321bd5604a14cba13a83485b1d48c0f168ff9eefd8ae6cd192d` |
| C# 5 helper source | `calibration/region-lab/native/timing-r2-win32-timer-diag-v1.cs` |
| Node runner/verifier lib | `calibration/region-lab/lib/timing-r2-m3-timer-diag-v1.mjs` |
| CLI entry | `calibration/region-lab/timing-feasibility-r2-m3-timer-diag-v1.mjs` |
| PowerShell launcher | `calibration/region-lab/run-authorized-m3-timer-diag-v1.ps1` |
| Synthetic test suite | `calibration/region-lab/test/timing-r2-m3-timer-diag-v1.test.mjs` |
| Compiler pin | Framework64 `csc.exe` (`eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`, `/target:exe /platform:x64 /optimize+ /warnaserror+ /debug-`, no `/deterministic`) |
| Verification audit | `docs/audit/region-lab-calibration-2026-11-28/m3-timer-diag-1-20261203/timer-diag-v1-verification.json` (`bb689299...`) |
| Independent review decision | `docs/audit/region-lab-calibration-2026-11-28/m3-timer-diag-1-20261203/independent-review-decision.json` (`ACCEPTED`, isolated read-only subagent `4b50303f...`, `notCodexReview: true`) |
| Prospective receipt (ABSENT) | `calibration/region-lab/approval.m3-timer-diag-1.json` |
| Prospective output (ABSENT) | `docs/audit/region-lab-calibration-2026-11-28/m3-timer-diag-1/` |

---

## 2. Three Measurement Arms (~5 s Total When Authorized)

1. **Arm A (`node_setTimeout_baseline`):** Runs a deterministic 200-target non-integer Poisson-like schedule (seed `9209`, 80 RPS, gaps clamped `[1.5, 30.0] ms`, ~2.2 s span) using stock Node `setTimeout` + `DeadlineTimers`-equivalent early-fire rearm, recording wakeup lateness (`p50`/`p95`/`p99`/`max`), `rearmCount`, and parent `ELU %`.
2. **Arm B (`win32_query_and_self_test`):** Queries read-only `NtQueryTimerResolution` + `GetSystemTimeAdjustment` BEFORE and AFTER a 200-sample in-process `CreateWaitableTimerExW(..., CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, ...)` self-test, verifying `after.curRes100ns === before.curRes100ns` (proving zero global timer mutation).
3. **Arm C (`high_res_waitable_timer_pipe_to_node`):** Runs the exact same 200-target schedule in the C# helper (`--pipe-ticks`), warming `Console.Out` with `READY` before `ANCHOR` and writing one compact line per wake so Node measures end-to-end helper-to-Node `libuv` IOCP pipe wakeup lateness (`min`/`p50`/`p95`/`p99`/`max`), pipe delivery delta, parent `ELU %`, and `globalTimerResUnchanged`. `timer-diag-summary.json` is always persisted even if `highResTimerSupported === false` or ambient `globalTimerResUnchanged === false`.

### Decision Rule
- `HIGH_RES_PIPE_PACER_VIABLE`: `highResTimerSupported === true`, `globalTimerResUnchanged === true` (Arms B & C), end-to-end pipe wakeup **`min >= -0.5 ms`** (no negative `ANCHOR` skew), **`p99 <= 2.0 ms`**, **`max <= 10.0 ms`**, and Node **`ELU <= 10.0%`**.
- Otherwise fails closed to `HIGH_RES_PIPE_PACER_INSUFFICIENT_MARGIN` or `HIGH_RES_TIMER_UNAVAILABLE_OR_UNSAFE`.

---

## 3. Non-Native Verification Summary
- `3/3` ESM `--check`, PowerShell parser (`PS_PARSE_OK`), and `run-authorized-m3-timer-diag-v1.ps1 -VerifyPacket` PASS (`nativeExecuted: false`).
- `7/7` synthetic tests (`TD-1`–`TD-7`) PASS; `6/6` targeted mutations (`TDM1`–`TDM6`) caught (`restoredExactBytes: true`).
- Live `--build-and-run` fails closed (`TIMER_DIAG_RECEIPT_MISSING`); live receipt, `.exe`, and output dir remain **ABSENT**.
- All 7 preserved M3 V2 / Stage B V8 / consumed R2 ledger / activated V2 receipt pins verified untouched.
- Fresh-context isolated read-only subagent review (`4b50303f...`, `notCodexReview: true`) returned **`ACCEPTED`** after verifying all 2 P2 + P3 hardening fixes, `7/7` tests, `--verify-packet`, C# 5 `/warnaserror+` cleanliness, and exact hashes.

---

## 4. Prospective Owner Authorization Template — NOT YET AUTHORIZED

If the owner explicitly approves running this one-shot ~5-second micro-diagnostic:

> “I explicitly authorize activating the single-use micro-diagnostic receipt `calibration/region-lab/approval.m3-timer-diag-1.json` and running one build-and-run of `m3-timer-diag-1` pinned to packet `478a45070a8eb08a926484f79de680f7460123aef9d0da1e110d0d641a8c6cb0` (inventory `aa36710a9ab29321bd5604a14cba13a83485b1d48c0f168ff9eefd8ae6cd192d`, no global Windows timer/power changes, no R2 workload, no R2 ledger touch, no automatic retry, no commit/push).”
