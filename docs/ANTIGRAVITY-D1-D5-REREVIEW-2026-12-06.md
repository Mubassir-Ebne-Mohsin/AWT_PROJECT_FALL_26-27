# Antigravity Narrow Independent Source-Only Re-Review: Codex D1–D5 Additive Corrections (StressForge Stage 8, M4)

- **Date:** 2026-12-06
- **Reviewer:** Antigravity (solo; zero subagents; review-only — zero edits to implementation or existing tests)
- **Verdict:** **`ACCEPTED_SOURCE_ONLY`** (**0 P1 findings, 0 P2 findings**; 3 minor non-blocking qualification notes recorded below)
- **Reviewed artifact:** `docs/REGION-LAB-DESCENDANT-D1-D5-CORRECTIONS-2026-12-06.md`
- **Exact 16-file source inventory reviewed:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendant-corrections-20261206/source-inventory.json`
  - **Manifest SHA-256:** `8143cb3f2ca5efc2752fa5ff24849b85f78913c7f2b238ef883ae157f7338b79` (verified exact match; 11 library ESM + 3 uncompiled C# + 1 test + 1 fault checker; **not** a transitive executable/build package)
- **Independent audit directory (new, separate):** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendant-corrections-antigravity-review-20261206/`
- **Execution boundary:** Zero native compilation/loading/execution, zero real Workers, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting, measurements, commit, or push. **0 physical attempts.**
- **Program status:** `S8-M4` remains **ACTIVE**; **Stage 8 remains INCOMPLETE**; historical accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**. No qualification package accepted and no physical execution authorized.

---

## 1. Executive Summary

All five findings from `docs/ANTIGRAVITY-HELD-DESCENDANTS-REVIEW-2026-12-06.md` (**D1–D3 P1**, **D4–D5 P2**) are **CLOSED (source-only)** in Codex's additive 16-file stack (`closure V1` / `DAG V2` → `pipe/provider/lifecycle V9` → `bridge V6` → `session V7` / `parent V6` → `result V6` / `cell V7` / `campaign V8`, plus uncompiled C# `host V8` / `kernel V8` / `capture V2`) while preserving all prior reviewed files, all 300 prior pins, and all F1/F3/F5 and R1/R2/R3 guarantees.

> [!IMPORTANT]
> **Source-only acceptance is NOT native or physical qualification.** All three C# files (`pgcpu1-acquisition-private-host-v8.cs`, `pgcpu1-acquisition-kernel-v8.cs`, `pgcpu1-held-descendant-capture-v2.cs`) remain **uncompiled and unexecuted**. C# 5 compiler acceptance, Win32 P/Invoke ABI, Windows Job/IOCP notification timing under real multi-process PostgreSQL 17 (`initdb`, `pg_ctl`, `postgres.exe` auxiliary/backend trees), containment cleanup timing, and real Windows multi-DLL trace sizing under 16 MiB remain **unqualified** pending inactive qualification package closure and separately authorized compilation/physical qualification.

---

## 2. Finding-by-Finding Closure Audit

