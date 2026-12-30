# V6 exact build-only invocation review

Decision: **INVOCATION REVIEWED; AUTHORIZATION INACTIVE.** Source-only/read-only preparation. No compiler invocation, native loading, candidate binary, services, physical workload, receipt activation, commit or push.

Bound plan: `docs/audit/region-lab-owned-host-v6-build-binding/bound-plan.json`.
SHA-256: `c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5`.

The original source-only plan remains untouched (`071361ccdd11a1db4c416911dc7e8f976fce65fe3665155376263c37179e7cb8`). This additive plan resolves its output placeholder without altering candidate source, references, compiler flags, safety thresholds or prior evidence.

## Exact bound invocation

Executable: `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe`.
Compiler SHA-256: `eca02e6b15cde93009a59a3d129d5a77fb5008f2e1cf62cf573b6737c747ecc3`.

Working directory, to be exclusively created only after separate authorization:
`C:/Users/mubas/AppData/Local/Temp/stressforge-rl-v6-build-cf9023812dc34787a6d2a93ceee089ce`.

The exact argument vector is:

```json
[
  "/nologo",
  "/noconfig",
  "/nostdlib+",
  "/target:library",
  "/platform:x64",
  "/optimize+",
  "/checked+",
  "/warn:4",
  "/warnaserror+",
  "/reference:C:/Windows/Microsoft.NET/Framework64/v4.0.30319/mscorlib.dll",
  "/reference:C:/Windows/Microsoft.NET/Framework64/v4.0.30319/System.dll",
  "/out:C:/Users/mubas/AppData/Local/Temp/stressforge-rl-v6-build-cf9023812dc34787a6d2a93ceee089ce/stressforge-owned-host-v6.dll",
  "C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE/calibration/region-lab/pilots/owned-host-v6-source/OwnedHostTreeV6.cs"
]
```

Arguments must be transported as individually quoted Windows arguments with `UseShellExecute=false`. The source argument contains spaces; joining the array without correct quoting is invalid. No shell, response file, alternate compiler, extra source, extra reference, flag change or deployment step is approved by this plan.

| Input | SHA-256 |
| --- | --- |
| V6 C# source | `18a5d4374f0e985149c532f774787b307c65792bd4cb849acda2236ebc3789db` |
| Framework64 mscorlib.dll | `83462fc783328ba88eec03e45c9298f66d3eae419f6c6c520304af3f168351dd` |
| Framework64 System.dll | `5e61f29bfbd4737eb43ad0c2d89b578b378aa8104a23dcd6698f2cb3ee8d7d7a` |

Output was absent at review. It has not been created or reserved on disk. Recheck absence and reparse ancestors at execution, then exclusively create it; a collision must stop, not choose another output silently. The directory must remain an isolated compiler workspace. Never overwrite/copy to the frozen V5 location or automatically load the result. Output DLL hash and PE architecture must be recorded after an authorized build without loading it.

## Bound safety and attempt policy

- Maximum compiler wall budget: 60000 ms; cleanup budget: 30000 ms. At most one attempted compiler start, no retry or fallback. A failed compiler start, nonzero exit, warning-as-error, timeout, resource/observer stop or unverified cleanup is retained as a failed attempt once consumed.
- Existing host gates carried forward unchanged: available RAM before/during 2048/1536 MiB, logical CPUs 4, AC required, monitor interval/gap 500/1000 ms, artifact cap 64 MiB. No eligibility check or resource measurement was run in this read-only review.
- Reverify packet/source/toolchain/protected hashes and host eligibility before consuming an authorized attempt. The executor must enforce these limits, capture stdout/stderr/exit status/resource and cleanup evidence, and preserve any failure. This packet supplies review data and a read-only verifier, not a tested enforcing build supervisor or an executable build launcher.
- Candidate policy remains fixed at 256-MiB aggregate committed memory, 256-MiB per-process commitment within that aggregate, two active processes and kill-on-close. Those are the future pilot Job limits, **not a proven compiler memory allowance or hard RSS cap**. No memory-fit or compiled-C# correctness claim is made.

## Review evidence

23/23 binding/rejection tests passed; 20 baseline-gated deliberate mutations rejected. Existing directory/file reuse is separately rejected. Two JavaScript syntax checks passed. Read-only streaming SHA-256 verification matched all **224** protected inputs: inherited 212, nine candidate source/review files and three source-review audit files. The compiler and two references also match. Prior 37-check C#-structure/fake-interface evidence is preserved, not rerun or upgraded into native evidence.

`verification.json` records the exact plan hash, 224 matches, three toolchain matches, absent output, inactive authorization, zero compiler invocations/native loads/physical executions and the unexecuted-supervisor limitation. `review.tap` records the 23 tests. The verifier rejects plan drift before reading execution inputs and has no compiler/process/loader imports. Run it only with `node docs/audit/region-lab-owned-host-v6-build-binding/verify.mjs --verify-readonly`; this command cannot build anything.

## Separate owner authorization still required

As requested by the owner, reviewing and binding this invocation does not authorize a build. All authorization fields remain false and `attemptsAuthorized` is zero. If the owner elects to authorize the next build-only step, the exact statement is:

> I authorize exactly one V6 build-only attempt for bound plan `c97a9f2ae9b9dca77e378d77ca9615f730a4796c82e9bb85dfe85f10ed5a0da5`, using its pinned compiler, references, source, arguments and unique output directory, under its unchanged time, resource, monitoring and cleanup limits. No candidate DLL loading, native qualification, workload execution, V5 overwrite, rebuild, retry, fallback or gate changes. Preserve every outcome.

This statement has **not** been granted by the current source-only request. After separate approval, the executor must satisfy the above requirements before its single invocation. Compilation success would permit only recording a candidate binary and its hash; loading/qualification and engineering runtime execution remain separate later authorization boundaries. A failed build requires evidence review, not a retry of this plan.
