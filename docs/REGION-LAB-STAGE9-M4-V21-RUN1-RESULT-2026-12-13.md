# V21 controlled-extension acceptance (`INV-01`) run1 saved-evidence review — CONSUMED: FAILED_OR_INCOMPLETE

2026-12-13, Asia/Dhaka. **Verdict: `FAILED_OR_INCOMPLETE_ATTEMPT_CONSUMED` (`0/14` cells passed).**
Packet `abe8ae5b105c23a675498bf8e8dd79bd9dadcb2cc20ff8c56176f3441f52258f`, active receipt `7c0a4984589f50dbf830381fd5d5ea6ef90030a78f9bd39ee8cd329399b1df6a`, run `s9-m4-controlled-acceptance-v21-20261213-run1`.
Attempt `1/1` consumed (`manualInvocations: 1`); no retry performed; all failed evidence preserved untouched and inventoried in `docs/audit/s9-m4-v21-run1-result-20261213/artifact-inventory.json` (`13` files hashed).
Stage 8 COMPLETE (`productionCalibrated: false`); V20 screen1 (`50643b7d...`) preserved; M4 ACTIVE; Stage 9 INCOMPLETE.

---

## 1. Saved Evidence & Containment Verification

- **Lineage & integrity:** All `49` packet pins, `10/10` run manifest hashes (`artifacts.json`), `7` monitoring writes, active receipt, and manual invocation marker verified cleanly. Strict full verifier (`verifyPhysicalAcceptanceRunV21`) explicitly rejects the incomplete run (`ACCEPTANCE_MANIFEST_MISSING:cell-0-raw.json`).
- **Host eligibility (NOT a RAM/CPU/AC blocker):**
  - `73` resource samples: **minimum available RAM `2,674.85 MiB`** (`+626.85 MiB` above unchanged `2,048 MiB` gate), `12` logical CPUs.
  - `6` power samples: **100% `Online`**.
  - Total host elapsed time: `4,934.73 ms` (fail-fast stopped immediately after cell 0).
- **Native Windows Job Object containment & cleanup (`100% clean`):**
  - Cell 0 (`pool-healthy-rep1`, PID `14196`) passed `hello` -> `acquiring` -> `acquired` -> `capturing` -> `14` heartbeats -> `fatal`, then native `terminate` + verified empty Job snapshot (`activeProcesses: 0`, `rootExited: true`, `pendingLaunches: 0`, `pendingCommands: 0`) -> `closeChannels` -> `release` -> `bye` -> shim exit `0` (`processJoin.joined: true`, `proof.verified: true`, zero stderr, zero leaked processes).

---

## 2. Exact Root Cause (Verified from Saved Timestamps & Source)

- **Observed failure:** Cell 0 (`pool-healthy-rep1`) emitted `capturing` at `1757.598 ms` and `fatal` (`CHILD_LOOPBACK_CLOSURE_UNVERIFIED`) at `5484.9125 ms` — **`3,727.31 ms` (`3.727 s`)** into the `22 s` workload.
- **Exact mechanism:**
  1. `calibration/region-lab/acceptance-v21/loopback-driver.mjs` (`createPhysicalPrecisionSchedulerV21`) wrapped frozen `precision-wakeup-v18.mjs`, whose hard constant `PRECISION_LIMITS_V18.maxRegistrations` is **`4,096`** (sized for V18's `2,000`-request HTTP test, which only schedules 2 wakeups per request).
  2. In `pool-healthy` (`100 RPS`), each root schedules ~10–11 internal reference timer/transfer transitions (`transfer()`, `appMs`, `pool.acquire`, `db.submit`, `release`, deadline cancel), causing `createPrecisionSchedulerV21.arm()` to cancel and re-register `wakeup.at(...)` at **~1,100 registrations/sec** (`4,096 / 1,100 ≈ 3.72 s` — matching the observed `3.727 s` to the millisecond).
  3. At registration `4,097`, `precision-wakeup-v18.mjs` threw `WAKEUP_REGISTRATION_LIMIT` -> `createPrecisionSchedulerV21.pump()` latched fatal & invoked `onFatal` -> `collectRootsV21` aborted capture early AND `createLoopbackProviderV21` recorded `CLOCK:WAKEUP_REGISTRATION_LIMIT` in `providerSession.faults()` -> `child.mjs` rejected `providerSession.faults().length > 0` with `CHILD_LOOPBACK_CLOSURE_UNVERIFIED`.
- **Why offline V21 tests did not hit this:** Offline `acceptance-v21.test.mjs` exercised `createPrecisionSchedulerV21` only with a small 3-task unit test and ran the 14-cell campaign through `createManualRuntime()` rather than running a `>= 25,000`-transition stress test through `createPhysicalPrecisionSchedulerV21` / `precision-wakeup`.

---

## 3. Recommended Next Task (Source-Only Remediation — Additive `V22`)

1. Create additive `calibration/region-lab/acceptance-v22/` (preserving frozen Stage 8, V18, V19, V20, and consumed V21 sources/evidence untouched):
   - Add an additive high-capacity bounded precision wakeup (`maxRegistrations: 250000`, `lookaheadMs: 20`, `maxFutureMs: 30000`, `maxActive: 64`, `pollsPerWake: 25000`, `callbacksPerWake: 50000`) AND optimize `arm()` in `loopback-driver.mjs` so due-now (`first.at <= wallNow()`) jobs drain directly via `setImmediate` without churning timer registrations.
   - Surface the exact `providerSession.faults()` string inside `child.mjs`'s `fatal` reason for immediate self-documenting diagnostics.
   - Add a **dedicated offline regression test** driving `createPrecisionSchedulerV22` with `25,000+` real-style `arm()` transitions through the V22 wakeup driver (proving `> 4,096` transitions succeed cleanly while exceeding the hard `250,000` ceiling still throws `WAKEUP_REGISTRATION_LIMIT`) AND a fast real-clock loopback sanity check (injecting fake `setTimeout`/`setImmediate` with `> 10,000` registrations) + full 14-cell `1e-8` parity + 12 deliberate source-fault checks.
2. Package and exact-review a fresh **inactive** V22 packet (`s9-m4-controlled-acceptance-v22-20261213-run1`) pinning the preserved V21 failed-run inventory, with `receiptActivated: false` and `0` attempts consumed, ready for separate exact owner physical authorization.
3. Preserve all safety, host (`>= 2,048 MiB`, `>= 4` CPUs, AC online, `1000/2000 ms` gaps), generator (`<= 5 ms` p99 / `<= 50 ms` max), native Job (`256 MiB`/`32` proc), and accuracy/lifecycle gates unchanged.

No source, threshold, native, OS, activation, commit, or push changes occurred in this review task. Audit: `docs/audit/s9-m4-v21-run1-result-20261213/result-verification.json`. Claim released.