| ID | Prior Severity | Closure Status | Independent Verification Summary |
| :--- | :---: | :---: | :--- |
| **D1** | P1 | **CLOSED (source-only)** | `calibration/region-lab/lib/pgcpu1-native-descendant-closure-v1.mjs` binds all 3 exact native sources (`pgcpu1-acquisition-private-host-v8.cs`, `pgcpu1-acquisition-kernel-v8.cs`, `pgcpu1-held-descendant-capture-v2.cs`), exact `pgcpu1-acquisition-host-config-v8`, exact 3-entry `nativeSources` role+SHA-256 mapping, and exact `rpcBudget: { total: 16384, normal: 8192 }`. `pgcpu1-acquisition-private-pipe-v9.mjs:208-213` pins `held-descendant-capture-source` alongside host & kernel sources and invokes `verifyNativeDescendantClosureV1(...)` strictly before `spawn(...)`; zero stale `-v6.cs`/`-v7.cs`/`config-v6` pins remain. 12 closure mutations rejected in `independent-review-probes.json` (`D1-closure-matrix`). |
| **D2** | P1 | **CLOSED (source-only; native TEXT/audit)** | Implicit `IDisposable`/`Dispose()` removed from `HeldDescendantCaptureV2` (`capture-v2.cs`) and `HeldLaunch` (`kernel-v8.cs`). Explicit `DisposeUntil(originalCutoffQpc)` propagates one bound cutoff via `BindCleanupCutoff(originalCutoffQpc)` across `CreateSuspended` catch (`kernel-v8.cs:233`), `ResumeOnce` catch (`kernel-v8.cs:256`), `release` (`host-v8.cs:471`), `shutdown` (`host-v8.cs:430`), and `Main() finally` (`host-v8.cs:494-496`). `StopAndJoin` posts explicit `PostQueuedCompletionStatus(port, WakeMessage, 1, 0)` (`capture-v2.cs:83`); `Seal()` uses bounded `StopAndJoin(originalCutoffQpc, 50)` (`capture-v2.cs:91`) instead of busy-waiting until `originalCutoffQpc` for missing counts; `host-v8.cs:456-457` catches `SealDescendants` failures and returns `pgcpu1-held-descendant-invalid-v2` so `bootstrap-evidence`, `release`, and `shutdown` continue cleanly on the same channel (verified end-to-end in `R3-and-invalid-seal-preservation`). |
| **D3** | P1 | **CLOSED (source-only)** | `calibration/region-lab/lib/pgcpu1-evidence-dag-v2.mjs` enforces symmetric `uniqueBytes <= 16 MiB` (`UNIQUE_BUDGET`, lines 41 & 68) and `depth <= 40` (`DEPTH`, lines 27, 77, 80, 82) on both encode and decode, validates flat row shapes across all four node kinds (`scalar`, `node-buffer`, `array`, `object`, lines 63–67) **before** `JSON.stringify(row)`, and checks `node-buffer` expanded size before allocating `[...b]` (lines 73–74). Verified against 18 MiB unique-node payload, 15,000-deep array & object chains, 15,000-deep malformed rows across all 4 node kinds, expansion bombs, oversized buffers, and depth 40/41 boundaries (`D3-adversarial-codec`). |
| **D4** | P2 | **CLOSED (source-only)** | `descriptors()` (`pgcpu1-evidence-dag-v2.mjs:15-21`) rejects proxies (`types.isProxy`), non-plain prototypes, accessors, non-enumerable properties, symbol keys, sparse arrays, and forbidden keys (`__proto__`, `constructor`, `prototype`) with **0** getter/trap invocations. `evidenceJsonRecipeV2` and `decodeEvidenceDagV2` deeply freeze values (including `node-buffer.data`) into `immutableJson` WeakSet; `verifyEvidenceJsonRecipeV2` refuses unverified objects/getters/proxies before `JSON.stringify`. `decodeEvidenceDagV2` enforces `exact()` envelope keys on gzip and DAG wrappers, rejects non-object roots and `__proto__` envelope keys, and requires full root reachability (`ORPHAN_NODES`, line 86). Verified in `D4-adversarial-data-only`. |
| **D5** | P2 | **CLOSED (source-only)** | Finite common RPC budget (`total: 16384`, `normal: 8192`) and identical 11-operation cleanup reserve list (`lock-cutoff`, `fence-normal`, `stop-postgres`, `descendant-page`, `terminate`, `accounting`, `job-evidence`, `fence`, `bootstrap-evidence`, `release`, `shutdown`) are aligned identically across `pgcpu1-native-descendant-closure-v1.mjs`, `pgcpu1-acquisition-private-pipe-v9.mjs`, and `pgcpu1-acquisition-private-host-v8.cs`. `pipe-v9.mjs:142` additionally enforces a 4 MiB ordinary-traffic byte reserve (`PIPE_NORMAL_BYTE_RESERVE`) inside the 8 MiB transcript cap so cleanup RPCs cannot be byte-starved. Verified in-memory (>1,200 normal RPCs + 4 MiB byte-reserve refusal while `fence` and `shutdown` still succeed + exact 8191/8192/16383/16384 boundaries) in `D5-pipe-byte-and-count-reserves`. |

---

## 3. Chain Integrity & Prior Guarantee Preservation

- **Zero stale version imports or legacy fallback paths** across all 9 versioned ESM wiring files (`pipe-v9`, `provider-v9`, `lifecycle-v9`, `bridge-v6`, `session-v7`, `parent-entry-v6`, `result-v6`, `cell-v7`, `campaign-v8`), verified by `CHAIN-no-stale-imports` and full whitespace-ignored diffs (`version-diffs.txt`).
- **Accepted held-ledger V1, required-seal V2, and runtime-collector V3** remain untouched and wired through the new chain.
- **R1/R2/R3 & F1/F3/F5 preserved:** Independently verified R3 `stop Job totalProcesses=2` rejection on the V9/V7/V6 stack (failed raw sidecar retained, all leases disposed, `verifyTypedCampaignRuntimeV6` throws) alongside `history activeProcessLimit=2048` and `capture-invalid` (`pgcpu1-held-descendant-invalid-v2` allowing `bootstrap-evidence`, `release`, and `shutdown` to complete cleanly).

---

## 4. Non-Blocking Observations for Future Native Qualification (Not P1/P2 Blockers)

