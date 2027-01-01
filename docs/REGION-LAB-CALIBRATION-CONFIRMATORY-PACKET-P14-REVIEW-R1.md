# Region Lab Confirmatory — Stage 4 Packet P14 Independent Review Report (R1)

**Date:** 2026-12-29  
**Packet ID:** `rl-sv-confirmatory-r1-p14`  
**Candidate:** `calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/`  
**Audit Directory:** `docs/audit/region-lab-calibration-confirmatory-exec-r1-p14/`  
**Supersedes:** Frozen blocked packet `rl-sv-confirmatory-r1-p12` (`a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c`, untouched and inactive)  
**Final Verdict:** **`READY_FOR_OWNER_REVIEW`** (`INACTIVE` — `authorized: false`, `attemptsAuthorized: 0`, `runs/` absent, `deployedToNativeDir: false`)

---

## 1. Executive Summary & Authorization State

Stage 4 promotes the verified Stage 2A R1.3.5 (`1eb746bf...`), Stage 2B Attempt #3 Windows OS qualification (`2213ed99...`; Pin Helper `10/10`, V6 Broker `25/25`), and Stage 3 live V2 producer smoke (`9f2e3005...`; `E-Q1..E-Q3` `3/3`, `PeakJobCommitBytes: 172,593,152 B = 164.60 MiB <= 192 MiB`) into an isolated `R1.4` candidate and fresh **INACTIVE** confirmatory execution packet `P14`.

- `liveOsEnforcement`: `VERIFIED_IN_DISPOSABLE_QUALIFICATION`
- `liveProducerCompatibility`: `VERIFIED_IN_DISPOSABLE_SMOKE`
- `authorization.authorized`: `false`
- `authorization.attemptsAuthorized`: `0`
- `authorization.authorizedPhysicalCaptures`: `0`
- `authorization.authorizedOfflinePredictions`: `0`
- `authorization.optionCStoragePolicyApproved`: `true`
- `authorization.automaticRetry`: `false`
- `runs/` directory: **absent**
- `calibration/region-lab/native/` deployment: **`false`** (clean)

No physical captures, prediction batches, receipt activations, native deployments, commits, or pushes were performed.

---

## 2. Exact Final SHA-256 Hashes

### Core Packet & Verification Artifacts (`docs/audit/region-lab-calibration-confirmatory-exec-r1-p14/`)

| File | SHA-256 |
|---|---|
| `packet.json` | `8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0` |
| `approval.confirmatory.json` | `efa894d81ef75099c73aad7edcbc8e2655af958ef736a6c243187bb318949c81` |
| `verification.json` | `652ea80f1a1e6b1a5b3613541c866676ef6d4bf0da08adfca3e232c3d8cede06` |
| `build-packet.mjs` | `2c7ccd6dd3f7f46588c59a3f3811980adb7589a7ba539bfdf3949988fd3e8ae2` |
| `run-confirmatory-live.mjs` | `312955c0d24cd1c75eeacfb064eaa80338e6387bbc9e5a37962198eb5e1d9184` |
| `run-stage4-verify.mjs` | `3175798d618e7ed76576eb12d917ab42a0485ce57d58830c6af9934192319147` |
| `stage4-promotion.test.mjs` | `9416d6cfb7928e1fa2df875de5549f041f03f300efc69766fe17dc73696e304b` |
| `mutation-check-stage4.mjs` | `2f1b011f26bbd1360c97edd14113138822d411c930dd3a643b88d33ca1459a6a` |
| `mutations-stage4.json` | `938a1f9f0a2a2baa93175981bbc37c52c0e3e3f20fe742fd63ccde923fd15d9a` |
| `confirmatory-r1.4.tap` | `67eb79ecf795a80ae783937698e56670c053c13889e3cb77db4b4798494fb525` |
| `watchdog-r1.4.tap` | `fa04f29c3e396ba11ecd48e04cd5fa484a9bdc2f5937aa6383557d8e6f321f58` |
| `stage2a-r1.4.tap` | `5b38494f6fcc78fd9c2a4ecd6340e9371f49add260488ea9688e29efcd34d9cc` |
| `stage4-promotion.tap` | `80346f9b38e3bc5f39ea155a6e7bd7812f6fd0c6245b7542762d845562df9139` |
| `fault-matrix.mjs` | `13300e81c7aad26e3e878d59b82f3e100ccc68949c1b2848ce85ca86296849f8` |
| `fixtures.mjs` | `15c40ffd78389d0d96ea5c600a7b2a3ff95854e56e30eaeeb5791a31c5fef7e9` |
| `verifier-gate.mjs` | `e06244c49b71d021626431344f4eb982c2664e731eed60b7293a5077106591a5` |
| `watchdog.test.mjs` | `bbcbdba0f55c768fe6d69b03df114db704925173ed78cc50f334a085a5bd0839` |
| `stage2a-windows-integration.test.mjs` | `16eb5b8e5ab37ac189486746450201a482c44090ae21ffc8cebbe14d91198da5` |

