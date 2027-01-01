# Region Lab Confirmatory — Stage 5 Preparation Report (R1, Offline-Verified, Inactive)

**Date:** 2026-12-29  
**Directory:** `docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1/`  
**Bound Packet:** `rl-sv-confirmatory-r1-p14` (`packet.json` SHA-256 `8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0`, **INACTIVE**)  
**Final Verdict:** **`READY_FOR_OWNER_REVIEW`** (`PASS_STAGE5_PREP_OFFLINE_VERIFIED` — `authorized: false`, `attemptsAuthorized: 0`, `runs/` absent, `calibration/region-lab/native/` clean, zero live executions or repo binary copies performed)

---

## 1. Summary

Executed via `/swarm` with strict file ownership and independent read-only adversarial audit (`verifier` on `gemini-4-neon-high`; `harness-author`, `tests-author`, and `monitor` on `gemini-helium-high`):

- **`stage5-host-gate.mjs`** — Host preflight (`win32/x64`, `>= 4` CPUs, `>= 2,048 MiB` before / `>= 1,536 MiB` during, AC `Online` via pinned power helper `78a85817...`, `monitorIntervalMs: 500`, `monitorMaxGapMs: 1,000`), V2 engine source pinning (`scenario-v2.ts`, `regional-engine-v2.ts`), and strict P14 integrity (`43` path-normalized deduped pins, root-escape guard, exact `qualificationPins`, inactive `approval.confirmatory.json`, `6/6` inactive templates).
- **`stage-native-artifacts.mjs`** — Read-only by default (`--verify-only`) verification of the 3 qualified native binaries (`V6WatchdogBroker.exe`, `Win32CollectionPinHelper.exe`, `stressforge-owned-host-v6.dll`) plus `node.exe` and power helper. Explicit `--apply --dest <abs>` performs pre-verified atomic `wx` + `fsyncSync` + SHA-256 + `renameSync` + post-rename `lstatSync`/SHA-256 staging with `staged-manifest.json`, and hard-rejects any destination equal to or inside `calibration/region-lab/native/` (case, `/`/`\`, `..`, trailing slash, and `realpathSync` variants).
- **`stage5-offline-worker.mjs`** — Single-role worker retargeted to frozen `r1.4/` (`contract.mjs`, `engine-adapter.mjs`, `storage-store.mjs`) and `service-variability-r2/binding.mjs` for execution inside the V6 Job (`--max-old-space-size=128`), guarded by `isMain`.
- **`stage5-batch-harness.mjs`** — Fail-closed Stage 5 orchestrator & CLI (`--verify-only`, `--batch <id>`, `--study-dir <abs>`, optional `--manifest <abs>`). Rejects all 15 `FORBIDDEN_LIVE_KEYS`; enforces strict pre-init ordering (`P14 -> batch allowlist -> verifyConfirmatoryReceipt(live) -> verifyContinuationApproval(live) -> safe studyDir -> host/artifacts -> live factories`); NEVER passes `allowInjectedDoublesForTestOnly: true` or `isDryRunForTestOnly: true` on the live path. Separate `runStage5BatchForTestOnly(...)` requires `allowSyntheticForTestOnly === true` and cannot produce live-qualified handles.

---

## 2. Exact File SHA-256 Hashes (`docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1/`)

| File | SHA-256 |
|---|---|
| `stage5-host-gate.mjs` | `54ae2232416f454b7cf86815bd0825c995859d5ecc292185508a1e6b05815be0` |
| `stage-native-artifacts.mjs` | `446d92932694324aa6ae51f2a87015f34f6f87dec8bd21a618111a4f778560b5` |
| `stage5-offline-worker.mjs` | `5df25f1cee5e2cb79c40e0c17d112418a046eeb018b4e1a0c7520bf9f93a6940` |
| `stage5-batch-harness.mjs` | `099a0b4d61ab13da1457f1663ee69257d9be3bc017093616231099d8ad333ef6` |
| `stage5-prep.test.mjs` | `9388dd1b2e61539d50d5b14ffebd7858d7837f0a21a4a0673e4185e5f166ac3d` |
| `mutation-check-stage5.mjs` | `4319bef94ad67979a42f83561d7ac37f7b43c4ef2d56253e07ebdf457518f7a6` |
| `run-stage5-prep-verify.mjs` | `a596e7e2c8d4576364f054e877abbed295b352db11a715f254489b88e40633ec` |
| `stage5-prep.tap` | `5cb71c2883f65c339a831fe11109d0ebcb5bc0ebdadab0993f95434c2010f472` |
| `mutations-stage5-prep.json` | `1cdc90ce5bb45cac68f534904f7935b65d3f17705e11614dea8e2337de35a755` |
| `verification.json` | `9b5fb339f91147d3d91931177adeb79df2efc1c09f562df27c80fad4556d712c` |

---

## 3. Verification & Independent Audit Results

| Check | Result | Timing | Limit |
|---|---|---:|---:|
| Syntax (`node --check`) | **`7/7` PASS** | — | `30 s`/file |
| `stage5-prep.test.mjs` (`S5-01..S5-11`, strict TAP via `exec-r1-p14/verifier-gate.mjs`) | **`11/11` PASS** (`0` fail/cancel/skip/todo) | `5,467.9 ms` (`verifier` rerun: `5,514 ms`) | `180 s` |
| `mutation-check-stage5.mjs` (`7` artifacts, `9` host-gate, `6` harness) | **`22/22` `BEHAVIORAL`** (`0` survivors, `0` `TARGET_NOT_FOUND`, `0` syntax/ref/timeout) | baseline `6,392.2 ms`, total `136,472.3 ms` | `180 / 120 s` |
| `stage-native-artifacts.mjs --verify-only` | **PASS** (exit `0`, `applied: false`, `5/5`) | — | `30 s` |
| `stage5-batch-harness.mjs --verify-only` | **PASS** (exit `0`, `43` pins, `qualificationPinsExact: true`, `receiptAuthorized: false`, `attemptsAuthorized: 0`, `runsDirExists: false`, `2/2` V2, `5/5` native) | — | `30 s` |
| `stage5-batch-harness.mjs --batch fit-1` (inactive P14) | **FAIL-CLOSED PASS** (exit `1`, `RECEIPT_NOT_AUTHORIZED`, `runs/` absent) | — | `30 s` |
| Preservation suite | **`ok: true`** (`failures: []`) | — | exact match |
| Independent read-only audit (`verifier`, board `#9`) | **`READY_FOR_OWNER_REVIEW`** (`0` defects, `9/9` manifest hashes match) | — | — |

*Initial test/harness fixes (test/mutation files only; zero edits to `harness-author` files):*
- `S5-03`/`S5-04`: `fs.symlinkSync(..., 'junction')` hit sandbox `EPERM`, replaced with deterministic `try/finally` `fs.realpathSync`/`fs.lstatSync` stubs exercising the exact symlink/realpath rejection branches.
- `S5-10`: added `sendSync` to dummy pin transport double.
- `S5-11`: passed `bindingFactory` as 2nd argument to `runOfflineRoleSpec`.
- `mutation-check-stage5.mjs`: added `NODE_PATH` for `zod` inside disposable mutation workspace.

---

## 4. Preservation Verified

- Frozen P12 (`a72af3d5...`, `37/37` pins, inactive, `runs/` absent)
- Frozen P14 (`8e755d51...`, `43/43` pins, `approval` `efa894d8...`, `verification` `652ea80f...`, `23/23` audit artifacts, `6/6` inactive templates, `runs/` absent)
- `r1.4/` (`18/18` match P14 `verification.json`)
- Stage 2A R1.3.5 (`1eb746bf...`), Stage 2B Attempt #3 (`2213ed99...`), Stage 3 (`9f2e3005...`), Design R10 (`d84e6ad1...`), `OwnedHostTreeV6.cs` (`18a5d437...`), external V6 DLL (`dc936f93...`)
- `calibration/region-lab/native/` clean (no `CollectionPinHelper` / `V6WatchdogBroker`)

---

## 5. Next Steps (Requires Separate Owner Authorization)

1. **Optional persistent staging** (outside `calibration/region-lab/native/`, e.g., an explicit folder under your profile or workspace):
   ```powershell
   node --max-old-space-size=256 docs/audit/region-lab-calibration-confirmatory-stage5-prep-r1/stage-native-artifacts.mjs --apply --dest "<ABSOLUTE_NON_NATIVE_DIR>"
   ```
2. **Batch 1 (`fit-1` only)** — separately authorize activation of `fit-1` on P14 (`8e755d51f9c9f36f131c894cb2350ba30cfd77c84722d30549406dec7ee42db0`) and enable live dispatch in Stage 5 (remember to close memory-heavy apps so free RAM is `>= 2,048 MiB`, stay on AC power, and keep `concurrency: 1`). Every subsequent transition (`fit-2`, `heldout-1..3`, `offline-1..2`) requires separate review and owner continuation approval.
