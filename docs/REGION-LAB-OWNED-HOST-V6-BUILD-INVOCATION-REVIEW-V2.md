# Region Lab Owned Host V6 Build-Only Invocation Review v2 (INACTIVE)

## Summary

- **Status:** **`INVOCATION_V2_REVIEWED_INACTIVE`** — prepared and verified offline; **authorization INACTIVE** (`authorized: false`, `attemptsAuthorized: 0`).
- **Bound plan v2:** [bound-plan.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/bound-plan.json)
- **Exact v2 `packetSha256`:** `9f6bee9fe99c2a4deded79fd0f3f00122e78c99bf4794b91c8776f48d7425b29`
- **Format / ID:** `RL_SV_V6_BOUND_BUILD_ONLY_2` / `rl-sv-owned-host-v6-build-only-2`
- **Supersedes consumed v1 packet:** `c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5` (`CONSUMED_FAILED_CS1504_FORWARD_SLASH_SOURCE_PATH`)
- **Unique absent output directory:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f`
- **Output file:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll`
- **Compiler invocations / native loads / physical executions:** `0` / `0` / `0`.

## Exact Change From Consumed v1 (`c97a9f2a...`)

In v1, `bound-plan.json` passed POSIX forward-slash paths (`C:/...`) while `workingDirectory` was the temporary output directory. Windows Framework64 `csc.exe` did not resolve the forward-slash bare source-file argument as absolute and failed with `error CS1504` before opening `OwnedHostTreeV6.cs`.

v2 changes **only** the path style and output binding (plus adding `supersedes` pins for consumed v1):

- **`pathStyle`:** `windows-backslash-only` (explicitly enforced in both `verify.mjs` and `supervisor.mjs`: every path must match `^[A-Za-z]:\\` with zero `/` characters).
- **Executable:** `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` (`eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`)
- **Working directory:** `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f`
- **Exact 13-element argument vector (`useShellExecute: false`, `loadCandidateAfterBuild: false`):**
  1. `/nologo`
  2. `/noconfig`
  3. `/nostdlib+`
  4. `/target:library`
  5. `/platform:x64`
  6. `/optimize+`
  7. `/checked+`
  8. `/warn:4`
  9. `/warnaserror+`
  10. `/reference:C:\Windows\Microsoft.NET\Framework64\v4.0.30319\mscorlib.dll`
  11. `/reference:C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.dll`
  12. `/out:C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll`
  13. `C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE\calibration\region-lab\pilots\owned-host-v6-source\OwnedHostTreeV6.cs`
- **Unchanged source, toolchain, limits, and inventory:**
  - `OwnedHostTreeV6.cs`: `18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db`
  - `originalPlan`: `071361ccdd11a1db4c416911dc7e8f976fce65fe3665155376263c37179e7cb8`
  - `mscorlib.dll`: `83462fc783328ba88eec03e45c9298f66d3eae419f6c6c520304af3f168351dd`
  - `System.dll`: `5e61f29bfbd4737eb43ad0c2d89b578b378aa8104a23dcd6698f2cb3ee8d7d7a`
  - Limits: `compilerWallMs: 60000`, `cleanupMs: 30000`, `automaticRetry: false`, `minAvailableBeforeMiB: 2048`, `minAvailableDuringMiB: 1536`, `minCpus: 4`, `acRequired: true`, `monitorIntervalMs: 500`, `monitorMaxGapMs: 1000`, `maxArtifactBytes: 67108864`
  - `protectedInventorySha256`: `b16a18017f82ce3d29f203dcadc18d254e29cc54c15f21b00d567800682a794c` (224 files)

## Offline Verification & Preservation

- [verify.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/verify.mjs) (`--verify-readonly` → [verification.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/verification.json)):
  - `status`: `INVOCATION_V2_REVIEWED_INACTIVE`
  - `supersedesVerified`: **4 / 4** (consumed v1 `bound-plan.json`, `attempt.v6-build.json`, `build-result.json`, `stdout.log`)
  - `protectedFilesVerified`: **224 / 224** (incl. frozen V5 DLL `5c7402ea...`, `OwnedHostTreeV6.cs`, Stage 8/9 evidence)
  - `toolchainFilesVerified`: **3 / 3**
  - `outputDirectoryAbsent`: `true`
  - `authorizationActive`: `false`
  - `attemptLedgerAbsent`: `true`
- [v2.test.mjs](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/v2.test.mjs) → [review.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/review.tap): **7/7 PASS** (`632.817 ms`), including **9/9** baseline-gated behavioral deliberate faults (`V2_M1`–`V2_M9`: forward-slash allowed, relative path allowed, weakened prelaunch/during-run RAM floors, skipped approval, response file allowed, shell exec allowed, skipped attempt guard, skipped `pathStyle` check).
  - Retained initial failure: [run1.tap](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/run1.tap) (6/7: test fixture changed elements 9–11 causing `ARGUMENT_MISMATCH:9` before reaching index 12's `FORWARD_SLASH_FORBIDDEN`; fixed test fixture only).
- Inactive fail-closed execution check: `node docs/audit/region-lab-owned-host-v6-build-binding-v2/supervisor.mjs --execute` exited `1` with `APPROVAL_NOT_AUTHORIZED`, `attemptConsumed: false`, `attempt.v6-build-v2.json` absent, and temp output directory absent.
- Syntax checks (`node --check`): PASS for `build-v2-packet.mjs`, `verify.mjs`, `supervisor.mjs`, and `v2.test.mjs`.
- Frozen v1 directories (`region-lab-owned-host-v6-build-binding/`, `region-lab-owned-host-v6-build-exec/`) and `STRESSFORGE_UPGRADE_ANALYSIS.md`: untouched.

## Separate Owner Authorization Statement (Required Before Activation)

To authorize activating [approval.v6-build-v2.json](file:///C:/ADVANCED%20WEB%20TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/docs/audit/region-lab-owned-host-v6-build-binding-v2/approval.v6-build-v2.json) and executing **at most one** build-only attempt for v2:

> I authorize activating only the V6 build-only v2 approval receipt for `docs/audit/region-lab-owned-host-v6-build-binding-v2/bound-plan.json` (SHA-256 `9f6bee9fe99c2a4deded79fd0f3f00122e78c99bf4794b91c8776f48d7425b29`, superseding consumed v1 `c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5`) and exactly one Windows backslash-path `csc.exe` build into `C:\Users\mubas\AppData\Local\Temp\stressforge-rl-v6-build-v2-b1ba893f9bd095d43b6228838d7f3e0f\stressforge-owned-host-v6.dll` under the unchanged 60000-ms compiler / 30000-ms cleanup budgets and 2048/1536-MiB RAM, 4-CPU, AC Online, 500/1000-ms monitor and 64-MiB artifact gates. No DLL loading, reflection, native qualification, physical execution, V5 overwrite, copy to `calibration/region-lab/native/`, automatic retry, commit, or push. I understand failures after the attempt ledger is created consume that single attempt.