### Continuation Templates (all 6 inactive, `templateOnly: true`, `authorized: false`, `ownerApproved: false`)

| File | SHA-256 |
|---|---|
| `continuation.fit-1-to-fit-2.json` | `191abec2b9b7c14d467ade605f2dd1fcf5776c08c5d22992160c954657130c75` |
| `continuation.fit-2-to-heldout-1.json` | `58166516bbfb3a1479c7375f6b7204e2e934b6fac42a59cd368ec6c65aede289` |
| `continuation.heldout-1-to-heldout-2.json` | `d38ec6b2f4783f9c51edded2e011e8b68ee9a95336c8a4ef3f5b7613ae326afe` |
| `continuation.heldout-2-to-heldout-3.json` | `9ac123e65f6dfa66dfc2c105e73415f98cda9af90897602d6ccd0540f2a44750` |
| `continuation.heldout-3-to-offline.json` | `c8db23487209e7293d803996234314dc63cea17c868296a2b824b24783f698b4` |
| `continuation.offline-1-to-offline-2.json` | `f3919618a68a177d08307ca46312d0079924fdfcbf82a099a2035d88a2ef1459` |

### Candidate Files (`calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/`, 18 files)

| File | SHA-256 |
|---|---|
| `confirmatory.test.mjs` | `5b488d725559d856d8c67a9a31c6f03cb26834dc006cb46a266a4fd1a6b8230c` |
| `contract.mjs` | `61be234cff77fa7f7c21d33a6dcd89ed18e10e4db04766502ea77a6770b0e56e` |
| `engine-adapter.mjs` | `5d0b79981620f52662e7055e4ed906dd9db2b74cc8cbe384ad2ebba6199c3449` |
| `evaluator.mjs` | `8d139610dfc083f3df5a03b9231394f3aa7e69ca8acce12ff23b9d666f97b32d` |
| `live-broker-transport.mjs` | `ceccaa9f00eba5c2e99f206958eada96db9c71c49fd144e6aa9715d31a108d2b` |
| `live-pin-sync-transport.mjs` | `58a45d8fe8de704873f2f8c2c6983d55fd72dd71ac7ecbb14c16b5532ca59bee` |
| `parent-watchdog.mjs` | `7f8ad31b533da9882abb3e7b71842b28414dd9352c6cb6ada62349a17f690509` |
| `pin-sync-worker.mjs` | `a94fbda269d7a0d316422c77d5ec53415880c99b4d3d9889b5f3229345129d6c` |
| `planner.mjs` | `15c6cfe0facc5ac5246cfd72b6503a54cfb248dd84a666f4607c341216d82652` |
| `pooled-fit.mjs` | `ee72f3f28c277876ef4d2903b5df9f562647482fae7efca4ee66cd32f5f0571d` |
| `runner.mjs` | `4049b7e8d1ddef2d2c309f16b25b0defc6e01ddc6ec1e43a38407000c6197a8a` |
| `stage4-qualification-pins.mjs` | `69a30e17d7db75c4623fe0aeaf8bdf7992e50be0eae3dde68166af15d04b8f26` |
| `storage-store.mjs` | `8aa3129891de921a436ea3af8022ab80d141233ff98ea8a7535de4d3b8fbb972` |
| `v6-host-adapter.mjs` | `485952977ea98022cd45d9a101dd867269b2cc85ac2431d92c5c524e21e0dfda` |
| `windows-pin-provider.mjs` | `879f2d1ccbb13dbe2a322fb9d7c9fec7d7f6eb309f7500cbe2fec135c98eee72` |
| `windows-v6-broker-port.mjs` | `d3eb706fc2f914d8ec875d89aba461cc188d5d02be1395be773587fbbce63778` |
| `native/V6WatchdogBroker.cs` | `001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88` |
| `native/Win32CollectionPinHelper.cs` | `a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a` |

