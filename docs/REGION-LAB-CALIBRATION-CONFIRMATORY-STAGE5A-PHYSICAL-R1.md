# Region Lab Confirmatory — Stage 5A Live Physical Batch Runner Report (R1, Offline-Verified, Inactive)

**Date:** 2026-12-29  
**Directory:** `docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1/`  
**Bound Packet:** `rl-sv-confirmatory-r1-p14` (`packet.json` SHA-256 `8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0`, **INACTIVE**)  
**Staged Binaries Manifest:** `C:\Users\mubas\stressforge-stage5-bin\staged-manifest.json` (`f643836a64d0ec59c83002aafba0648ccd633d065cd9f6110f1dd738507aa173`)  
**Final Verdict:** **`READY_FOR_OWNER_REVIEW`** (`PASS_STAGE5A_PHYSICAL_OFFLINE_VERIFIED` — `authorized: false`, `attemptsAuthorized: 0`, `runs/` absent, `calibration/region-lab/native/` clean, zero live captures or native/PowerShell host executions performed)

---

## 1. Architecture & Components

Because `V6WatchdogBroker.exe` hardcodes `WorkTimeoutMs = 45000` (45 s, built for offline V2 engine roles), Stage 5A executes physical captures (`265,000 ms`, ceiling `300,000 ms`) synchronously through an x64 PowerShell 5.1 helper (`Invoke-V6PhysicalUnit.ps1`) wrapping the staged qualified V6 DLL (`stressforge-owned-host-v6.dll`, `dc936f93...`), paired with the live-qualified `Win32CollectionPinHelper.exe` (`c20fc0cb...`) for single-copy `stdout` disposal inside `r1.4/runner.mjs` `runConfirmatoryPhysicalBatch`.

Delivered via `/swarm` with strict file ownership and independent read-only adversarial audit (`s5a-verifier` on `gemini-4-neon-high`; `s5a-author`, `s5a-tests`, and `monitor` on `gemini-helium-high`):

- **`stage5a-physical-worker.mjs`** — Validates confirmatory plans (`version: 'RL-SV-CONFIRMATORY-R1'`, `fit/C|V/1..4` and `heldout/C|V/0.20|0.50|0.80/1..3`) and implements the exact two-stage `app` + synchronous `stub` state machine from `service-variability-r2/reference.mjs` using an absolute-deadline monotonic min-heap and hybrid waiting (`spinWindowMs: 18` in CLI, `0` in-process). `isMain`-guarded CLI emits `handshake_ack` + `capture` NDJSON lines.
- **`stage5a-physical-collector.mjs`** — Enforces full two-stage timing, causality, FIFO, closure, generator-lag, monitor-coverage (`0..cutoff`, `<= 1,000 ms` gap, `>= 2,048 MiB` before / `>= 1,536 MiB` during), and V6 host provenance (`dc936f93...`, `0x2308`, `256 MiB`, `ActiveProcessLimit: 2`, `PeakJobCommitBytes <= 192 MiB`, `handshakeRttMs <= 50 ms`, `acStatus === 'Online'`, `tempRemoved === true`). Omits the full `monitoring` array from `collection.json` (header `<= 4,096 B`) and returns `monitorSamples` separately for `store.writeMonitorLog`. Outputs collections compatible with both `r1.4/storage-store.mjs` (`writePhysicalCollection`) and `r1.4/pooled-fit.mjs` (`validateFitSegment`).
- **`Invoke-V6PhysicalUnit.ps1`** — PS 5.1 x64 single-unit `OwnedTree::CreateSuspended` helper verifying x64, no reparse ancestors, all 4 pinned SHA-256s before `Assembly::LoadFrom`, AC `Online`, RAM gates, exact 4-var env (`SystemRoot`, `WINDIR`, `TEMP`, `TMP`), `--max-old-space-size=128`, `GetLimits()`, `WaitForExit(400)` monitoring loop, `CloseVerified()` + `Dispose()`, verified `$OwnedDir` removal, and UTF-8 no-BOM JSON result output.
- **`stage5a-physical-runner.mjs`** — Fail-closed live physical batch orchestrator & CLI (`--verify-only`, `--batch <fit-1|fit-2|heldout-1|heldout-2|heldout-3>`, `--study-dir <abs>`, optional `--manifest`, `--continuation`, `--prior-evidence`, `--proposal-out`). Rejects all `FORBIDDEN_LIVE_KEYS` and `offline-1/2`; enforces strict pre-init ordering (`P14 -> physical allowlist -> receipt -> continuation -> studyDir -> host -> artifacts -> Stage5A hashes -> live pin/store/observer`); writes post-batch summary JSON and inactive continuation proposal (`RL_SV_CONFIRMATORY_CONTINUATION_R1`, `templateOnly: true`, `authorized: false`, `ownerApproved: false`). Separate `runStage5aPhysicalBatchForTestOnly` strictly requires `allowSyntheticForTestOnly === true`.

