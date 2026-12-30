# LP1 native observation-1 non-executable physical packet guide

2026-12-03 (Asia/Dhaka). **Status:** non-executable proposed packet (`executable=false`, `nativeExecutionAuthorized=false`, `attemptsAuthorized=0`, `nativeExecuted=false`, `physicalExecutionAuthorized=false`). **Stage 8: INCOMPLETE (`S8-M1` ACTIVE; `S8-M2`–`S8-M4` WAITING; latest complete full simulator accuracy remains `29 passed, 9 failed, 4 inconclusive of 42`).**

This guide accompanies `calibration/region-lab/lp1-native-observation-1.proposed.json`, prepared strictly source-only against the accepted 49-source LP1 native-engineering freeze (`calibration/region-lab/lp1-native-engineering.v3.proposed.json`) for Codex checkpoint review before any separate registration update or owner execution authorization.

---

## 1. Exact cryptographic identities and pins

| Artifact | Path | SHA-256 |
|---|---|---|
| **Proposed LP1 packet** (NEW, non-executable) | `calibration/region-lab/lp1-native-observation-1.proposed.json` | `2f82d2b647bc2b304b00d0325c908af1b7a6617cd9c70483789bfb010734428e` |
| **49-source inventory** (exact sorted closure) | Computed over 49 `sourcePins` in packet & manifest | `aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2` |
| **Accepted engineering freeze manifest** (unchanged) | `calibration/region-lab/lp1-native-engineering.v3.proposed.json` | `a3342ac33c013ce86487193ff4fdfb5e86b93b557a79d5621ad64d0a7a1be168` |
| **Independent engineering review decision** (unchanged) | `docs/audit/region-lab-calibration-2026-11-28/lp1-native-integration-20261203/independent-review-decision.json` | `8d08beb32c14aa09d3703cee4342debf4da3a390f22b5d88d9d3b52960fa5a2e` |
| **40-source baseline manifest** (unchanged) | `calibration/region-lab/lp1-engineering-source.v3.proposed.json` | `3f69fa9f5b2b81949a7c2079c5d0a83521f398ff93eb9abc3eb0899e2b4be45c` |
| **LP1 observation contract** (unchanged) | `calibration/region-lab/low-perturbation-observation.lp1.proposed.json` | `c1b51ef518629f3cd12beadc73e2022703139c35b847b00a1df15aa5de38e079` |
| **Pending registration** (unchanged, `attemptsAuthorized=0`) | `calibration/region-lab/lp1-native-registration.pending.json` | `a8fe7dbc743acdc7b56b291cfe4d9e5ff8c6c426e5e71f17c9bff20f3dfb611c` |
| **Frozen power-status helper binary** (reused unchanged) | `calibration/region-lab/native/timing-r2-win32-power-status.exe` | `f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94` |
| **Frozen helper C# source & build provenance** (unchanged) | `timing-r2-win32-power-status.cs` / `helper-build-provenance.json` | `c1dc900fefabe45f104e11a83f80bf118e0173e6d3d6ede9ad8159731ad91d36` / `62df029e1bf4155fb82ae45475292bdbe82a1c3bbb8bc2b69252ce5202f2ebfa` |
| **Frozen Broker V4 binary** (reused unchanged) | `calibration/region-lab/native/timing-r2-win32-job-broker-v4.exe` | `2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207` |
| **Frozen Broker V4 C# source & build provenance** (unchanged) | `timing-r2-win32-job-broker-v4.cs` / `broker-v4-build-provenance.json` | `636018e8440bd3e2d447da3454361528beb8db8b04d55fda5150926c86865ac8` / `aaf062b1f30b61efeb5c3d0f4ba6d1157bee09100da9c40cf40e185a43a2d461` |
| **Exclusive source-only verification audit** | `docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-packet-20261203/lp1-packet-verification.json` | `c0b2365114008bba8107b4a0b747512a097aa612ebbbb32bbef92def1586dd5b` |

All 49 frozen source pins (40 accepted baseline + 9 accepted native-integration files), 17 preserved historical pins, 2 frozen binaries/sources/build-provenance files, and the pending registration file remain byte-for-byte untouched. Zero placeholders appear in the packet.

---

## 2. Observed Windows x64 / Node runtime identity

Inspected strictly source-only (zero helper or broker launch):