`packet.json` pins **43 distinct files** (`dupPins: 0`, `pinMismatches: 0`).

---

## 3. Verification Results (Unchanged Limits)

Executed sequentially via `node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-exec-r1-p14/run-stage4-verify.mjs` (`hostFreeMiBAtStart: 2821.9`, `--test-concurrency=1`, unchanged `180/30/120 s` limits):

| Check | Result | Parent Elapsed | TAP Duration | Limit | Status |
|---|---|---:|---:|---:|---|
| Module isolation (`r1.4/` runtime) | `15/15` checked, `0` violations | — | — | `0` violations | **PASS** |
| Syntax checks (`node --check`) | `26/26` pass | — | — | `30 s`/file | **PASS** |
| `confirmatory-47` | `47/47` pass (`0` fail/skip/cancel) | `120,256.235 ms` | `120,170.870 ms` | `180,000 ms` | **PASS** |
| `watchdog-24` | `24/24` pass (`0` fail/skip/cancel) | `54,998.450 ms` | `54,890.571 ms` | `180,000 ms` | **PASS** |
| `stage2a-24` | `24/24` pass (`0` fail/skip/cancel) | `50,545.497 ms` | `50,456.663 ms` | `180,000 ms` | **PASS** |
| `stage4-promotion` (`S4-01..S4-08`) | `8/8` pass (`0` fail/skip/cancel) | `1,702.469 ms` | `1,627.155 ms` | `180,000 ms` | **PASS** |
| `mutation-check-stage4` | `25/25 BEHAVIORAL` (`0` survivors, `0` non-behavioral) | baseline `1,787.4 ms` | — | `180 / 120 s` | **PASS** |
| `--verify-only` (`run-confirmatory-live.mjs`) | `43/43` pins, `6/6` inactive templates, `runsDirExists: false` | — | — | `30 s` | **PASS** |
| Preservation suite | `ok: true`, `failures: []` | — | — | exact match | **PASS** |

*Prior failure history retained honestly:*
- An earlier `run-stage4-verify.mjs` attempt under low host RAM (`744.2 MiB` free) timed out `confirmatory-47` at `180,034.86 ms` while passing every other check; a standalone streaming diagnostic at `663.1 MiB` free confirmed `47/47` pass in `205,207.87 ms` (no functional regression). Re-running with `2,821.9 MiB` free passed `confirmatory-47` in `120.3 s` (`59.7 s` headroom) under the unchanged `180 s` ceiling.
- An earlier `mutation-check-stage4.mjs` run killed `24/25` behaviorally and timed out `s4-pin-bridge-skip-exe-hash` because `S4-03` placed the default-hash file test before the fake-transport hash test; reordering `S4-02` and `S4-03` killed `25/25` behaviorally in `37 s` with zero real Worker spawns under mutation.

---

## 4. Independent Adversarial Review History