---

## 2. Exact File SHA-256 Hashes (`docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1/`)

| File | SHA-256 |
|---|---|
| `Invoke-V6PhysicalUnit.ps1` | `8038bc647d4c5941b5fc95549617e4297d08d6f165c245a0923659ef68c2a4ed` |
| `stage5a-physical-worker.mjs` | `4adc9d8ae06679d7e38d81ddc8f1c0c10717ebee262df5462cf8f7667da28038` |
| `stage5a-physical-collector.mjs` | `73eef232d477aaf5de9d09cc6503b9fcbc0f56cf9e1f56aa63e1e7dd961da44f` |
| `stage5a-physical-runner.mjs` | `547853a4f41b50f2a3caf4027dd5c9faf81c30b7c4ffa209b8a4ab780b38d437` |
| `stage5a-physical.test.mjs` | `bc104fee0a2d8c04b8fc72572568ea1909274049da224f665251e079744c9171` |
| `mutation-check-stage5a.mjs` | `4c5adcb50ee61ceef9f39c299d1ca738bba7c5abbe3191d205c5e803a2e55e5e` |
| `run-stage5a-verify.mjs` | `bdf5e876c9737132f1662aadaf9cb16c2a1e9a73eda36ed66c48d889a26afbd1` |
| `stage5a-physical.tap` | `62c4ba7a1df87b2387e6fc13a3cb2c72d3dfcb59134a9ffc3c4f85c7a3de25f8` |
| `mutations-stage5a.json` | `3daef00dd5863ae62f87c040497313a4f7a605c1f12128feed71b8b9b8865f1a` |
| `verification.json` | `063946b70ac1c26fc9bf60c7e4752688d9a1c475c6baf809623369532d92075a` |

---

## 3. Verification & Independent Audit Results

| Check | Result | Timing | Limit |
|---|---|---:|---:|
| Syntax (`node --check`) | **`6/6` PASS** | — | `30 s`/file |
| PowerShell AST (`Invoke-V6PhysicalUnit.ps1`) | **`0` errors**, full ABI match vs `OwnedHostTreeV6.cs` | — | `30 s` |
| `stage5a-physical.test.mjs` (`S5A-01..S5A-12`, strict TAP via `verifier-gate.mjs`) | **`12/12` PASS** (`S5A-11` `fit-1` -> `S5A-12` `fit-2` -> `loadAndVerifyPersistedFitSegments` + `verifyAndAdmitRemainingStudyStorage`) | `103.8 s` (`s5a-verifier` rerun: `102.9 s`) | `180 s` |
| `mutation-check-stage5a.mjs` (`6` worker, `9` collector, `7` runner) | **`22/22` `BEHAVIORAL`** (`0` survivors, `0` `TARGET_NOT_FOUND`, `0` syntax/timeout) | baseline `101.0 s`, total `113.7 s` | `180 / 120 s` |
| CLI `--verify-only` (default) | **PASS** (exit `0`, `43/43` pins, `qualificationPinsExact: true`, `receiptAuthorized: false`, `attemptsAuthorized: 0`, `runsDirExists: false`, `2/2` V2, `5/5` native) | — | `30 s` |
| CLI `--batch fit-1` (inactive P14) | **FAIL-CLOSED PASS** (exit `1`, `RECEIPT_NOT_AUTHORIZED`, `runs/` absent) | — | `30 s` |
| Preservation suite | **`ok: true`** (`failures: []`) | — | exact match |
| Independent read-only audit (`s5a-verifier`, board `#24`) | **`READY_FOR_OWNER_REVIEW`** (`0` blocking defects, `9/9` manifest hashes match) | — | — |

