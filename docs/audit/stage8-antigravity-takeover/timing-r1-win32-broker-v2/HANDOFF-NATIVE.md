# Owner-Approved V4 Win32 Job-Object Broker V2 Compilation, Binary Freeze & Isolated Native Containment Handoff

- **Date:** 2026-11-30
- **Owner authorization:** Explicit owner approval for exact V4 containment packet `calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json` (`SHA-256: 4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3`) — **compilation, binary freeze, and isolated controlled native containment tests only**.
- **Repository HEAD:** `f22701d` (local/uncommitted; no commit/push).
- **V4 harness integration / physical 9-cell timing screen:** **NOT integrated / NOT executed / NOT authorized** (`approval.timing-feasibility-r1.json` remains `deferred_pending_separate_authorization`, `attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Stage 8 status:** **INCOMPLETE**.

---

## 1. Submitted Files & Exact SHA-256 Hashes

| Artifact | Path | SHA-256 |
|---|---|---|
| V4 approval receipt (compilation + freeze + isolated native tests only) | `calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json` | `c5a8cb1605a04fa6f682b17c99e9d21f32b66776caeb29ae6111f7cebaf24777` |
| Unmodified reviewed C# 5 broker V2 source | `calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs` | `145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8` |
| Single-build frozen x64 V2 broker binary (`42,496` B) | `calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe` | `3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f` |
| Exclusive single-build provenance JSON | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/broker-v2-build-provenance.json` | `ae5ab963ab49461b35532913b132df9cf7899208ed1a7fde44e242b38b0f91c0` |
| Single-build compiler script (refuses silent rebuilds) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/build-win32-broker-v2.cjs` | `a96c2d89faf9ac581fc55d5104618791b920c622da5d28b1f61d11bd4c6c2c0a` |
| Node parent V2 adapter (with frozen binary hash pinned) | `calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs` | `324ac41dc1625bc7546b327e0e64213020b6b521fbe684ec3353acc7a5fbe233` |
| Synthetic regression suite (18 tests, updated for frozen V2 hash) | `calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs` | `18d19e58dedf27de27eb7295c009341e8d6a7211f8471ee7656087ee49f22ac5` |
| Isolated controlled native V2 containment test suite (8 tests) | `calibration/region-lab/test/timing-r1-win32-broker-v2-native.test.mjs` | `c95afff2518f21296eb40d6f09e651b0d6ad33590215f1e0dbc8448e787caf2e` |
| Exclusive native verification runner | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/run-win32-broker-v2-native-checks.cjs` | `e6c470d256b448960e667760107e1c0ba059d35040254f4abb72daa9c61d5c05` |
| Immutable native verification audit (`{ flag: 'wx' }`) | `docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-native-checks.json` | `f650c91951fc9f3e927fc7da1babeb2488d06004618d153a34d2a789f111cc97` |

---

## 2. Single-Build Provenance (Zero Rebuilds)

- **Compiler:** `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`4.8.9221.0` for C# 5, SHA-256 `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`).
- **Args:** `["/nologo","/target:exe","/platform:x64","/optimize+","/warnaserror+","/debug-","/out:calibration\\region-lab\\native\\timing-r1-win32-job-broker-v2.exe","calibration\\region-lab\\native\\timing-r1-win32-job-broker-v2.cs"]`.
- **Result:** Compiled cleanly ONCE on the first attempt (`exitCode: 0`, `stdout: ""`, `stderr: ""`, `42,496` bytes, frozen SHA-256 `3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f`). `build-win32-broker-v2.cjs` refuses silent rebuilds if the binary or provenance file exists.

---

## 3. Isolated Controlled Native V2 Containment Results (`8/8` Native + `18/18` Synthetic Pass)

Executed in standard sandbox via `node docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/run-win32-broker-v2-native-checks.cjs` (`exitCode: 0`):

1. **V4 provenance freeze, receipt guard, V3 receipt refusal, and binary/source tamper refusal** — PASS.
2. **`--mode=power-query` isolation & real approved `POWER_COMMAND` via 2-phase `launch (suspended) -> register -> resume`** — PASS (`test_slow_exit_for_cutoff`, all `test_*` profiles, `simulateAssignFailure`, and arbitrary `executable` refused; real AC power status returned under Win32 Job containment with `0` remaining PIDs).
3. **Real native Finding 1 (delayed 250ms & rejected `onPreResume`)** — PASS (real `test_spawn_grandchild_and_exit_root` stayed `CREATE_SUSPENDED` throughout 250ms delay with zero stdout/grandchild side effects; rejected registration rolled back with verified `0` live PIDs and zero `job-exited`; delayed valid registration ran child strictly after explicit `resume`; double-`resume` refused).
4. **Real native Finding 2 (`simulateAssignFailure` verified rollback & broker-crash negative rollback fail-closed)** — PASS (`simulateAssignFailure: true` verified `0` live PIDs; broker death during `onPreResume` reported `rolledBack: false, verified: false`, preserved unresolved ownership, post-crash `shutdown()` returned `ok: false, inBudgetVerified: false`, and kernel `KILL_ON_JOB_CLOSE` left `0` live OS PIDs).
5. **Real native Finding 3 (near-cutoff & in-budget multi-job `cap=2` slow-exit shutdown clamping + repeat historical proof)** — PASS (two concurrent real 10s `test_slow_exit_for_cutoff` jobs enforced `BROKER_INFLIGHT_JOB_CAP` on 3rd launch; in-budget `shutdown()` verified both dead with `inBudgetVerified: true` and repeat `shutdown()` returned frozen historical proof with `inBudgetVerified: false, historicalInBudgetVerified: true`; expired multi-job `shutdown()` completed well under `< 1500ms`, reported `inBudgetVerified: false, expiredBeforeShutdown: true`, and killed both 10s PowerShell processes).
6. **Real native Finding 4 (immediate byte-4097 stdin rejection without newline/EOF + live grandchild cleanup)** — PASS (writing 4097 bytes with NO `\n` and WITHOUT closing stdin caused immediate `{"ok":false,"reason":"CONTROL_LINE_TOO_LARGE","fatal":true}`, broker exit code `1`, and immediate termination of the live surviving grandchild PID).
7. **Real native grandchild survival + `QueryInformationJobObject` + `TerminateJobObject` + Win32 no-breakaway (`ERROR_ACCESS_DENIED = 5`)** — PASS.
8. **Real forced Node `worker.terminate()` survival + real stdin EOF `KILL_ON_JOB_CLOSE` + handle-inheritance isolation + immutable hello-anchored `Stopwatch` deadline** — PASS (including direct raw post-cutoff `launch`, `resume`, `terminate`, `verify` all refused by broker with `CLEANUP_ALREADY_EXPIRED`, and post-EOF `shutdown()` returning `ok: false, inBudgetVerified: false`).

---

## 4. Fault Checks, Lint, Preservation, Cleanup & Retained Initial Failures

- **Deliberate assertion-based fault checks (`7/7` CAUGHT with `AssertionError`):** frozen V2 binary hash check removed, frozen V2 source hash check removed, V4 `proposalSha256` receipt check removed, Finding 1 suspended gate removed, Finding 2 rollback proof fabricated, shutdown early-return `inBudgetVerified: !this.protocolFault` restored, and Finding 4 4096-byte unterminated receive cap disabled.
- **Syntax & scoped ESLint:** `node --check` exit `0` + ESLint `0` errors / `0` warnings across all 3 `.mjs` files.
- **Preservation (byte-for-byte SHA-256 verified):** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidates, `9` V1, `9` V2, `10` V3 harness, `3` V2-proposal, `3` V3-proposal, **all `10` frozen V3 broker files** (including frozen V3 binary `04bee4e0...`), AND `5` unchanged V4/prior-audit files (`4f616fd8...`, `86f7269b...`, `145b476f...`, `987f947d...`, `b782a51f...`) untouched.
- **Process cleanup verification:** Post-run `Get-Process` confirmed `0` lingering `timing-r1-win32-job-broker*` processes and `0` leftover PowerShell test child/grandchild processes.
- **Retained initial test-only failures fixed (zero changes to frozen binary or C# source):**
  1. Test 8A asserted `clean.ok === true` instead of `ParentContainmentCoordinatorV3.terminateAndVerifyAll()`'s actual field `clean.cleanupComplete === true` (which was already `true` with `unresolvedScopeIds: []`). Fixed assertion to check `clean.cleanupComplete === true` and `clean.timedOut === false`.
  2. Fault #3 (`V4 approval receipt proposalSha256 check removed`) revealed native Test 1 tested `v3Receipt` (which also lacks `brokerV2EngineeringApproved: true`) without testing `{ ...v4Receipt, proposalSha256: '0'.repeat(64) }`; added that exact assertion to native Test 1 and confirmed Fault #3 caught with `AssertionError`.

---

## 5. Honest Boundaries & Next Step

- These isolated native tests verify **real Windows OS execution of the V4 7-command pre-resume protocol, fail-closed rollback, shared remaining-budget clamping, immediate 4096-byte framing rejection, shutdown proof separation, and all Win32 Job-Object guarantees** on the frozen V2 binary (`3981d195...`).
- They do **NOT** integrate V4 into the timing harness yet, do **NOT** run the 9-cell physical timing screen, do **NOT** prove host timer feasibility (`<= 5 ms` p99 / `<= 50 ms` max), and do **NOT** complete Stage 8.
- **Next step:** Codex independent review of the frozen V2 broker build provenance, adapter, and isolated native containment evidence, before any V4 harness integration or separate owner authorization for the 9-cell physical timing screen.