### Round 1 (`9f5aa38e-fdb1-4327-a209-2c53a8972847`) — `BLOCKED_DEFECT`
Identified 4 blocking runtime defects in `r1.4/` and 7 non-blocking cleanups in `exec-r1-p14/`:
1. **Blocking — Proof object hardening & missing pins:** `stage4-qualification-pins.mjs` now enforces `isPlainOwnObject` (`Object.prototype` or `null`), snapshots via `Object.getOwnPropertyDescriptor` (rejecting inherited, missing, and getter/setter descriptors with `0` getter invocations), and pins `stage2aR135VerificationSha256`, `qualifiedV6BrokerCsSha256`, and `qualifiedPinHelperCsSha256`.
2. **Blocking — WeakMap synthetic→live upgrade:** `parent-watchdog.mjs` and `storage-store.mjs` reject re-registering synthetic objects as live (`WATCHDOG_PORT_ALREADY_REGISTERED_SYNTHETIC`, `PIN_PROVIDER_ALREADY_REGISTERED_SYNTHETIC`), require `port.syntheticOnly === false` / `provider.syntheticTestOnly === false`, and `isWatchdogPortLiveQualified()` re-checks `port.syntheticOnly === false`.
3. **Blocking — Injected doubles & `lstatSync` safety:** `windows-v6-broker-port.mjs` and `windows-pin-provider.mjs` enforce `!st.isSymbolicLink() && st.isFile()` via `fs.lstatSync`, throw `LIVE_*_INJECTED_DOUBLE_FORBIDDEN` unless `allowInjectedDoublesForTestOnly === true`, and force `syntheticOnly: true` / `syntheticTestOnly: true` and `liveWin32Qualified: false` when injected doubles are used.
4. **Blocking — Broker handler parity:** Extracted shared `buildBrokerPortHandlers({ transport, bindingTargets, hashFile })` reused identically by both `createWindowsV6BrokerPort` and `createLiveQualifiedWindowsV6BrokerPort` (including `shutdownBroker` polling fallback without `waitForExit`).
5. **Non-blocking cleanups (all completed):** Deleted stray `watchdog-parent.test.mjs`; resolved `powerHelperExePath` to absolute Windows backslash path in `build-packet.mjs`; hardened `run-confirmatory-live.mjs` (strict `packetStatus`, full `qualificationPins` check, path-normalized dedup, root-escape check); replaced hardcoded `receiptAuthorized`/`attemptsAuthorized` literals in `run-stage4-verify.mjs` with `verifyOnlyOut` values; cleaned `createSyntheticProtectedPinFixture({ studyDir })` call in `S4-03`; expanded `stage4-promotion.test.mjs` to `S4-01..S4-08`; expanded `mutation-check-stage4.mjs` to `25` behavioral mutants.

### Round 2 (`86e88d62-13f5-4633-a9e7-93fdded9a9f6`) — **`READY_FOR_OWNER_REVIEW`**
Read-only adversarial re-review confirmed all 4 blocking fixes closed, all 7 non-blocking cleanups verified, `43/43` packet pins, `18/18` candidate hashes, `23/23` audit artifact hashes, `5/5` qualified native binaries on disk, frozen P12/Stage 2B/Stage 3 preservation, and zero new blocking defects.

*Non-blocking defense-in-depth observations noted by Round 2 reviewer:*
- `storage-store.mjs:1047, 1492` checks `collectionPinProvider.syntheticTestOnly !== true` / `=== true` rather than strict `=== false` (not exploitable through `createLiveQualifiedWindowsPinBridge`, since both provider and WeakMap metadata are frozen).
- `windows-pin-provider.mjs` keeps `invokeSync`/`acquireReadPin` duplicated between `createWindowsPinBridge` and `createLiveQualifiedWindowsPinBridge`.
- `run-confirmatory-live.mjs:48–54` checks all expected keys/values of `STAGE4_QUALIFICATION_PINS` without rejecting extra unexpected keys (mitigated by packet SHA-256 binding; current packet has exact 16 keys).
- Same-realm `Proxy` with `Object.prototype` could theoretically intercept `Object.getOwnPropertyDescriptor` (standard JS boundary).

---

## 5. Explicit Disclosures (Non-Blocking)

1. **Volatile Temp Artifact Paths:** Three qualified native binaries currently reside under `C:\Users\mubas\AppData\Local\Temp\...` (all verified present and hash-matched on disk at review time; `deployedToNativeDir: false`):
   - `V6WatchdogBroker.exe` (`97336b22d7e5fd7942c72acd51b5e9640daf7c627e8f7781e55fce818b3bfa0c`): `C:\Users\mubas\AppData\Local\Temp\sf-s2b-a3-broker-build-38334c91991b683d\V6WatchdogBroker.exe`
   - `Win32CollectionPinHelper.exe` (`c20fc0cbba33af73765d9ac60956215504cdf5463e617fd87e239f12a3b71065`): `C:\Users\mubas\AppData\Local\Temp\sf-s2b-a3-pin-build-cf4b0de78ae878db\Win32CollectionPinHelper.exe`
   - `stressforge-owned-host-v6.dll` (`dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a`): `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll`
   
   Staging/pinning these binaries into a persistent location is separate Stage 5 preparation; `calibration/region-lab/native/` must not be modified without explicit approval.
