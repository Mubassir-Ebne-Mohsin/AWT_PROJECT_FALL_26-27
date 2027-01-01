# Region Lab Confirmatory — Windows Integration Design R1 (Source-Only, Inactive)

- **Date:** 2026-12-28
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`6/6` positive checks PASS, `10/10` negative mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r1/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Purpose & Pinned Baselines

This design defines the three contracts required to connect the independently reviewed **R1.2.3** confirmatory runtime to live Windows OS containment and file pinning **without** weakening any safety gate, timeout, or storage cap. No source files were modified and no native build, native load, process launch, Job Object creation, engine call, or physical execution occurred.

| Artifact | SHA-256 |
|---|---|
| R1.2.3 [`verification.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verification.json) | `d0af8d863f6ed8a5e68eb76cfcf395c19e727d8d0918ae06dbfc6aca9165d188` |
| R1.2.3 [`report`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-CONFIRMATORY-OBSERVER-WATCHDOG-R1.2.3.md) | `fdf0327a193af4c188b0430510b0877cbbeb01fbcbfedf12430b83d5f981f2dd` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) | `18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db` |
| Qualified V6 DLL (external read-only) | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` |
| V6 qual [`qual-result.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/qual-result.json) | `c50286fddae5f7470c821431e1bfa15dd1d152791f33143bcf0ee3cf3ce59311` |
| Pinned `csc.exe` (x64 v4.0.30319) | `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3` |
| Pinned `node.exe` | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` |
| Pinned power helper (`timing-r2-win32-power-status-v2.exe`) | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| This design [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/design.json) | `6b6d24d4d678042cd3280df74bcd3c57d52b0668e91a8de1439840e5a0fb8fff` |
| This design [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/verify-design.mjs) | `78be6e17d8d3d53609d6b58096d3e246b23484e10e7162a5fba2c6eddf3b9775` |
| This design [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/design-checks.json) | `3f1c1e3685119496c8cfbc85ab9296fede5db459f9e0d90ba407a219ceb6593b` |

## 2. Three Contracts

### Contract 1 — Windows Parent Watchdog & `OwnedHostTreeV6` Containment
- **Broker:** A thin, pinned 64-bit .NET Framework 4.0 CLR broker executable (to be compiled later under separate owner authorization with pinned `csc.exe`, zero C++/N-API toolchain) loads the **unchanged** qualified V6 DLL (`dc936f93...`) after verifying its SHA-256 and speaks NDJSON over stdin/stdout to R1.2.3's `parent-watchdog.mjs` / `runSupervisedOfflineSlot`.
- **Job Object limits (unchanged):** `flags = 0x2308` (`KILL_ON_JOB_CLOSE` mandatory), `jobCommitBytes = 268,435,456` (256 MiB), `processCommitBytes = 268,435,456` (256 MiB), `activeProcessLimit = 2`.
- **Child runtime & env:** Pinned `node.exe` (`58e74bf0...`) launched with `--max-old-space-size=128` (keeping V8 + runtime commit safely under the 256 MiB Job ceiling; qualification requires `PeakJobCommitBytes <= 201,326,592` B / 192 MiB), role descriptor passed as read-only JSON inside exclusive `ownedDirectory`, strict 4-var env (`SystemRoot`, `WINDIR`, `TEMP`, `TMP` inside `ownedDirectory`), argv `<= 32,766` chars.
- **Stdio & framing:** `NUL` stdin, `CREATE_NEW` + `FILE_SHARE_READ` stdout/stderr files; after child exit, broker reads stdout capped at `2,097,152` bytes (`+1` sentinel byte), validates UTF-8, and emits a single `event.frame` on `exit` with no paths or commands on transport.
- **Dual-timer & protocol:** Parent clock (`process.hrtime.bigint()`, monotonic latched) is authoritative (`45,000 ms` work, `30,000 ms` cleanup, `300,000 ms` offline slot, `75,000 ms` reserve). Broker runs a secondary timer matching those bounds, polls `OwnedTree` every `10 ms` when idle, never reads `ExitCode` before `HasExited`, removes `ownedDirectory` only after `CloseVerified()`, and corroborates removal via `stat + readdir`. Progress events never extend deadlines; delayed wakeups never extend cleanup.
- **Commands / events:** `open_suspended`, `resume`, `snapshot`, `terminate_tree`, `release`, `verify_bindings` ↔ `suspended_ready`, `tree_change`, `exit`, `broker_error`, all correlated by `token`.
- **Fail-closed:** Broker crash/disconnect retains `study.lock.json`, marks `CLEANUP_UNCERTAIN`, relies on kernel `KILL_ON_JOB_CLOSE` to tear down children, and blocks continuation/retry. Synthetic-only guards remain locked in R1.2.3; a future post-R1.2.3 candidate will require a module-private `WeakMap` registry with `liveWin32Qualified === true` and pre-/post-role `port.verify()` re-hashing V6 DLL, `node.exe`, broker, power helper, and protected `v2/` engine sources.

### Contract 2 — Windows `CreateFileW(FILE_SHARE_READ)` Protected-File Pin Provider
- **Why Node alone cannot enforce it:** On Windows, libuv's `fs.openSync(p, 'r')` opens with `FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE`, which allows concurrent delete, rename, and write.
- **Win32 contract (`RL_SV_CONFIRMATORY_COLLECTION_PIN_V1`):** A pinned 64-bit .NET Framework 4.0 helper (compiled later via pinned `csc.exe`) calls:
  - `CreateFileW(canonicalColPath, dwDesiredAccess: 0x80000000 [GENERIC_READ], dwShareMode: 0x00000001 [FILE_SHARE_READ], OPEN_EXISTING [3], 0x00200080 [FILE_FLAG_OPEN_REPARSE_POINT | FILE_ATTRIBUTE_NORMAL])` — strictly **no** `FILE_SHARE_WRITE` and **no** `FILE_SHARE_DELETE`.
  - Verifies non-reparse status + identity via `GetFileInformationByHandle` and `GetFinalPathNameByHandleW` equal to `canonicalColPath`.
  - Pairs with a read-only Node `fd` (compatible under Windows sharing matrix) matching `(dev, ino, size)`, returning `PIN_INTACT_CONFIRMED` across `AFTER_OPEN`, `BEFORE_UNLINK`, and `AFTER_UNLINK`.
  - **Honest attribute-write disclosure:** `FILE_SHARE_READ` blocks `DELETE`/unlink/rename and `FILE_WRITE_DATA`/`FILE_APPEND_DATA`. Metadata/attribute changes (`FILE_WRITE_ATTRIBUTES`) are detected independently via `GetFileInformationByHandle`, `lstatSync`, and full collection SHA-256 re-hash.
- **Synchronous bridge (`storage-store.mjs:disposeAfterVerifiedCommit`):** `worker_threads` + `SharedArrayBuffer` + `Atomics.wait` capped at **`5,000 ms`** per call, plus a **`30,000 ms`** helper-side self-destruct watchdog. On timeout or helper crash: fail closed, do **not** unlink raw stdout, retain the durable write-ahead raw reservation and `study.lock.json`.
- **Trust gate:** Module-private `TRUSTED_PIN_PROVIDERS` WeakMap requiring `liveWin32Qualified === true`, `syntheticTestOnly === false`, `guaranteesNonDeletableReadLock === true`, `guaranteesNonWritableReadLock === true`.

### Contract 3 — Bounded OS Qualification & Staged Promotion Gates
Host preconditions (unchanged): `x64`, `>= 2,048 MiB` pre-launch / `>= 1,536 MiB` during RAM, `>= 4` logical CPUs, `AC Online`, `500 ms` monitor / `1,000 ms` max gap, `<= 64 MiB` artifact cap, `automaticRetry: false`, verifier limits `180/180/180/30/120 s`, `256 MiB`, concurrency `1`.

| Suite | Cases | Pass Criterion (Summary) |
|---|---|---|
| Watchdog / V6 OS qual | `W-Q1`..`W-Q8` | `W-Q1` clean `<= 2 MiB` frame & `tempRemoved`; `W-Q2` hung role killed at `45 s`, empty job `<= 30 s`; `W-Q3` grandchild killed before `CloseVerified()`; `W-Q4` 3rd process blocked (`ActiveProcessLimit=2`); `W-Q5` `> 2 MiB` frame rejected; `W-Q6` broker crash triggers `KILL_ON_JOB_CLOSE` + retains `study.lock.json`; `W-Q7` `PeakJobCommitBytes <= 192 MiB` (`--max-old-space-size=128`); `W-Q8` pre/post `port.verify()` tamper rejected. |
| Win32 Pin OS qual | `P-Q1`..`P-Q6` | `P-Q1` `FILE_SHARE_READ` + matching Node `fd`; `P-Q2` concurrent `unlinkSync` blocked; `P-Q3` concurrent `renameSync` blocked; `P-Q4` concurrent write/truncate blocked; `P-Q5` reparse/junction rejected; `P-Q6` crash/timeout preserves raw stdout, clean `release()` unlocks. |
| Live Producer Smoke | `E-Q1`..`E-Q3` | `E-Q1` single-record `simulateRegionalV2` C/M & C/D parity + P13 8-key metrics `<= 1,074 B`; `E-Q2` `< 1,000` successes `p95Ms: null` → `PRODUCER_METRICS_INVALID` `<= 748 B`; `E-Q3` runs inside V6 Job with `PeakJobCommitBytes <= 192 MiB`. |

**Staged authorization order:** (1) Independent review of this design → (2) separate authorization to compile & qualify CLR V6 broker + Win32 pin helper (disposable temp dirs, 1 attempt each) → (3) separate authorization for live producer smoke (`E-Q1..E-Q3`) → (4) fresh INACTIVE confirmatory packet replacing frozen `BLOCKED` P12 → (5) per-batch authorization for physical `fit-1`, `fit-2`, `heldout-1..3`, and `offline-1..2`.

## 3. Gaps Between R1.2.3 and Qualified V6 Host (`GAP-1`..`GAP-9`)

| ID | Severity | Area | Source Reference | Resolution | Cases |
|---|---|---|---|---|---|
| `GAP-1` | HIGH | Runtime ABI boundary | [`OwnedHostTreeV6.cs:245`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L245) | Pinned 64-bit CLR broker loading unchanged V6 DLL over NDJSON | `W-Q1`, `W-Q8` |
| `GAP-2` | HIGH | Stdio transport vs bounded frame | [`parent-watchdog.mjs:136`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L136) | Bounded `2 MiB + 1 B` stdout read emitted as single `event.frame`, no paths | `W-Q1`, `W-Q5` |
| `GAP-3` | HIGH | Sync/polling vs async protocol | [`OwnedHostTreeV6.cs:492`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L492) | `10 ms` poll loop, guard `ExitCode` on `HasExited`, dual timers, verified temp delete | `W-Q2`, `W-Q3`, `W-Q6` |
| `GAP-4` | MEDIUM | 4-var env & argv ceiling | [`OwnedHostTreeV6.cs:316`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L316) | Role JSON inside `ownedDirectory`; minimal 4-var env | `W-Q1` |
| `GAP-5` | HIGH | Synthetic-only guard lock | [`parent-watchdog.mjs:44`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L44) | Future `WeakMap` `liveWin32Qualified` registry + pre/post `port.verify()` | `W-Q8` |
| `GAP-6` | HIGH | 256 MiB committed RAM cap | [`OwnedHostTreeV6.cs:248`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L248) | Child `--max-old-space-size=128`, enforce `PeakJobCommitBytes <= 192 MiB` | `W-Q1`, `W-Q7`, `E-Q3` |
| `GAP-7` | CRITICAL | No live Win32 pin provider | [`storage-store.mjs:739`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L739) | Pinned CLR `CreateFileW(GENERIC_READ, FILE_SHARE_READ)` helper + paired Node `fd` | `P-Q1`..`P-Q6` |
| `GAP-8` | HIGH | No live `completionObserver` | [`runner.mjs:1126`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/runner.mjs#L1126) | Outer standalone supervisor enforcing `<= 5,000 ms` post-ack + grant publication | `W-Q1`, `W-Q2` |
| `GAP-9` | MEDIUM | Sync pin API vs async IPC | [`storage-store.mjs:1423`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L1423) | `worker_threads` + `Atomics.wait(5000 ms)` + `30 s` helper self-destruct watchdog | `P-Q6` |

## 4. Offline Design Verification (`design-checks.json`)
- **Positive checks (`6/6 PASS`):** `design_schema_and_invariants`, `baseline_repo_pins_match_disk`, `gap_source_refs_exist_on_disk`, `owned_host_v6_cs_constants_match_design`, `p12_inactive_and_37_pins_intact`, `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`).
- **Negative design mutations (`10/10 REJECTED`):** `enable_native_compilation`, `nonzero_attempts_authorized`, `weaken_engine_wall_timeout`, `add_file_share_delete`, `allow_file_share_write`, `drop_kill_on_job_close`, `raise_active_process_limit`, `lower_ram_gate`, `mismatch_v6_dll_hash`, `drop_gap_entry`.

## 5. Next Step
Stop after this design handoff. Ready for **independent read-only review** of this design before requesting separate authorization to compile/qualify the CLR V6 broker and Win32 pin helper in disposable temporary directories.