| Field | Bound exact value |
|---|---|
| `platform` | `win32` |
| `arch` | `x64` |
| `node` | `v24.14.1` |
| `nodeExecutableSha256` | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` (`C:\Program Files\nodejs\node.exe`) |
| `osRelease` | `10.0.26300` |

Any change to the Node executable, Node version, OS release, platform, or architecture fails closed (`LP1_RUNTIME_CHANGED` / `LP1_WINDOWS_X64_REQUIRED`) before marker creation or native launch.

---

## 3. Reserved namespace and current state

| Role | Reserved path / identifier | Current state |
|---|---|---|
| `runId` | `lp1-native-observation-1` | Reserved in packet |
| `namespace.packet` | `calibration/region-lab/lp1-native-observation-1.proposed.json` | **Exists** (non-executable proposal; `executable=false`, `nativeExecutionAuthorized=false`, `attemptsAuthorized=0`) |
| `registration` | `calibration/region-lab/lp1-native-registration.pending.json` | **Pending unchanged** (`state: "pending-independent-packet-review-and-owner-authorization"`, `attemptsAuthorized: 0`) |
| `namespace.receipt` | `calibration/region-lab/approval.lp1-native-observation-1.json` | **Absent** (not created or activated) |
| `namespace.output` | `docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1` | **Absent** |
| `namespace.marker` | `docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1/execution-started.json` | **Absent** |

Prior consumed receipts and run directories (V7 native run, Part A v3 run 1, Part A v3 run 2) remain immutable and are never reused.

---

## 4. Attempt consumption, execution envelope, stop, cleanup, and evidence bounds

- **Scope:** 1 native broker session max (`--mode=power-status-v2`), up to 30 sequential real-helper calls on anchored offsets `0, 1000, …, 29000 ms` (`cadenceIntervalMs: 1000`). No shifted schedule, catch-up, extra arm, extra native queries (`extraNativeQueries: false`), Phases 2–3 (`phases2And3: false`), rebuild (`rebuild: false`), Part B 50 ms drain, or automatic retry (`automaticRetry: false`).
- **Timing & cleanup bounds:** `phaseWatchdogMs: 60000`, `sampleDeadlineMs: 5000`, `cleanupCutoffMs: 5000` (one earliest immutable cutoff after first teardown trigger; never restarted or extended by nested cleanup or persistence).
- **Host & power gates:** `minPreflightMiB: 2048` before native start, `minDuringMiB: 1536` during sampling, `minCpus: 4`, strict AC `Online`. Unknown or no-query power is classified as unobserved, never as proof of unplugging.
- **Attempt consumption semantics:**
  1. Non-native readiness checks (source/binary/runtime/receipt/host RAM/CPU checks before native start) consume **zero** attempts and exit without creating the output directory or marker.
  2. When eligible and separately authorized in the future, `claimLP1BrokerStart` rechecks host readiness and pinned hashes and atomically creates the exclusive `wx` `execution-started.json` marker **before the first broker spawn**.
  3. **Any** native start consumes the sole attempt, including a failed native preflight or startup/crash after marker creation. There is no free standalone native preflight and no second broker session.
  4. If later authorized, the owner may close Codex/unused applications and run `calibration/region-lab/run-authorized-lp1-native-observation.ps1` standalone on AC power; automation must never close owner apps or disable system services/security.
- **Stop conditions:** Stop after required owned cleanup on the first non-affirmative initial verification reply, sample/protocol/transport/power/host/capture fault, fixed-cadence overlap, watchdog expiry, or after 30 clean Online samples.
- **Capture & persistence bounds:**
  - Observer capture caps: `rawWireBytes: 1048576` (1 MiB cumulative in+out), `metadataRecords: 4096`, `serializedObservationBytes: 4194304` (4 MiB; bounded failure fallback still preserves bounded raw wire in `capture.json`), `rawSampleBytes: 16777216` (16 MiB).
  - Isolated post-cleanup persistence worker: `persistenceMs: 10000` timeout, allowlisted files `phase.json` (<= 24 MiB), `capture.json` (<= 2 MiB), `summary.json` (<= 64 KiB), `execution-started.json` (<= 64 KiB), `manifest.json` (<= 64 KiB), aggregate total `artifactTotalBytes: 33554432` (32 MiB).
- **Non-acceptance & interpretation rules:** A clean 30-sample run classifies as `INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES` and does **not** close `S8-M1`, pass Stage B, or accept simulator accuracy. `H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT` does not prove spontaneous rundown without termination. Missing `win32Error` remains `null` with provenance (`unavailable_in_frozen_broker_v4_wire`). Any unresolved ownership overrides clean-looking observation as `FAILED_UNRESOLVED_OWNERSHIP`.

---

## 5. Source-only verification results (`nativeExecuted=false`)

Verified using the retained explicitly non-native helper `docs/audit/stage8-antigravity-takeover/lp1-native-observation-1-packet-20261203/verify-lp1-packet.mjs` (audit output `lp1-packet-verification.json`, SHA-256 `c0b2365114008bba8107b4a0b747512a097aa612ebbbb32bbef92def1586dd5b`):

- **Positive production binding check (`requireReceipt: false`):** Passed (`verified: true`, `nativeExecuted: false`, `sourceCount: 49`, exact packet SHA-256 `2f82d2b6...`, exact inventory SHA-256 `aec963b1...`).
- **Fail-closed production check (`requireReceipt: true`):** Threw `LP1_REGISTRATION_PENDING` without calling `--run` or creating any output/marker.
- **Read-only CLI `--verify-engineering`:** Passed (`exitCode: 0`, `verified: true`, `sourceCount: 49`, `nativeExecuted: false`).
- **Targeted negative/mutation checks:** **30/30 passed** (`NM01`–`NM30`, isolated temp roots with throwing `transportFactory`, `transportSpawns: 0`, zero output dirs created) covering wrong packet path, wrong `format`/`runId`, `executable`/`nativeExecutionAuthorized`/`attemptsAuthorized` receipt flags, changed `bounds` (`maxSamples`, `cleanupCutoffMs`, `minPreflightMiB`, `rawWireBytes`), changed `namespace` (`output`, `receipt`), changed scope flags (`extraNativeQueries`, `phases2And3`, `rebuild`, `automaticRetry`), missing/extra source closure keys, inventory hash mismatch, on-disk source pin tamper, on-disk frozen binary tamper, on-disk build-provenance tamper, packet binary-binding tamper, runtime `node`/`nodeExecutableSha256`/`osRelease`/non-Windows-x64 mismatch, preserved history tamper, baseline manifest tamper, and contract tamper.
- **Existing LP1 test suites (read-only rerun, untouched):** **41/41 passed** (`20` original LP1 + `21` LP1 native integration tests).
- **Honest initial failures & fixes recorded during preparation:**
  1. Initial packet draft had 9 mistyped hashes for the 9 new LP1 files; `createLP1ProductionEngine().verify({ requireReceipt: false })` immediately caught it (`LP1_INVENTORY_HASH`). Corrected all 9 pins from `lp1-native-engineering.v3.proposed.json`; re-verification passed.
  2. Verification helper initially passed an absolute path to `--verify-engineering` (rejected by `safePath` with `LP1_PATH_INVALID`), checked two extra unreturned fields on `--verify-engineering`, and parsed default spec-reporter output instead of `--test-reporter=tap`. Fixed the helper cleanly without touching any frozen source; full verification then passed `30/30` negative cases and `41/41` LP1 tests.

---

## 6. Proposed owner authorization request template (**REQUEST TEMPLATE ONLY — NOT AUTHORIZATION**)

> **WARNING: This section is a proposed request template only. It is NOT an active registration, NOT an owner receipt, and does NOT authorize physical/native execution.** Registration update and owner authorization may only occur **after** independent Codex review of this exact packet and explicit owner approval.

```text
[PROPOSED OWNER AUTHORIZATION REQUEST TEMPLATE — NOT YET AUTHORIZED]