### Non-Blocking Notes for Owner Review (`s5a-verifier`, `#24`)
1. **Verify staged manifest outside sandbox before live run:**
   ```powershell
   node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-stage5a-physical-r1/stage5a-physical-runner.mjs --verify-only --manifest 'C:\Users\mubas\stressforge-stage5-bin\staged-manifest.json'
   ```
   *(Sandbox denies reading outside workspace, so inside-sandbox calls fail closed with `MANIFEST_MISSING`.)*
2. **Minor field-name asymmetry:** `batch-<id>.summary.json` writes `observedPostAckElapsedMs` while `--prior-evidence` checks `priorBatchEvidence.observedPostAckMs ?? null` (safe — timing is cryptographically bound by `priorContinuationGrantSha256` & `priorObserverAckSha256`, and `verifyContinuationApproval` validates `0..5000 ms`).
3. **Transient scratch dir:** Live `workerLauncher` places transient `stage5a-scratch` inside `studyDir` (removed in `finally`), which briefly counts against the `64 MiB` `studyDir` cap during `writeRowsToBoundedStdoutWriter` (inside the `4.63 MiB` headroom at the 22 ms floor).

---

## 4. Preservation Verified

- Frozen P12 (`a72af3d5...`, `37/37` pins, inactive, `runs/` absent)
- Frozen P14 (`8e755d51...`, `43/43` pins, `approval` `efa894d8...`, `verification` `652ea80f...`, `6/6` inactive templates, `runs/` absent)
- `r1.4/` (`18/18` match P14 `verification.json`)
- `stage5-prep-r1/` (`9/9` match Stage 5 prep `verification.json`)
- Stage 2A R1.3.5 (`1eb746bf...`), Stage 2B Attempt #3 (`2213ed99...`), Stage 3 (`9f2e3005...`), Design R10 (`d84e6ad1...`), `OwnedHostTreeV6.cs` (`18a5d437...`), V6 DLL (`dc936f93...`)
- `calibration/region-lab/native/` clean (no `CollectionPinHelper` / `V6WatchdogBroker`)

---

## 5. Next Step — Owner Authorization Template for Stage 5B Batch 1 (`fit-1` Only)

First run the one-line outside-sandbox `--verify-only --manifest` command in §3 Note 1. Then, when ready to execute **Batch 1 (`fit-1` only, 4 captures, ~18.5 min, strictly standalone with NO swarm)**, authorize with:

```text
I authorize Stage 5B live execution of Batch 1 (fit-1 only) for Region Lab confirmatory packet
rl-sv-confirmatory-r1-p14 (packet.json SHA-256:
8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0)
using Stage 5A runner (verification.json SHA-256:
063946b70ac1c26fc9bf60c7e4752688d9a1c475c6baf809623369532d92075a)
and staged native manifest C:\Users\mubas\stressforge-stage5-bin\staged-manifest.json
(SHA-256: f643836a64d0ec59c83002aafba0648ccd633d065cd9f6110f1dd738507aa173).

Scope: fit-1 only (4 fit captures, 1 attempt, automaticRetry: false).
Preserve all safety limits (192 MiB peak commit, 64 MiB cumulative cap, 5,000 ms post-ack
allowance, AC power, >= 2,048 MiB before / >= 1,536 MiB during RAM, concurrency: 1),
frozen P12, and Stage 8/9 evidence.
fit-2, heldout-1..3, and offline-1..2 remain unauthorized pending separate review and approval.
```
