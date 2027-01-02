# Region Lab Confirmatory — Windows Integration Design R2 (Source-Only, Inactive)

- **Date:** 2026-12-28
- **Supersedes:** [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R1.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R1.md) (preserved unchanged on disk)
- **Status:** **`DESIGN_ONLY_INACTIVE`** (`verify-design.mjs`: **`7/7` positive checks PASS incl. `3/3` synthetic protocol tests in `154.62 ms`**, **`14/14` negative design mutations REJECTED**)
- **Audit directory:** [`docs/audit/region-lab-calibration-windows-integration-design-r2/`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/)
- **Scope disclosures:** `liveOsEnforcement: UNVERIFIED` · `liveProducerCompatibility: UNVERIFIED` · `nativeCompiled: false` · `nativeLoaded: false` · `realProcessesSpawned: false` · `jobObjectsCreated: false` · `attemptsAuthorized: 0` · `automaticRetry: false` · frozen P12 inactive (`a72af3d5...`, `37/37` pins, `6/6` templates, `runs/` & `attempts/` absent). Option C storage policy remains the only owner-approved policy change.

## 1. Before / After — Design R1 Independent Review Findings

Independent read-only review of Design R1 blocked Windows compilation and qualification on three specific gaps. Design R2 closes all three at the design contract level with explicit event ordering, failure semantics, and pure in-memory synthetic protocol tests:

| Finding | Design R1 (Gap) | Design R2 (Correction) | Gap / Case |
|---|---|---|---|
| **1. Startup deadline armed too late** | `parent-watchdog.mjs:156-162` called `port.verify()` and `port.openSuspended()` **before** `arm(workEnd)`. A broker that stalled before sending `suspended_ready` bypassed the parent timer. | Explicit **`S1..S6`** startup ordering: enter `LAUNCHING` and arm independent `arm(workEnd)` **before** `port.verify()` / `openSuspended()`. Expiry kills the broker (triggering kernel `KILL_ON_JOB_CLOSE`), returns `{ ok: false, clean: false, reason: 'STARTUP_DEADLINE_EXCEEDED' }`, and retains `study.lock.json`. Transition `LAUNCHING -> WORK` preserves the original `workEnd`. | `GAP-10` / `W-Q9` |
| **2. Ambiguous cleanup & release ordering** | `parent-watchdog.mjs:106-113` required `complete(proof)` (including `tempRemoved === true`) before `job.release()`, while R1 stated `ownedDirectory` is removed only after `CloseVerified()` without specifying handle closure ownership or what `release()` finalizes. | Explicit **`C1..C6`** cleanup ordering: broker verifies `HasExited` (`C1`), reads bounded stdout & closes stdio (`C2`), calls `OwnedTree.CloseVerified()` closing `hJob`/`hProcess`/`hThread` (`C3`), **only then** deletes `ownedDirectory` and corroborates via `stat + readdir` (`C4`), and only after `complete(proof) === true` does parent call `job.release()` to finalize broker session correlation only (`C5`). Disconnects before `C3`, between `C3`–`C4`, or between `C4`–`C5` all fail closed and retain `study.lock.json` (`C6`). | `GAP-11` / `W-Q10` |
| **3. Pin-helper post-deletion & release error rules** | `storage-store.mjs:1584` unlinks raw stdout before post-deletion pin checks (`AFTER_UNLINK` at `:1709`, `AFTER_UNCERTAIN_UNLINK`, `AFTER_UNLINK_RECOVERY` at `:1775`), so a crash after deletion cannot preserve raw stdout. Line `:1824` swallowed `pin.release()` exceptions in `finally`. | Explicit **three-phase failure matrix**: Phase 1 (pre-deletion) preserves raw stdout + reservation + lock; Phase 2 (post-deletion) **never** claims raw stdout preserved (`rawDeleted: true` or `null`), retains reservation conservatively + lock, requires manual hash audit; Phase 3 (`pin.release()`) **forbids** swallowing exceptions, force-kills helper, sets `pinReleaseFailed: true`, retains lock, returns `FAILED`, `eligibleForContinuation: false`. | `GAP-12` / `P-Q7`..`P-Q9` |

## 2. Pinned Baselines & Design R2 Artifact Hashes

No existing source files, Design R1 artifacts, R1.2.3 artifacts, `OwnedHostTreeV6.cs`, frozen P12, prior audits, or Stage 8/9 evidence were modified.

