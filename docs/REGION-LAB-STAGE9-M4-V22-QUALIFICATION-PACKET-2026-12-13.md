# V22 controlled-extension acceptance remediation & inactive packet (`INV-01`)

Date: 2026-12-13 (Asia/Dhaka). **ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION (SOURCE-ONLY REMEDIATION & INACTIVE PACKET COMPLETE).**
Stage 8 COMPLETE (`productionCalibrated: false`, `1baef714...`); V20 screen1 (`50643b7d...`) preserved; consumed failed V21 run1 (`abe8ae5b...`, `13` files) preserved untouched; M4 ACTIVE; Stage 9 INCOMPLETE; receipt INACTIVE; `0` attempts consumed.

---

## 1. Exact Registration & Provenance

| Item | Verified Value / SHA-256 |
| --- | --- |
| Revision / Format | `S9_M4_ACCEPTANCE_V22` / `S9_M4_ACCEPTANCE_V22_PROPOSAL` |
| Run ID | `s9-m4-controlled-acceptance-v22-20261213-run1` |
| Inactive Packet (`acceptance-campaign.proposed.json`, `3,783,679` B) | `fc7a78233bec6001ee5ee2c551af24fe74fca3da6f09b15fbde291df0c41cda5` |
| Activation Plan (`activation-plan.proposed.json`) | `a2c3c8a28275c1201ea54f3278ff6daa56893e14251c574c1e1cc401bcd6d934` |
| Inactive Receipt (`approval.inactive.json`) | `ff2fa9ce7abd5b3db3f6bcc0cfe7fc03e192b882a5bf247f66c8b3e7d01c8a9f` |
| Live V2 Engine Binding (`modelSha256`) | `cd4227aa8b38d341cb55cbf3c1640915dccc6392c75d5bc74258fed4a3ba8e41` |
| Frozen Stage 8 Protocol | `1baef7141c80251dcfbb3cca6d9f6b4f877a0ccb99e4ec682d4fc5048fcfc0c0` |
| Qualified V20 Prerequisite Packet | `50643b7d7995e9fcf9b2d38360a94537dd61c7deb996bd3502b05d9350f651fb` |
| Preserved Failed V21 Packet (`13` files verified) | `abe8ae5b105c23a675498bf8e8dd79bd9dadcb2cc20ff8c56176f3441f52258f` |
| Pinned Native Shim (`WindowsWireShimV8Build2`, unchanged) | `e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f` |
| Pins / Closures | `51` pins; parent closure `28` (`acceptance-v22/cli.mjs`); child closure `20` (`19` deps `<= 32`, `childEngineIndependent: true`) |

Audit directory: `docs/audit/s9-m4-controlled-acceptance-v22-20261213/`.

---

## 2. Five Physical-Clock Fixes in Additive V22 (Zero Threshold Relaxation)

1. **High-capacity bounded precision wakeup (`precision-wakeup.mjs`):** Raises `maxRegistrations` from V18's `4,096` (which `pool-healthy-rep1` exhausted at `3.727 s` in V21 run1) to **`250,000`**, preserving `lookaheadMs: 20`, `maxFutureMs: 30,000`, `maxActive: 64`, `pollsPerWake: 25,000`, and `callbacksPerWake: 50,000`.
2. **Coalesced due-now `setImmediate` arming (`loopback-driver.mjs`):** Due-now (`first.at <= wallNow()`) internal `transfer()` hops drain without consuming `wakeup.at()` registrations, cutting both registration count (~5×) and loopback overhead (~0.5–1.0 ms).
3. **Physical-clock boundary projection (`lifecycle-projection.mjs`):** Accepts realistic non-early physical OS boundary wakeups (`0 <= t - expected <= 100 ms`) in physical mode while keeping exact `0 ms` tolerance (`t === expected`) in ideal-clock parity mode.
4. **Bounded async socket close drain (`loopback-driver.mjs`):** `stop()` and `force()` wait up to `500 ms` (5 ms poll, mirroring V20 `collector.mjs`) for async Node TCP socket `'close'` callbacks so `accounting().sockets === 0` deterministically.
5. **Per-cell raw-file `fsync` headroom & self-documenting fault reason (`contract.mjs`, `session.mjs`, `child.mjs`):** Adds `runSlackMs: 3,000` per cell (`35,000 ms <= 60,000 ms` V8 native shim cap; `490,000 ms` serial / `520,000 ms` campaign) and surfaces scheduler/provider/leak details in `fatal` control frames (`<= 96` chars).

