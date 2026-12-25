# Region Lab V6 containment source review

Status: **SOURCE CANDIDATE PREPARED; native build, load and qualification pending.**

Scope: owner-authorized source-only design and implementation. New namespace `calibration/region-lab/pilots/owned-host-v6-source/`; C# namespace `StressForge.RegionPilot.HostV6`. No production engine, schema, V5 helper, Stage 8/9 gate or existing acceptance evidence changed. No compilation, assembly loading, services, physical workload execution, receipt activation, commit or push.

## Why a separate version

Frozen `inv03-owned-host-tree-v5.dll` supports suspended atomic Job assignment, kill-on-close and cleanup accounting, but its source installs only kill-on-close. It does not enforce the proposed memory and active-process caps. The separate broker v5 can launch only its approved helper/self-test images, not arbitrary Node workers. Neither prior helper's qualification transfers to V6.

Protected V5 DLL SHA-256: `5c7402ea32472d310f7dc0f9f6448d397ecc40b35d139f1e2015f65d5c895e20`.
Protected V5 source SHA-256: `29b08ff11192e8261e2943d29b202775a7b51e67d69be693e210faad97acea43`.

## Design and compatibility

| Concern | V6 source contract | Evidence limit |
| --- | --- | --- |
| Scope | Outer Node driver plus at most one child; two total active processes | Runtime adapter is not wired |
| Memory | Job commitment 268435456 bytes; per-process commitment 268435456 bytes within aggregate | Does not cap RSS or prove sufficient capacity |
| Membership | Extended-startup Job-list attribute; suspended creation; check membership before resume | Requires supported x64 Windows; no fallback |
| Limits | Exact `0x2308` flags and memory/count readback before creation and again before resume | Native API behavior untested |
| Image/environment | Streaming SHA-256 image check under read-only sharing; explicit four-name environment; reparse-ancestor rejection | Assumes trusted private run directory; not a hostile-user filesystem sandbox |
| Standard streams | NUL input, fresh owned stdout/stderr files; handle-list inheritance | Child protocol uses the outer driver's own Node pipes in a later adapter |
| Deadlines | Monotonic 300000-ms work maximum, 30000-ms cleanup maximum; early callback rearm | Managed scheduling cannot establish a kernel hard wall-time guarantee |
| Cleanup | Root signaled plus active count zero plus empty PID list; error propagation | Emergency close is explicitly unverified |

The Windows memory-limit semantics are **committed memory**, as documented by Microsoft in [extended Job limits](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_extended_limit_information). This is not a physical-memory cap. No `RLIMIT_AS` or working-set-trimming substitution is introduced. Keep independent host/RSS monitoring throughout startup, persistence and cleanup.

R1/R2's 27 safety/accuracy values and their canonical hash `475226cd4881c90c97ff921abd71318a04dc5f9d9f173744768bd8418784e005` remain unchanged through the protected source. R3's 256-MiB parent and 192-MiB worker V8 heap ceilings remain unchanged. Those are ceilings, not allocations or promises that their sum fits the proposed aggregate commitment cap. Available RAM before/during remains 2048/1536 MiB; CPUs 4; AC required; monitor interval/gap 500/1000 ms; artifact cap 64 MiB. There is no authorization to enlarge limits when qualification fails.

## Offline evidence

- Initial 36/36 source/fake checks passed. Final 37/37 passed after adding monotonic early-timer source handling and its fault check.
- Final suite includes 17 baseline-gated C# source mutations and 3 baseline-gated fake-interface mutations. Baseline passes before each mutation; every mutation is rejected. These are structural/interface checks, not compiled-C# tests.
- Four JavaScript files syntax-checked; no native parser, compiler or loader invoked.
- All 212 protected file hashes match, including R1/R2/R3, screen1/screen2, prior Stage 8/9 evidence in the inherited baseline, V5 binary/source/wrapper and frozen broker/power helpers.
- Candidate source, baseline, compiler and two framework reference hashes recorded in `build-plan.json`. Test logs and final package pins live in `docs/audit/region-lab-owned-host-v6-source/`.

The initial 36-check output was returned in the session tool result; the saved final TAP includes 37 checks. No initial failures were suppressed. A local Python command was unavailable during editing; no repo source mutation occurred from it. Subsequent edits used the file patch tool.

## Inactive build plan review

`build-plan.json` is review data, not an executable launcher or receipt. It specifies the installed Framework64 compiler and `mscorlib.dll`/`System.dll` by streamed SHA-256. Compiler metadata was inspected; the compiler was never invoked, including for its version. Planned arguments: `/nologo /noconfig /nostdlib+ /target:library /platform:x64 /optimize+ /checked+ /warn:4 /warnaserror+`, the two explicit references, candidate source and fresh output DLL path. Maximum compiler wall budget proposed: 60000 ms; no automatic retry. The compiler may reject the source: no compiled syntax/ABI or reproducible-byte claim is made.

All `buildAuthorized`, `nativeLoadingAuthorized`, `physicalExecutionAuthorized` and `nativeCompiled` fields are false. No native artifact exists in the new namespace. A fresh unique output directory must be bound and the exact resulting plan reviewed before build-only authorization. Do not run the compiler directly from this document. Source changes after review require refreshed pins and review.

## Native qualification still required after separate approvals

1. Actual ABI sizes, DLL x64 identity, full exact limit readback and Job membership before any user instruction executes.
2. Failed set/readback/membership/resume paths never allow an uncontrolled running root; cleanup failures are retained.
3. Third-process creation is refused; root-exit/descendant-survival, crash and controller-death cases leave no live Job members after verified cleanup.
4. Controlled committed-memory pressure exercises the aggregate cap without confusing virtual address reservation with committed allocation; record actual peak commitment and RSS separately.
5. Real owned file streams, explicit environment and argument quoting; driver/worker internal pipe protocol and no inherited Job handle.
6. Real timeout/cancellation behavior and independent monitoring through persistence/cleanup; stalled managed controller must not be described as a proven kernel wall-time sandbox.
7. Fresh baseline-gated deliberate faults with isolated owned resources, exact receipts and preserved failed outcomes. No such native tests were run here.

Next: bind and review an exact **build-only** invocation. Later native loading/qualification and engineering-screen execution are separate boundaries. If the 256-MiB policy fails viability checks, report that result and seek an explicit contract decision rather than raising caps or claiming V5 evidence covers V6.