2. **Legacy `storageFeasibility.status` Text:** `packet.json` `storageFeasibility.status` preserves the unmodified frozen `storage-store.mjs` output string `OPTION_C_BOUND_PROVEN_PENDING_OWNER_SIGNOFF_AND_LIVE_WIRING` (and `optionCSignoffRequired: true`) to maintain `confirmatory-47` parity. Owner approval of Option C storage policy is explicitly recorded in `packet.authorization.optionCStoragePolicyApproved: true` and `approval.confirmatory.json`.
3. **Commit / `rho=0.80` Headroom Note:** Stage 3 `E-Q3` measured `PeakJobCommitBytes: 172,593,152 B` (`164.60 MiB <= 192 MiB`, `27.40 MiB` headroom) at `rho=0.20` with in-worker TypeScript transpilation; monitor `PeakJobCommitBytes` closely on `rho=0.80` captures during Stage 5.

---

## 6. Preservation Verification

| Artifact / Check | Expected | Verified |
|---|---|---|
| Frozen P12 `packet.json` | `a72af3d553243c064b41dea7a8466b3b65fdf798730f6a064f635497d3c53f0c` | **MATCH** (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` absent) |
| Stage 2A R1.3.5 `verification.json` | `1eb746bf46bad3924a5181aa7f19db9074bf19daa9b446e49884f1c10295b681` | **MATCH** |
| Stage 2B Attempt #3 `verification.json` | `2213ed9939718183281f507c28604add1862bf957e9a466dba4733638141a8d6` | **MATCH** |
| Stage 3 `verification.json` | `9f2e3005d3c9dbd125944e82ebf9dbfcd799cce9f610eb58aa155e46879253bf` | **MATCH** |
| Design R10 `design.json` | `d84e6ad18a89332e9885a51a86fea09bed28895a6c51a1dbaba243c725a9e23b` | **MATCH** |
| `OwnedHostTreeV6.cs` | `18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db` | **MATCH** |
| `r1.3.5` & `r1.4` `V6WatchdogBroker.cs` | `001486782d4660baac4caa4f6a4ab8eaad1eccb029d9c1d9cdb971c0474b6b88` | **MATCH** (unchanged) |
| `r1.3.5` & `r1.4` `Win32CollectionPinHelper.cs` | `a499385ac140919b626cf8ca2a3ea791548aadf8e491b5d919097df808734f8a` | **MATCH** (unchanged) |
| Qualified external V6 DLL | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` | **MATCH** |
| `calibration/region-lab/native/` | No `CollectionPinHelper` / `V6WatchdogBroker` | **CLEAN** |
| `service-variability-r2/binding.mjs` | `verified: true` | **MATCH** (`155/155` files) |
| Confirmatory `verify-design.mjs` | `27/27` checks, `45/45` invalid rejected | **MATCH** |
| Follow-up screen-r1 records | `912` records, `attempt.slot-3.json` absent | **MATCH** |

---

## 7. Next Step — Stage 5 Prep & Owner Authorization Template for Batch 1 (`fit-1`)

P14 is ready for owner review. Before running **any** live confirmatory batch, separately authorize:
1. *(Recommended)* Persistent hash-verified staging of the 3 qualified native binaries (moving copies out of `AppData\Local\Temp\...` without modifying `calibration/region-lab/native/` unless explicitly approved), and enabling Stage 5 dispatch inside a separately authorized runner.
2. Explicit single-batch authorization for `fit-1` only (zero automatic retries; `fit-2`, `heldout-1..3`, `offline-1..2` each require separate post-batch owner approval and continuation receipts):

```text
I authorize Stage 5 live execution of Batch 1 (fit-1 only) for Region Lab confirmatory packet
rl-sv-confirmatory-r1-p14 (packet.json SHA-256:
8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0,
verification.json SHA-256:
652ea80f1a1e6b1a5b3613541c866676ef6d4bf0da08adfca3e232c3d8cede06).

Scope: fit-1 only (4 fit captures, 1 attempt, automaticRetry: false).
Preserve all safety limits (192 MiB peak commit, 64 MiB cumulative cap, 16,384 B offline cap,
5,000 ms post-ack allowance, AC power, >= 2,048 MiB before / >= 1,536 MiB during RAM,
concurrency: 1), frozen P12, and Stage 8/9 evidence.
fit-2, heldout-1..3, and offline-1..2 remain unauthorized pending separate review and approval.
```