All safety, host (`>= 2,048 MiB`, `>= 4` CPUs, AC online, `1000/2000 ms` gaps), generator (`<= 5 ms` p99 / `<= 50 ms` max), native Job (`256 MiB`/`32` proc), artifact (`16/256 MiB`), two-tier aggregate (`>= 1,000` floor for full tier), and lifecycle conservation/tolerance gates remain unchanged.

---

## 3. Offline Verification Evidence

- **Source, 25k-timer & parity suite (`source-tests.log`):** **14/14 passed** (`0` failed, `0` skipped), including:
  - `25,000+` mixed future (`5,200 > 4,096`) + due-now (`20,800`) transitions through real `createPrecisionWakeupV22` + `createPrecisionSchedulerV22` (`fatal: null`, registrations `< 10,000`), plus strict `WAKEUP_REGISTRATION_LIMIT` enforcement when overridden cap is exceeded.
  - Physical-clock boundary jitter (`+0.142/+0.318/+0.275 ms`) accepted in physical mode, rejected in ideal mode, and early (`-0.5 ms`) / stale (`+150 ms`) boundaries rejected.
  - Async socket `'close'` drain (`15 ms` delayed socket close drained to `sockets: 0` cleanly).
  - **14/14** exact `1e-8` ideal-clock parity against live V2 TypeScript engine + full 14-cell `1,500 ms` slow-I/O campaign + RAM dip + raw SHA-256 tamper rejections.
- **Deliberate source-fault suite (`faults.json`):** **14/14 detected** (`baselinePassed: true`, `repoBytesUnchanged: true`), explicitly including `FAULT-11_REGRESS_WAKEUP_CAP_TO_4096`, `FAULT-12_SKIP_WAKEUP_CAP_CHECK`, `FAULT-13_SKIP_BOUNDARY_LATE_CHECK`, and `FAULT-14_SKIP_SOCKET_DRAIN_WAIT`.
- **Packet verification & mutation suite (`packet-tests.log`):** **46/46 passed** (`42` mutated-packet rejections including `wakeupPolicy` regression to `4,096` and boundary tolerance relaxation).
- **Retention (`retention.json`):** `61` files, `90,351,070` B total (`94,442,747` B modeled envelope `< 256 MiB`), max file `6,373,141` B (`< 16 MiB`), max gaps `100 / 1,000 ms`, virtual elapsed `339.04 s`.
- **ESM syntax & PowerShell review-only:** **23/23** ESM checks passed (`syntax.json`). `Run-ControlledAcceptanceV22.ps1` passed review-only (`standalone-review-only.log`: `verified: true`, zero host query/activation/attempt).
- **Exact review (`exact-review.json`):** `verdict: ACCEPTED_FOR_SEPARATE_EXECUTION_AUTHORIZATION`; `approval.active.json`, `manual-invocation.json`, run directory, and attempt ledger are all absent.

---

## 4. Separate Exact Physical Execution Authorization (Required Before `INV-01` V22 Run)

A generic `"Proceed"` does **not** authorize activating or running V22. To authorize activating the single-use V22 receipt and handing off **one** standalone 14-cell V22 physical campaign, reply with this exact authorization statement:

> I authorize activation of the reviewed V22 controlled-extension acceptance receipt/registration and exactly one 14-cell physical campaign (`INV-01`) for packet `fc7a78233bec6001ee5ee2c551af24fe74fca3da6f09b15fbde291df0c41cda5`, run `s9-m4-controlled-acceptance-v22-20261213-run1`, using activation plan `a2c3c8a28275c1201ea54f3278ff6daa56893e14251c574c1e1cc401bcd6d934`. I approve the frozen V22 controlled-extension acceptance rules (`zero-fitting`, two-tier aggregate metrics, independent lifecycle checks with 100 ms physical boundary tolerance, V22 bounded wakeup limit 250,000, unchanged host/native/timing/safety limits). No native rebuild, automatic retry, gate relaxation, resumption, evidence splicing, or production-calibration claim. I understand the single attempt is consumed before embedded host checks, including if those checks fail.