| Artifact | SHA-256 |
|---|---|
| Design R1 [`REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R1.md`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-WINDOWS-INTEGRATION-DESIGN-R1.md) (preserved) | `01ebacbd417ed46afe737f44fbe4928813c889aebb467a8589d99f65c9b4786c` |
| Design R1 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/design.json) (preserved) | `6b6d24d4d678042cd3280df74bcd3c57d52b0668e91a8de1439840e5a0fb8fff` |
| Design R1 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/verify-design.mjs) (preserved) | `78be6e17d8d3d53609d6b58096d3e246b23484e10e7162a5fba2c6eddf3b9775` |
| Design R1 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r1/design-checks.json) (preserved) | `3f1c1e3685119496c8cfbc85ab9296fede5db459f9e0d90ba407a219ceb6593b` |
| R1.2.3 [`verification.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-confirmatory-observer-watchdog-r1.2.3/verification.json) | `d0af8d863f6ed8a5e68eb76cfcf395c19e727d8d0918ae06dbfc6aca9165d188` |
| R1.2.3 [`report`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/REGION-LAB-CALIBRATION-CONFIRMATORY-OBSERVER-WATCHDOG-R1.2.3.md) | `fdf0327a193af4c188b0430510b0877cbbeb01fbcbfedf12430b83d5f981f2dd` |
| [`OwnedHostTreeV6.cs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs) | `18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db` |
| Qualified V6 DLL (external read-only) | `dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a` |
| V6 qual [`qual-result.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-qual/qual-result.json) | `c50286fddae5f7470c821431e1bfa15dd1d152791f33143bcf0ee3cf3ce59311` |
| Pinned `csc.exe` (x64 v4.0.30319) | `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3` |
| Pinned `node.exe` | `58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f` |
| Pinned power helper (`timing-r2-win32-power-status-v2.exe`) | `78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91` |
| Frozen P12 `packet.json` / `approval.confirmatory.json` / `verification.json` | `a72af3d5...` / `b243cdf4...` / `6534b2d8...` |
| **R2 [`design.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design.json)** | `7f7f62a8ed9ef0535457abc54bd61b998e035a29d0c7036f86fa7e9b37f539ce` |
| **R2 [`design-r2-protocol.test.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design-r2-protocol.test.mjs)** | `5a3ebba3b44ec7bca8a3db213d4c8ee7e37adc0bb04a3726ac5b61a60835eb35` |
| **R2 [`verify-design.mjs`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/verify-design.mjs)** | `de9948e5267912e626332e573e8bb52ce1beb13a87d55ea51437922c0be3d921` |
| **R2 [`design-checks.json`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-calibration-windows-integration-design-r2/design-checks.json)** | `e215ce37397c51422bb34aab4e1bc56f566fc422227f71fa0739be63cb3e84ea` |

## 3. Contract 1 — Watchdog Startup (`S1..S6`) & Cleanup (`C1..C6`)

Base V6 containment parameters remain unchanged from R1: pinned 64-bit .NET Framework 4.0 CLR broker loading unchanged V6 DLL (`dc936f93...`), Job limits `0x2308` (`KILL_ON_JOB_CLOSE`), `268,435,456` B commit cap (child `--max-old-space-size=128`, `PeakJobCommitBytes <= 201,326,592` B / 192 MiB), `ActiveProcessLimit = 2`, strict 4-var env (`SystemRoot`, `WINDIR`, `TEMP`, `TMP`), argv `<= 32,766` chars, `NUL` stdin, `CREATE_NEW` + `FILE_SHARE_READ` stdio files, `<= 2,097,152` B `event.frame`, NDJSON correlated by `token`, dual timers (`45,000 ms` work / `30,000 ms` cleanup), and module-private `WeakMap` live registration (`liveWin32Qualified === true`).

### Startup Ordering (`S1..S6`)

| Step | Owner | Action |
|---|---|---|
| **`S1`** | Parent | Validate `clock.end - start >= 75,000` and compute `workEnd = Math.min(clock.end, start + 45,000)`. |
| **`S2`** | Parent | Enter state **`LAUNCHING`** and arm independent parent deadline **`arm(workEnd)` BEFORE** `port.verify()` or `port.openSuspended()`. |
| **`S3`** | Parent | Call `await port.verify()` under the pre-armed `workEnd` deadline. |
| **`S4`** | Parent + Broker | Call `await port.openSuspended(...)` awaiting `suspended_ready`. Expiry kills the broker (triggering kernel `KILL_ON_JOB_CLOSE`), retains `study.lock.json`, and resolves `{ ok: false, clean: false, reason: 'STARTUP_DEADLINE_EXCEEDED' }`. |
| **`S5`** | Parent | Validate job identity (`assignedBeforeResume`, `killOnClose`, `dllSha256`, `token`), V6 limit readback, and `clock.nowMs() < workEnd`. |
| **`S6`** | Parent | Transition `LAUNCHING -> WORK` **keeping the original `workEnd` unchanged** (never re-arming a fresh 45,000 ms window) and call `await job.resume(receive)`. |

### Cleanup Ordering (`C1..C6`)

| Step | Owner | Action |
|---|---|---|
| **`C1`** | Broker | Confirm `OwnedTree.HasExited === true` (invoking `OwnedTree.Kill()` first if needed; never read `ExitCode` before `HasExited === true`). |
| **`C2`** | Broker | Read bounded child stdout (`<= 2,097,152 + 1` sentinel byte), validate UTF-8, and close stdout/stderr file handles. |
| **`C3`** | Broker | Call `OwnedTree.CloseVerified()`, closing `hJob`, `hProcess`, and `hThread` and verifying `active == 0`, `pids == []`, then emit `nativeHandlesClosed: true`. |
| **`C4`** | Broker | **Only after `C3` succeeds**, remove exclusive per-role `ownedDirectory` and corroborate absence via `stat + readdir` before reporting `tempRemoved: true`. Only now may parent `complete(proof)` return `true`. |
| **`C5`** | Parent + Broker | After `complete(proof) === true` and within `cleanupEnd`, parent calls `job.release()`, which finalizes broker session correlation **only** (`{ released: true }`). It **must not** close native handles or delete `ownedDirectory`. |
| **`C6`** | Parent | Any disconnect, timeout, or error **before `C3`**, **between `C3` and `C4`**, or **between `C4` and `C5`** fails closed (`{ ok: false, clean: false }`), retains `study.lock.json`, and blocks continuation and retry. |

## 4. Contract 2 — Three-Phase Pin-Helper Failure Semantics

Base Win32 pin parameters remain unchanged from R1: `CreateFileW(GENERIC_READ [0x80000000], FILE_SHARE_READ [0x00000001], OPEN_EXISTING [3], FILE_FLAG_OPEN_REPARSE_POINT | FILE_ATTRIBUTE_NORMAL [0x00200080])`, `GetFileInformationByHandle` + `GetFinalPathNameByHandleW`, paired read-only Node `fd` (`dev`, `ino`, `size`), `worker_threads` + `SharedArrayBuffer` + `Atomics.wait(5,000 ms)`, `30,000 ms` helper self-destruct watchdog, and honest `FILE_WRITE_ATTRIBUTES` disclosure.

| Phase | Source Anchor (`r1.2.3/storage-store.mjs`) | Raw Stdout State | `rawDeleted` | Cleanup Outcome | Reservation | `disposed` | `study.lock.json` | Batch / Grant | Manual Audit |
|---|---|---|---|---|---|---|---|---|---|
| **Phase 1: Pre-deletion** (`AFTER_OPEN`, `BEFORE_UNLINK`) | Before line `1584` (`unlinkSync`) | **`PRESERVED`** | `false` | `RAW_STILL_PRESENT` | Retained | `false` | Retained | `FAILED` / none | No |
| **Phase 2: Post-deletion** (`AFTER_UNLINK`, `AFTER_UNCERTAIN_UNLINK`, `AFTER_UNLINK_RECOVERY`) | Lines `1709`, `1775` (after `unlinkSync`) | **Deleted or uncertain (never claimed preserved)** | `true` or `null` | `POST_UNLINK_PIN_BREACHED_RAW_DELETED` or `UNLINK_ERROR_RAW_STATE_UNCERTAIN_PIN_BREACHED` | Retained conservatively | `false` | Retained | `FAILED` / none | **Yes (disk hash audit)** |
| **Phase 3: During `pin.release()`** | Line `1824` (`finally` — **must not swallow**) | Unchanged by release error | Prior value | Helper force-killed; `pinReleaseFailed: true` | Prior value | Prior value (batch fails) | **Retained** | `FAILED` / `eligibleForContinuation: false` / none | **Yes** |

## 5. Complete Gap Matrix (`GAP-1`..`GAP-12`)

| ID | Severity | Area | Source Reference | Resolution Summary | Cases |
|---|---|---|---|---|---|
| `GAP-1` | HIGH | Runtime ABI boundary | [`OwnedHostTreeV6.cs:245`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L245) | Pinned 64-bit CLR broker loading unchanged V6 DLL over NDJSON | `W-Q1`, `W-Q8` |
| `GAP-2` | HIGH | Stdio transport vs bounded frame | [`parent-watchdog.mjs:136`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L136) | Bounded `2 MiB + 1 B` stdout read emitted as single `event.frame`, no paths | `W-Q1`, `W-Q5` |
| `GAP-3` | HIGH | Sync/polling vs async protocol | [`OwnedHostTreeV6.cs:492`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L492) | `10 ms` poll loop, guard `ExitCode`, dual timers, `C3` then `C4` | `W-Q2`, `W-Q3`, `W-Q6`, `W-Q10` |
| `GAP-4` | MEDIUM | 4-var env & argv ceiling | [`OwnedHostTreeV6.cs:316`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L316) | Role JSON inside `ownedDirectory`; minimal 4-var env | `W-Q1` |
| `GAP-5` | HIGH | Synthetic-only guard lock | [`parent-watchdog.mjs:44`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L44) | Future `WeakMap` `liveWin32Qualified` registry + pre/post `port.verify()` | `W-Q8` |
| `GAP-6` | HIGH | 256 MiB committed RAM cap | [`OwnedHostTreeV6.cs:248`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs#L248) | Child `--max-old-space-size=128`, enforce `PeakJobCommitBytes <= 192 MiB` | `W-Q1`, `W-Q7`, `E-Q3` |
| `GAP-7` | CRITICAL | No live Win32 pin provider | [`storage-store.mjs:739`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L739) | Pinned CLR `CreateFileW(GENERIC_READ, FILE_SHARE_READ)` helper + paired Node `fd` | `P-Q1`..`P-Q6` |
| `GAP-8` | HIGH | No live `completionObserver` | [`runner.mjs:1126`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/runner.mjs#L1126) | Outer standalone supervisor enforcing `<= 5,000 ms` post-ack + grant publication | `W-Q1`, `W-Q2` |
| `GAP-9` | MEDIUM | Sync pin API vs async IPC | [`storage-store.mjs:1423`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L1423) | `worker_threads` + `Atomics.wait(5000 ms)` + `30 s` helper watchdog | `P-Q6`..`P-Q9` |
| **`GAP-10`** | **HIGH** | **Startup deadline armed too late** | [`parent-watchdog.mjs:155`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L155) | **`S1..S6`: arm `workEnd` before `port.verify()`/`openSuspended()`; preserve `workEnd` into `WORK`** | **`W-Q9`** |
| **`GAP-11`** | **HIGH** | **Ambiguous cleanup/release order** | [`parent-watchdog.mjs:106`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/parent-watchdog.mjs#L106) | **`C1..C6`: broker `CloseVerified()` → remove temp → `job.release()` session only; disconnect fails closed** | **`W-Q10`** |
| **`GAP-12`** | **CRITICAL** | **Pin post-delete & swallowed release** | [`storage-store.mjs:1824`](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.3/storage-store.mjs#L1824) | **Three-phase matrix: pre-delete preserves raw; post-delete never claims preserved; `pin.release()` never swallowed** | **`P-Q7`..`P-Q9`** |

## 6. Contract 3 — Qualification Matrix (`22` Cases)

Host preconditions (unchanged): `x64`, `>= 2,048 MiB` pre-launch / `>= 1,536 MiB` during RAM, `>= 4` logical CPUs, `AC Online`, `500 ms` monitor / `1,000 ms` max gap, `<= 64 MiB` artifact cap, `automaticRetry: false`, verifier limits `180/180/180/30/120 s`, `256 MiB`, concurrency `1`.

| Suite | Cases | Key Pass Criteria |
|---|---|---|
| Watchdog / V6 OS qual (`10`) | `W-Q1`..`W-Q10` | `W-Q1`–`W-Q8` unchanged from R1 (`W-Q1` clarifies temp removed after `CloseVerified()`); **`W-Q9`** broker stall before `suspended_ready` killed by pre-armed `workEnd` timer (`STARTUP_DEADLINE_EXCEEDED`, `clean: false`, lock retained); **`W-Q10`** clean `C1->C2->C3->C4->C5` passes and disconnects before `C3`, between `C3`–`C4`, and between `C4`–`C5` all fail closed with lock retained. |
| Win32 Pin OS qual (`9`) | `P-Q1`..`P-Q9` | `P-Q1`–`P-Q6` cover `FILE_SHARE_READ`, sharing violations, reparse rejection, and clean `release()`; **`P-Q7`** Phase 1 pre-deletion crash/timeout preserves raw stdout (`rawDeleted: false`, `RAW_STILL_PRESENT`); **`P-Q8`** Phase 2 post-deletion crash/timeout never claims raw preserved (`rawDeleted: true`/`null`, reservation + lock retained, `disposed: false`, manual audit); **`P-Q9`** Phase 3 `pin.release()` throw/timeout is not swallowed, force-kills helper, sets `pinReleaseFailed: true`, retains lock, returns `FAILED`, `eligibleForContinuation: false`. |
| Live Producer Smoke (`3`) | `E-Q1`..`E-Q3` | `E-Q1` C/M & C/D parity + P13 8-key metrics `<= 1,074 B`; `E-Q2` `< 1,000` successes `p95Ms: null` → `PRODUCER_METRICS_INVALID` `<= 748 B`; `E-Q3` inside V6 Job with `PeakJobCommitBytes <= 192 MiB`. |

**Staged authorization order:** (1) Independent read-only review of this Design R2 → (2) separate authorization to implement live post-R1.2.3 candidate changes for `GAP-1..GAP-12` and compile/qualify CLR V6 broker + Win32 pin helper (disposable temp dirs, 1 attempt each, no auto-retry) → (3) separate authorization for live producer smoke (`E-Q1..E-Q3`) → (4) fresh INACTIVE confirmatory packet replacing frozen `BLOCKED` P12 → (5) per-batch authorization for physical `fit-1`, `fit-2`, `heldout-1..3`, and `offline-1..2`.

## 7. Offline Verification & Preservation (`design-checks.json`)

- **Command:** `node --max-old-space-size=256 docs/audit/region-lab-calibration-windows-integration-design-r2/verify-design.mjs`
- **Positive checks (`7/7 PASS`):**
  1. `design_schema_and_invariants`
  2. `baseline_repo_pins_match_disk` (incl. all 4 Design R1 files, R1.2.3, `OwnedHostTreeV6.cs`, V6 qual/DLL, `csc.exe`, `node.exe`, power helper, frozen P12)
  3. `gap_source_refs_exist_on_disk` (incl. exact content anchors for `GAP-10`, `GAP-11`, `GAP-12` — note initial run caught `AFTER_UNLINK` at line `1709` vs `1705` and `pin.release()` at `1824` vs `1822`, fixed before passing run)
  4. `owned_host_v6_cs_constants_match_design`
  5. `p12_inactive_and_37_pins_intact` (`37/37` pins, `6/6` inactive templates, `authorized: false`, `attemptsAuthorized: 0`, `runs/` & `attempts/` absent)
  6. `preservation_archives_protected_v9_empirical_design` (`14` archives / `365` files, `599` protected, V6 DLL, `21` V9 pins, `912` records, `empirical-analysis.json`, slot-3 absent, confirmatory `verify-design.mjs` `27/27` & `45/45`)
  7. `synthetic_protocol_tests_r2` (`3/3 PASS` strict TAP, `parentElapsedMs: 154.62 ms <= 30,000 ms`, `256 MiB`, concurrency `1`)
- **Negative in-memory design mutations (`14/14 REJECTED`):** all 10 from R1 plus `arm_timer_after_open_suspended`, `temp_removed_before_close_verified`, `swallow_pin_release_error`, and `claim_raw_preserved_after_unlink`.

## 8. Next Step

Stop after this design handoff. Ready for **independent read-only review** of Design R2 before requesting separate authorization to build and qualify the CLR V6 broker, Win32 pin helper, and post-R1.2.3 live candidate.
