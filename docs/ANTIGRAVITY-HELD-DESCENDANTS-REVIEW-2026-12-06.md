# Antigravity Narrow Independent Source-Only Review: Codex PostgreSQL Held-Descendant Integration & Deduplicated Evidence (S8-M4)

- **Date:** 2026-12-06
- **Reviewer:** Antigravity (solo; no subagents; review-only — zero edits to implementation or existing tests)
- **Target:** Codex PG17 held-descendant integration & lossless deduplicated sidecar (`docs/REGION-LAB-HELD-DESCENDANTS-2026-12-06.md`)
- **Exact 18-file inventory:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendants-live-20261206/source-inventory.json`
- **Verified inventory SHA-256:** `82d67c9c419d63b78d42492e25f28e615d002f55a917c412e1307c10a80bf9cb` (exact match; `18/18` files matched)
- **New separate review audit directory:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-descendants-live-antigravity-review-20261206/`
- **Verdict:** **`CHANGES_REQUIRED`** (**3 P1 findings: D1, D2, D3**; **2 P2 findings: D4, D5**).
- **Qualification boundary:** Even after D1–D5 are corrected and re-reviewed source-only, native C# compilation/syntax, ABI, Win32 IOCP/Job capture reliability, OS containment, timing overhead, and real Windows multi-DLL trace sizing remain **unqualified** until separately authorized compilation, binary freeze, inactive package review, and physical qualification.
- **Milestone / Stage status:** `S8-M4` **ACTIVE**; Stage 8 **INCOMPLETE**; historical accuracy unchanged (**29 passed, 9 failed, 4 inconclusive of 42**); `0` physical attempts.

---

## 1. Independent Evidence Verification

All reported checks were re-executed independently without overwriting `pgcpu1-descendants-live-20261206/`:

| Check | Result | Artifact |
| --- | --- | --- |
| 18-file inventory SHA-256 (`82d67c9c...`) & exact file hashes/sizes | **18/18 exact match** | `inventory-pins-syntax.json` |
| ESM syntax checks (`node --check`) | **15/15 pass** | `inventory-pins-syntax.json` |
| Prior enumerated pins (`256`) + reviewed V3 (`18`) + accepted R3 (`8`) | **282/282 unchanged** | `inventory-pins-syntax.json` |
| New regressions (`descendant-integration.test.mjs`) | **13/13 pass** (0 fail) | console / combined log |
| Combined offline suite (`test-files.json`, explicit 21 files) | **543/543 pass** (0 fail, 0 cancelled, 0 skipped, 0 todo) | `combined-543-tests.txt` |
| Mutation checker (`check-pgcpu1-descendants-live-v1.mjs` into new dir) | **8/8 JS behavioral + 2/2 native TEXT-only detected** (strict `testCodeFailure` + `AssertionError`; native TEXT checks do NOT establish C# syntax/ABI/OS behavior) | `mutation-check/source-faults.json` |
| Independent adversarial probes (`independent-review-probes.mjs`) | **7/7 pass** (reproducing D1, D3a, D3b, D4a, D4b, D5 RPC count, and verifying positive ledger/alias/R1/R2/R3/F1/F3/F5 invariants) | `independent-probes.json` |
| Existing tests / frozen sources modified | **0** | `git diff --name-only` |

---

## 2. Findings Requiring Correction (`CHANGES_REQUIRED`)

### D1 (P1) — `createNativeAcquisitionPipeV8` pins superseded V6 native sources and omits `pgcpu1-held-descendant-capture-v1.cs`
- **Location:** `calibration/region-lab/lib/pgcpu1-acquisition-private-pipe-v8.mjs:205-209`
- **Defect:**
  ```js
  const host=input('acquisition-host-binary'),source=input('acquisition-host-source'),kernel=input('acquisition-kernel-source'),configPin=input('acquisition-host-config');
  demand(source.path.endsWith('/pgcpu1-acquisition-private-host-v6.cs')&&kernel.path.endsWith('/pgcpu1-acquisition-kernel-v6.cs'),'PIPE_SOURCE_PATH');
  ...
  demand(config.format==='pgcpu1-acquisition-host-config-v6'&&Array.isArray(config.profiles)&&config.profiles.length===6&&config.normalStop?.id==='pgctl-stop','PIPE_CONFIG');
  ```
  `createNativeAcquisitionPipeV8` is the native factory for the V8/V6/V7 stack that issues `descendant-page` RPCs, yet it hard-requires the superseded V6 native source paths (`pgcpu1-acquisition-private-host-v6.cs`, `pgcpu1-acquisition-kernel-v6.cs`) and `pgcpu1-acquisition-host-config-v6`, and never pins `pgcpu1-held-descendant-capture-v1.cs`. Any prospective V7 3-source native package will fail at `PGCPU1_ACQUISITION_PIPE_SOURCE_PATH`, while V6 native binaries do not implement `descendant-page`.
- **Reproduced:** Probe `P05-COUNTEREXAMPLE-pipe-v8-pins-stale-v6-native-sources`.
- **Required fix:** Pin `/pgcpu1-acquisition-private-host-v7.cs`, `/pgcpu1-acquisition-kernel-v7.cs`, and a dedicated role for `/pgcpu1-held-descendant-capture-v1.cs` (plus versioned `pgcpu1-acquisition-host-config-v7`) in `createNativeAcquisitionPipeV8` (or a new versioned pipe) and add a regression verifying that V6 sources are rejected and V7 3-source pins are required.

### D2 (P1) — Native `HeldDescendantCaptureV1` stale launch cutoff on `Dispose()` and cutoff exhaustion on missed Job notice in `Seal()`
- **Locations:**
  - `calibration/region-lab/native/pgcpu1-held-descendant-capture-v1.cs:33-34` (`stopCutoff = launchCutoffQpc`)
  - `calibration/region-lab/native/pgcpu1-held-descendant-capture-v1.cs:75-80` (`Seal()` spin-wait & `pump.Join(left)`)
  - `calibration/region-lab/native/pgcpu1-held-descendant-capture-v1.cs:93-96` (`Dispose()` `pump.Join(...)` without wake signal)
  - `calibration/region-lab/native/pgcpu1-acquisition-kernel-v7.cs:405-415`, `:426-460` (`SealDescendants`, `StopUntil`, `Dispose`)
- **Defect (direct C# source analysis; no compile/run):**
  1. **Stale `stopCutoff` causes deterministic handle leak on unsealed `Dispose()`:** `HeldDescendantCaptureV1` initializes `stopCutoff = launchCutoffQpc` (`t + 5s` when `initdb`/`pgctl-start` is created). `stopCutoff` is only updated inside `Seal()` (`line 76`); neither `StopUntil(originalCutoffQpc)` nor `Dispose()` updates it, and `PostQueuedCompletionStatus` is never called to wake `Pump()`. On any failure/abort/shutdown occurring after `launchCutoffQpc` (i.e., >5s into a 73s cell) where `Seal()` was not entered (or `SealDescendants()` threw before line 412, e.g., `DESCENDANT_JOB_NOT_EMPTY`), `Dispose()` (`line 94`) evaluates `(stopCutoff - Stopwatch.GetTimestamp()) < 0 -> Math.Max(0, ...) = 0` ms and calls `pump.Join(0)` while `Pump()` sleeps up to `10ms` inside `GetQueuedCompletionStatus(port, ..., 10)`. `pump.Join(0)` returns `false` -> `Fault("DISPOSE_PUMP_PENDING"); return;` -> `HeldLaunch.Dispose()` (`kernel-v7.cs:451`) records `DESCENDANT_PENDING`, sets `closed = false`, and returns early without closing `job`, `process`, `thread`, `adoptedPostgres`, `imageLease`, `port`, or descendant handles.
  2. **Missed Job notification burns the entire cleanup cutoff in `Seal()`:** When a Job notification is missed (`rows.Count < expectedTotal` and `faults.Count == 0`), `Seal()` (`line 77`) loops `while (Stopwatch.GetTimestamp() < originalCutoffQpc) { ... Thread.Sleep(1); }` until `originalCutoffQpc` has already expired. Line 78 then computes `left = 0`, `pump.Join(0)` fails (`PUMP_JOIN_TIMEOUT`), `stopCutoff` is now expired so `Dispose()` also hits `pump.Join(0)` and leaks handles, and all remaining leases (`bootstrap-evidence`, `release`, `shutdown`) are starved past `originalCutoffQpc`.
- **Required fix:**
  - Propagate the active cleanup cutoff into `HeldDescendantCaptureV1` (e.g., via `StopUntil(originalCutoffQpc)` and a cutoff-aware `Dispose(long cutoffQpc)` / `ArmCleanupCutoff(long cutoffQpc)`), never relying on the expired `launchCutoffQpc`.
  - Import and invoke `PostQueuedCompletionStatus(port, 0, UIntPtr.Zero, IntPtr.Zero)` immediately after setting `stop = true` in both `Seal()` and `Dispose()` (handling the wake sentinel in `Pump()`), so `Pump()` exits immediately instead of sleeping 10ms.
  - Bound `Seal()`'s drain wait strictly below `originalCutoffQpc` (e.g., a bounded short drain window well before `originalCutoffQpc`, reserving join/teardown slack) so a missed notification fails promptly without starving `bootstrap-evidence`/`release`/`shutdown` or stranding handles.
  - Also capture `r.OpenedQpc = Stopwatch.GetTimestamp()` *before* `WaitForSingleObject(r.Handle, 0) == 258` (`capture-v1.cs:51`) so a process exiting immediately after the wait cannot produce `openedQpc >= exitQpc`.

### D3 (P1) — `decodeEvidenceDagV1` fails to enforce the 16 MiB unique-node-content limit and unbounded decode depth crashes `JSON.stringify`
- **Location:** `calibration/region-lab/lib/pgcpu1-evidence-dag-v1.mjs:27-54`
- **Defects (reproduced offline):**
  1. **D3a — 16 MiB unique-node-content bound bypassed on decode:** `encodeEvidenceDagV1` enforces `UNIQUE_BUDGET` (`expanded <= 16,777,216` at line 19), but `decodeEvidenceDagV1` (`lines 36–53`) never accumulates or caps unique node content bytes. **Counterexample (`P02`):** a `26,352`-byte gzipped DAG (`plainBytes = 18,002,901 <= 32 MiB`) carrying `18,001,451` bytes (`> 16 MiB`) of unique scalar nodes is **rejected by `encodeEvidenceDagV1` (`PGCPU1_EVIDENCE_DAG_UNIQUE_BUDGET`)** yet **accepted by `decodeEvidenceDagV1`**.
  2. **D3b — No depth bound on decode:** `encodeEvidenceDagV1` enforces `depth <= 40` (`line 10`), but bottom-up `decodeEvidenceDagV1` (`lines 36–53`) never tracks or caps node depth. **Counterexample (`P03`):** a valid `839,793`-byte gzipped DAG (`plainBytes = 2,220,202`, `15,001` nodes) of nesting depth `15,000` is **accepted by `decodeEvidenceDagV1`** and immediately throws **`RangeError: Maximum call stack size exceeded`** upon `JSON.stringify(decoded)` (as called by `verifyEvidenceJsonRecipeV1`).
- **Required fix:** In `decodeEvidenceDagV1`, accumulate `uniqueBytes += Buffer.byteLength(JSON.stringify(row))` and enforce `uniqueBytes <= STORED` (`16,777,216`), and track `depth` per node (`scalar`/`node-buffer`: `0`; `array`/`object`: `1 + max child depth`) enforcing `depth <= 40`, with dedicated negative regressions and fault checks.

### D4 (P2) — `pgcpu1-evidence-dag-v1.mjs` accessor/getter hazard on encode and unreferenced orphan nodes on decode
- **Locations:** `calibration/region-lab/lib/pgcpu1-evidence-dag-v1.mjs:14-16` and `:53`
- **Defects (reproduced in Probe `P04`):**
  1. **D4a — Accessor invocation on encode:** Unlike `pgcpu1-acquisition-plan-v1.mjs:13`, `encodeEvidenceDagV1` reads `v.type`, `v.data`, and `Object.entries(v)` directly without checking `Object.getOwnPropertyDescriptor(v, k)` (`'value' in d`). An enumerable getter on an input object is executed during encoding.
  2. **D4b — Orphan/unreferenced nodes accepted on decode:** Line 53 checks `table.size === p.nodes.length` (tautological after deduplicating IDs at line 39) rather than verifying every node in `p.nodes` is reachable from `p.root`, permitting unreferenced nodes (`500,000` B in `P04`) to be smuggled inside an accepted DAG.
- **Required fix:** Check own data descriptors (`'value' in desc`) before reading properties in `encodeEvidenceDagV1`, reject extra unexpected top-level keys on `pgcpu1-evidence-dag-gzip-v1` / `pgcpu1-evidence-dag-v1` (and null/non-object JSON inputs cleanly), and verify exact reachability from `p.root` (`reachable.size === p.nodes.length`) in `decodeEvidenceDagV1`.

### D5 (P2) — Native host `serial < 1024` cap mismatch vs JS `pipe-v8` (`serial < 2048`), amplified by per-lease `descendant-page` RPCs
- **Locations:** `calibration/region-lab/native/pgcpu1-acquisition-private-host-v7.cs:478` vs `calibration/region-lab/lib/pgcpu1-acquisition-private-pipe-v8.mjs:139`
- **Defect:** `collectHeldDescendantLedgerV1` issues at least one `descendant-page` RPC for every lease (including all 75 `power-helper` leases) plus extra pages for multi-descendant Jobs. Even in the synthetic 1-poll-per-helper 73s+5s fixture (`P01`), total pipe RPCs already reach **`794`** (`79` `descendant-page` RPCs alone), leaving only `230` RPCs below `private-host-v7.cs:478`'s `serial < 1024` (`ENVELOPE`) cap while JS `pipe-v8.mjs:139` allows `serial < 2048`. Under real Windows 10ms polling across `initdb`, `pgctl-start`, `createdb`, and 75 `power-helper` runs, a normal 73s cell will exceed `1024` RPCs and fail `ENVELOPE`.
- **Required fix:** Align `private-host-v7.cs:478` with `pipe-v8.mjs:139` (`serial < 2048` — or larger bounded cap if needed for multi-poll real cells) so native and JS RPC limits do not contradict each other.

---

## 3. Verified Sound Areas & Qualification Boundaries

- **Private ledger, alias join, and graph (`pgcpu1-held-descendant-ledger-v1.mjs`, `pgcpu1-required-acquisition-seal-v2.mjs`):** Context/plan/policy/root/container binding, pagination immutability/progress, `TRACE_HELD_JOIN` inequalities (`openedQpc < exitQpc` and `exitQpc <= checkedQpc`), V2 preparation rules, postmaster ownership tree, duplicate epoch refusal, and adopted-postmaster alias verification (independently tested with **distinct** native capture `nonce`/`handleLeaseId` in `P01` and tampered `imageSha256` rejection in `P07`) all work as intended.
- **Runtime collector V3 (`pgcpu1-typed-runtime-collector-v3.mjs`):** Held descendant observations are explicitly labeled `origin: 'retained-native-held-proof'` with stages `'retained-open'` / `'retained-exit-check'` and cannot masquerade as live `before-exposure` / `after-drain` checkpoints (`P01`).
- **Pipeline & prior fixes (`session V6`, `parent V5`, `result V5`, `cell V6`, `campaign V7`):** Automatic mandatory seal, complete cleanup, exact context/window/cutoff/hash joins, failed-evidence retention, campaign stop without retry, and F1/F3/F5 + R1/R2/R3 preservation all pass (`P01`, `P06`, `P07`, and `13/13` regressions).
- **Synthetic sizing assessment:** Independently observed `1,723,749 B` (~1.64 MiB) on the small 3-descendant fixture and `2,761,993 B` (~2.63 MiB) on the 11-descendant / 9-DLL-per-root fixture under 16 MiB, with lossless JSON/hash reconstruction. These are **synthetic offline measurements only** and do **not** establish real Windows multi-DLL trace headroom, native capture reliability, ABI, containment, or timing qualification.

---

## 4. Exact Next Task (Do Not Start Implementation Here)

1. **Codex (implementation owner) fixes D1–D5** (source-only, preserving all `282` prior pins and existing tests), adds focused regressions + mutation checks covering V7 3-source pipe pins, native cutoff/wake cleanup and bounded `Seal()` drain (TEXT-only), DAG decode 16 MiB unique-node / depth / accessor / orphan bounds, and aligned RPC serial cap, and returns a fresh exact inventory for narrow independent re-review.
2. **Only after narrow re-review accepts D1–D5 source-only:** assemble and independently review the complete inactive qualification package (transitive 3-source native build manifest, exact V8/V6/V5/V6/V7 entry closure, Windows executable/command/DLL role pins, TDH schemas/path aliases, and refreshed exposure audit) **before** any separately authorized native compilation, binary freeze, or physical qualification.