1. **`Pump()` stop-flag vs queued notifications (`pgcpu1-held-descendant-capture-v2.cs:69-76`):** `StopAndJoin` sets `stop = true` before posting `WakeMessage`; because `Pump()` checks `while (!stop)`, if multiple `JOB_OBJECT_MSG_NEW_PROCESS` notifications were still queued ahead of `WakeMessage` when `Seal()` ran, `Pump()` would process at most one before exiting. This **fails closed** at `rows.Count == expectedTotal` (never false-positive), and `Seal()` only runs after `ActiveProcesses == 0` so process-creation notices were posted earlier, but burst-drain behavior should be observed during real Windows qualification.
2. **`OpenedQpc` sample ordering (`pgcpu1-held-descendant-capture-v2.cs:53`):** `OpenedQpc = Stopwatch.GetTimestamp()` is still sampled immediately after `WaitForSingleObject(r.Handle, 0) == 258` (fail-closed if TDH records exit between those two instructions; never a false positive).
3. **Host `Main() finally` multi-cutoff clamping (`pgcpu1-acquisition-private-host-v8.cs:494-496`):** `finally` computes one `finalCutoff = Math.Min(...)` across `Registry.Snapshot()` and passes it to every `x.DisposeUntil(finalCutoff)`. In the JS stack every cleanup op locks and passes one exact `cutoff`, and on host exit Windows `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (`8200`) still terminates all child Jobs; nevertheless, using `x.BoundCleanupCutoff > 0 ? x.BoundCleanupCutoff : finalCutoff` per lease would be cleaner defensively against any out-of-band direct RPC caller that passed distinct cutoffs.

---

## 5. Independent Verification Evidence

All verification artifacts were written into a **new, separate** audit directory (`docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendant-corrections-antigravity-review-20261206/`) without modifying Codex's audit directory or any source/test file:

| Check | Result | Artifact |
| :--- | :--- | :--- |
| Exact 16-file inventory manifest SHA-256 (`8143cb3f...`) & 16/16 file hashes/sizes | **PASS (16/16 exact)** | `inventory-pins-syntax.json` |
| Prior pin preservation (256 enumerated + 18 V3 + 8 R3 + 18 descendant-live) | **PASS (300/300 exact)** | `inventory-pins-syntax.json` |
| New ESM syntax checks (`node --check`) | **PASS (13/13)** | `inventory-pins-syntax.json` |
| Standalone D1–D5 regressions (`descendant-corrections.test.mjs`) | **PASS (24/24)** | Task log / `combined-567-tests.txt` |
| Combined offline suite across all 22 explicit files (`test-files.json`) | **PASS (567/567; 0 fail/cancel/skip)** | `combined-567-tests.txt` |
| Independent mutation checker run (`check-pgcpu1-descendant-corrections-v1.mjs`) | **PASS (12/12 detected: 8 JS-behavioral + 4 native-TEXT-only; 12/12 strict `AssertionError`, 0 syntax/import/timeout)** | `mutation-check/source-faults.json`, `mutation-check/*.tap` |
| Independent adversarial probe suite (D1 matrix, chain hygiene, D2/D5 alignment, D3/D4 codec attacks, D5 pipe reserves, R3 & invalid-v2 continuation) | **PASS (7/7)** | `independent-review-probes.mjs`, `independent-review-probes.json` |
| Full versioned diffs audited (`v7->v8` C#, `v8->v9` pipe/provider/lifecycle, `v5->v6` bridge/result, `v6->v7` session/cell, `v5->v6` parent, `v7->v8` campaign) | **Audited (634 lines)** | `version-diffs.txt` |

*(Native TEXT-only mutation checks verify source-text invariants only; they do not establish C# 5 compiler acceptance, Win32 ABI correctness, or OS runtime behavior.)*

---

## 6. Exact Next Task (Without Starting Implementation)

1. **Assemble and independently review the exact inactive qualification package** (still source-only, zero compilation/execution): concrete native build/config closure (`pgcpu1-acquisition-host-config-v8`, compiler/reference pins, 3-source closure + TDH/ETW/N-API sources), qualified TDH catalog & path/device aliases, refreshed exposure audit, and complete transitive import/build manifest.
2. Only **after** that inactive qualification package passes independent review and receives **separate explicit authorization**: compile, freeze binaries, and run physical native qualification (including ABI, Job/IOCP descendant containment & timing, real Windows PostgreSQL 17 multi-DLL sidecar sizing under 16 MiB, and cleanup reliability).
3. Thereafter, resolve the remaining Stage 8 accuracy gaps (worker occupancy, PostgreSQL timing, cache behavior, latency samples, saturation estimates), freeze and separately authorize a fresh acceptance campaign, pass all required gates, and independently audit evidence before closing Stage 8.
