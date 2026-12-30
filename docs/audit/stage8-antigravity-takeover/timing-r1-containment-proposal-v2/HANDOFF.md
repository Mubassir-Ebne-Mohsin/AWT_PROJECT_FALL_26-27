# Stage 8 Revised Win32 Containment Addendum (V2) Handoff

**Date:** 2026-11-30  
**HEAD:** `f22701d` (all local/uncommitted; zero compilation, zero broker binary created/executed, zero physical timing run, zero SQL, zero commit/push)  
**Revised exact proposal packet:** `calibration/region-lab/timing-feasibility-r1-win32-containment-v2.proposed.json`  
**New Proposal SHA-256:** `8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b`  
**Status:** `proposed-not-approved-not-executable` (`attemptsAuthorized: 0`, `physicalTimingCampaignAuthorized: false`)  
**Supersedes (preserved byte-for-byte):** `calibration/region-lab/timing-feasibility-r1-win32-containment.proposed.json` (`SHA-256: 7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`)  
**Parent approved packet:** `calibration/region-lab/timing-feasibility-r1.proposed.json` (`SHA-256: d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a`)  
**Exclusive audit artifact:** `docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/containment-proposal-v2-checks.json` (`SHA-256: 0adb8b53deae558a295ef9b64c2a26f82e443d84425c9020f9fca5b2f1c1c177`)

---

## 1. Resolution of Codex V3 Review (`docs/ANTIGRAVITY-TIMING-R1-V3-REVIEW.md`)

1. **Preserved V3 and original proposal `7126a0ad...` byte-for-byte:** Created a separate V2 proposal JSON, guide, and exclusive verification runner/audit without touching any V1, V2, or V3 code, proposal, or audit.
2. **Verified supported compiler path, flags & C# 5 source compatibility:**
   - Selected installed Windows built-in `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` (`Microsoft (R) Visual C# Compiler version 4.8.9221.0 for C# 5`, SHA-256 `46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00`).
   - Verified supported flags via source-free read-only probe: `["/nologo", "/target:exe", "/platform:x64", "/optimize+", "/warnaserror+", "/debug-"]` (returned `CS2008`/`CS1562`, zero `CS2007`, zero compilation).
   - Explicitly forbade `/deterministic` (confirmed rejected with `CS2007`) and documented why installed Roslyn `csc.dll` (`10.0.301`, SHA-256 `db6584e0d66af6b5c7bbc7cc7c1d75eb47f9b50c8d629c6e537b710badc172d4`) was not selected (requires `.NET 10` runtimeconfig/apphost or manual BCL references and `dotnet.exe` host CLI).
3. **Explicitly distinguished source/command provenance from binary rebuild bytes:**
   - `reproducibleSourceAndCommandProvenance: true`, `deterministicBinaryRebuilds: false`.
   - Mandates single compilation after explicit approval, saving build log + compiler/source/binary SHA-256 in an exclusive provenance audit, freezing the compiled `.exe` SHA-256 before controlled native tests and registration, forbidding silent rebuilds, and pinning both `.cs` and frozen `.exe` hashes in `TIMING_SOURCE_ALLOWLIST` and `registration.json`.
4. **Complete broker contract, bounds, kernel guarantees & closed controlled-test profiles:**
   - Process inventory delta: `+1` hidden parent-owned `timing-r1-win32-job-broker.exe`; all parent timing/resource/byte/cleanup limits unchanged.
   - Bounded line-delimited JSON control protocol (`4096` B max line, `1024` B child output cap, max `2` concurrent in-flight Job Objects, closed 6-command set `hello`/`set-cleanup-cutoff`/`launch`/`terminate`/`verify`/`shutdown`).
   - Zero arbitrary-command escape hatch: `--mode=power-query` accepts only exact `POWER_COMMAND`; `--mode=controlled-self-test` (forbidden in `--preflight`/`--measure`) allows only 3 hardcoded in-broker profiles (`test_power_query_exact`, `test_spawn_grandchild_and_exit_root`, `test_breakaway_attempt`) plus `simulateAssignFailure` rollback fault hook.
   - Kernel guarantees: `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` only (explicitly omitting `BREAKAWAY_OK` / `SILENT_BREAKAWAY_OK`), `CREATE_SUSPENDED | CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT` with `PROC_THREAD_ATTRIBUTE_HANDLE_LIST` isolating child handle inheritance, atomic `TerminateProcess` + `CloseHandle` rollback on assign failure, `TerminateJobObject` + `QueryInformationJobObject(JobObjectBasicProcessIdList)` + `WaitForSingleObject` proof, stdin EOF immediate termination + `KILL_ON_JOB_CLOSE`, and single immutable `Stopwatch` monotonic cleanup cutoff locked via `set-cleanup-cutoff`.

---

## 2. Submitted Files and SHA-256 Hashes

| File | SHA-256 |
| --- | --- |
| `calibration/region-lab/timing-feasibility-r1-win32-containment-v2.proposed.json` | `8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b` |
| `docs/REGION-LAB-TIMING-R1-WIN32-CONTAINMENT-PROPOSAL-V2.md` | `3d24385018e4817eddbcf6b45ba4a7024b4527bce84b3da6ed9b7b7f673785eb` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/run-containment-proposal-v2-checks.cjs` | `8bddc5ae687acc24df346bf72a8af95e72f51cca479224bc5f7df1763260ddd4` |
| `docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/containment-proposal-v2-checks.json` | `0adb8b53deae558a295ef9b64c2a26f82e443d84425c9020f9fca5b2f1c1c177` |

---

## 3. Verification & Preservation Summary

- **Reproduction command:** `node docs/audit/stage8-antigravity-takeover/timing-r1-containment-proposal-v2/run-containment-proposal-v2-checks.cjs . <fresh-nonexistent-output.json>`
- **Checks passed:** proposal contract validation, positive & negative source-free `csc.exe` option probes, **5/5 faulty proposal variants rejected with `AssertionError`**, and confirmation that `calibration/region-lab/native/timing-r1-win32-job-broker.exe` does NOT exist.
- **Preservation verified byte-for-byte:** `10` frozen diagnostic sources, `22` saved PG artifacts, `19` prior candidates, `9` V1 files + V1 audit, `9` V2 files + V2 audit, `10` V3 files (including original proposal `7126a0ada0e10421a71fb79f0f721dc0aea59d7ce4d76f39c3c86adea0a9b739`) + V3 audit (`c97f4823...`), and deferred receipt (`attemptsAuthorized: 0`, `attemptConsumed: false`).
- **Next step:** Codex review and explicit owner approval of exact packet `8da2c6c92d9ab318eb062d2f5416f61524589474b8ec24963be3e0de2b2b337b` for **Win32 Job broker engineering + isolated controlled native containment tests only**. Do NOT compile/activate the broker or run the physical 9-cell timing screen until approvals are recorded. **Stage 8 remains incomplete.**
