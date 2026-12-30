# Region Lab Stage 8 (M4): Inactive Qualification Package Review V4

- **Date:** 2026-12-06 (Asia/Dhaka)
- **Author:** Antigravity (solo; zero subagents; no independent acceptance claimed)
- **Status:** **`BLOCKED_REVIEW_ONLY`** (inactive source-only package; grants zero compilation, activation, execution, fitting, or attempt authority)
- **Exact Inactive Review 4 Packet:** `docs/REGION-LAB-QUALIFICATION-REVIEW4-2026-12-06.json`
  - **SHA-256:** `e259b320f441a4bc32503b66084a621156d15509334e4305f5a1a4b2d9819a59` (`46,867` bytes; **150 pinned inputs**)
- **Exact 6-file Review 4 Source Inventory (for independent re-review):** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-exposure-20261204/review4-20261206/source-inventory.json`
  - **Manifest SHA-256:** `185b7615eb5f5be43fa9d263d910e34d064a123f2a4f063c81d46d8809569bc9` (`5` new ESM files + `docs/REGION-LAB-QUALIFICATION-REVIEW4-2026-12-06.json`)
- **Audit Directory:** `docs/audit/region-lab-calibration-2026-11-28/pgcpu1-exposure-20261204/review4-20261206/` (under `EXPOSURE_SELF_OUTPUT`)
- **Program Status:** `S8-M4` remains **ACTIVE**; **Stage 8 remains INCOMPLETE**; historical measured accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**. Zero compilation, native execution, real Workers, PostgreSQL/SQL, ETW, preflight, receipt activation, fitting, measurements, commit, or push. **0 physical attempts.**

---

## 1. Progress Since Review 3 (`1b6d2287...`)

Three of Review 3's eight blockers are now **resolved source-only** (following the independently accepted R1/R2, R3, and D1–D5 source-only milestones):

1. **`TYPED_OBSERVER_NOT_COMPOSED_IN_CAMPAIGN_ENTRY` — RESOLVED:** Composed end-to-end across `pgcpu1-typed-campaign-session-v7.mjs`, `pgcpu1-typed-parent-entry-v6.mjs`, `pgcpu1-typed-campaign-result-v6.mjs`, `pgcpu1-typed-campaign-cell-v7.mjs`, and `pgcpu1-observed-campaign-v8.mjs`.
2. **`LEGACY_OBSERVER_COLLECTOR_CONTRACT_MISMATCH` — RESOLVED:** Replaced with typed `collector-v3`, `required-acquisition-seal-v2`, `held-descendant-ledger-v1`, `evidence-dag-v2`, and `typed-ownership-v2`.
3. **`PRIVATE_CONFIG_AND_DYNAMIC_IMPORT_TARGETS_UNBOUND` — RESOLVED (source-only):** All 15 entry roots and 124 transitive static files (including `pg/lib/client` via `nest-boilerplate/nest-boilerplate/package.json`) are hashed and reachability-verified with **0 unexpected unresolved imports**. Both dynamic loader targets are explicitly resolved (`pgcpu1-early-entry-v1.mjs` → `pgcpu1-authorized-thread-entry-v1.mjs`; `pgcpu1-owned-parent-bootstrap-v3.mjs` → `pgcpu1-typed-parent-entry-v6.mjs`), and exact eager prelude closures for `parent`, `worker`, and `sampler` pass the `observation-authority-v1` prelude-graph algorithm.

---

## 2. Transitive Native Build Closure, Host Config & Toolchain Findings

Read-only filesystem hashing (zero execution) across the 3 native targets (`build-manifest.json`, `pgcpu1-build-review-v4`):

| Assembly ID | Target / Arch | Sources (Pinned) | Build Status | Local Toolchain Status |
| :--- | :--- | :---: | :--- | :--- |
| `typed-observer-v3` | C# 5 `winexe` / `x64` | 5 `.cs` (`private-etw-host-v3`, `win32-etw-v5`, `tdh-evidence-emitter-v4`, `tdh-property-reader-v2`, `runtime-snapshot-v1`) | `NOT_BUILT_UNQUALIFIED` (`binarySha256: null`) | `csc.exe` + 4 .NET 4.0 x64 references present & hashed read-only |
| `acquisition-v8` | C# 5 `winexe` / `x64` | 3 `.cs` (`acquisition-private-host-v8`, `acquisition-kernel-v8`, `held-descendant-capture-v2`) | `NOT_BUILT_UNQUALIFIED` (`binarySha256: null`) | `csc.exe` + 4 .NET 4.0 x64 references present & hashed read-only |
| `runtime-thread-probe-v1` | C++ N-API `.node` / `x64` | 1 `.cc` (`pgcpu1-runtime-thread-v1.cc`) | `NOT_BUILT_UNQUALIFIED` (`binarySha256: null`) | **`MISSING_LOCAL_CPP_COMPILER`** (Node 24.14.1 `node_api.h` & `x64/node.lib` present in local `node-gyp` cache, but no `cl.exe`/`link.exe`/`clang++`/`g++` found) |

- **Exact 3-source closure verified:** `acquisition-host-config-review.json` (`pgcpu1-acquisition-host-config-v8`, `inactiveReviewOnly: true`) passes `verifyNativeDescendantClosureV1` (`sourceConsistent: true`, `compileAuthorized: false`, `executionAuthorized: false`) with exact on-disk SHA-256 hashes of `host-v8.cs`, `kernel-v8.cs`, `capture-v2.cs`, and `rpcBudget: { total: 16384, normal: 8192 }`.
- **Host tools hashed read-only:** `node.exe` (`v24.14.1`), `timing-r2-win32-power-status-v2.exe`, and PostgreSQL 17 (`initdb.exe`, `postgres.exe`, `pg_ctl.exe`, `createdb.exe`) are all present and hashed.
- **TDH catalog & path aliases (`tdh-catalog-readiness.json`):** Explicitly records `qualifiedCatalogAvailable: false`, `pathAliasesQualified: false`, `syntheticMetadataSubstituted: false` for provider `22fb2cd6-0e7b-422b-a0c7-2fad1fd0e716` (`Microsoft-Windows-Kernel-Process`). Real Windows `TdhGetEventInformation` metadata bytes, Windows build SHA-256, and `\Device\HarddiskVolume*` aliases must be captured during separately authorized physical qualification.
- **Execution-authority compatibility note (`readiness.json`):** `pgcpu1-execution-authority-v1.mjs:38` checks legacy role paths (`launch-binding`, `managed-cluster`, `broker-binary`) alongside the new typed roles; this must be reconciled when assembling the final executable package after compilation.

---

## 3. Refreshed Two-Pass Exposure Audit

The unchanged read-only exposure auditor (`scanPgCpu1Exposure` + `verifyPgCpu1ExposureSnapshot`) ran twice across the declared local roots:

- **Files enumerated:** `14,588`
- **JSON records parsed:** `1,682` (`2,343,993,976` JSON bytes)
- **Collisions / Ambiguities / Issues:** **`0 / 0 / 0`**
- **Stability:** **`stable: true`** (`inventorySha256`: `bbb6cb54518cd0a67b59cf770136bcf7d0ec32e583ee0177a1c67bd4fc92293a`; `snapshotSha256`: `b0cdc23103003266d39a1bf601a1118983257dc72788b58ec93cba9520c45ecc`)
- **Coverage boundary:** Local declared roots only (`externalObservationCoverage: false`); 9 qualification plans + 1 fitting plan have exact scoped coverage; 3 held-out seeds remain seed-only pending exact plans.

---

## 4. Truthful Remaining Blockers (`REVIEW4_BLOCKERS`)

1. `NATIVE_ASSEMBLIES_NOT_BUILT_OR_QUALIFIED`
2. `CPP_TOOLCHAIN_MISSING_FOR_NAPI_PROBE`
3. `QUALIFIED_TDH_CATALOG_AND_PATH_ALIASES_MISSING`
4. `BINARY_AND_FILE_ID_PINS_PENDING_BUILD`
5. `RUNTIME_DLL_THREAD_AND_CLEANUP_CLOSURE_UNQUALIFIED`
6. `EXECUTION_PACKAGE_NOT_REGISTERED`
7. `BUILD_AND_MEASUREMENT_NOT_AUTHORIZED`

---

## 5. Verification Evidence

- **ESM syntax checks:** `5/5` passed (`discover-qualification-v4`, `inactive-review-v4`, `qualification-review-v4`, `inactive-review-v4.test`, `check-pgcpu1-inactive-review-v4`).
- **Standalone V4 regressions:** `29/29` passed (`pgcpu1-inactive-review-v4.test.mjs`), including CLI `--verify-review` pass and CLI `--build` refusal.
- **Combined offline suite across all 23 explicit files (`test-files.json`):** **`596/596` passed** (`0` fail, `0` cancelled, `0` skipped, `0` todo; `combined-tests.log`).
- **Independent mutation checks (`check-pgcpu1-inactive-review-v4.mjs`):**
  - Initial run (`faults/`): `0/12` detected cleanly due to missing transitive sibling import (`pgcpu1-descendants-v2.mjs`) in temp copy; preserved honestly and fixed by rewriting relative lib imports in the temp mutated copy.
  - Second run (`faults-final/`): `11/12` detected; `V4-prelude-closure-guard` survived because `.pop()` removed `parent-bootstrap` itself (already caught earlier by `LOADER_PRELUDE`); preserved honestly and tightened test to remove a non-bootstrap eager dependency.
  - Final run (`faults-final2/`): **`12/12` JS-behavioral faults detected** (`12/12` strict `AssertionError`, `0` syntax/import/timeout).
- **Prior pin preservation:** **`316/316` prior pins exact** (`256` enumerated + `18` V3 + `8` R3 + `18` descendant-live + `16` accepted D1–D5) + Review 3 packet (`1b6d2287...`) exact (`0` mismatches; zero existing tests or frozen sources edited).

---

## 6. Next Step

1. **Codex narrow independent source-only review** of this Review 4 inactive qualification package (`source-inventory.json` SHA-256 `185b7615eb5f5be43fa9d263d910e34d064a123f2a4f063c81d46d8809569bc9`; packet `e259b320f441a4bc32503b66084a621156d15509334e4305f5a1a4b2d9819a59`).
2. **Resolve the local C++ x64 build-tools gap** (Visual Studio C++ Build Tools `cl.exe`/`link.exe` + Windows SDK for `pgcpu1-runtime-thread-v1.cc`) before requesting separate owner authorization to compile, freeze binaries, capture real Windows TDH/path-alias/NTFS-fileId/DLL closures, and run physical qualification.