After independent Codex review accepts exact packet
calibration/region-lab/lp1-native-observation-1.proposed.json:

I explicitly authorize updating calibration/region-lab/lp1-native-registration.pending.json
to state "independently-reviewed" bound to this packet and activating one single-use owner
receipt at calibration/region-lab/approval.lp1-native-observation-1.json for AT MOST ONE
native LP1 Phase-1 diagnostic observation session (attemptsAuthorized: 1):

- Run ID: lp1-native-observation-1
- Packet: calibration/region-lab/lp1-native-observation-1.proposed.json
- Packet SHA-256: 2f82d2b647bc2b304b00d0325c908af1b7a6617cd9c70483789bfb010734428e
- 49-source inventory SHA-256: aec963b1c87d6c02e6c4e8422b208b2de7ade85d63a4db06d25b5eec08ea07b2
- Frozen helper SHA-256: f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94
- Frozen Broker V4 SHA-256: 2ccd7299a94bcba022c9eecbaeddb7ee2c22311cdaa8416195fea6e0339f0207
- Runtime: win32 / x64 / Node v24.14.1 (node.exe SHA-256 58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f) / OS 10.0.26300
- Reserved output: docs/audit/region-lab-calibration-2026-11-28/lp1-native-observation-1
- Reserved start marker: execution-started.json (wx before first broker spawn)
- Envelope: 1 session max, up to 30 sequential calls at 0..29000 ms (1000 ms cadence),
  60000 ms phase watchdog, 5000 ms sample deadline, 5000 ms immutable cleanup cutoff,
  >=2048 MiB preflight / >=1536 MiB during RAM, >=4 CPUs, strict AC Online.
- Forbidden: rebuild, Part B 50 ms drain, Phases 2-3, extra native queries, automatic retry,
  Stage B/Stage 8 acceptance claim, commit, or push.
```
