# Stage 9 M4: Windows Job kernel and control-host source checkpoint

2026-12-10. **Source/offline checkpoint only.** The Windows Job kernel candidate and injected host dispatcher are implemented. The executable managed wire shim, private live bootstrap and qualified clock mapping are not implemented. No C# compilation, native loading or physical qualification occurred. M4 ACTIVE, M5 PARTIAL, M6-M7 PENDING; Stage 9 INCOMPLETE.

## Four additive files

- calibration/region-lab/stage9-qualification/native/WindowsJobKernelV7.cs: C# 5/x64 kernel source, not an executable (no Main). It installs kill-on-close/noninheritable Job handles, queries fixed committed-memory/process limits, creates suspended processes with mandatory atomic JOB_LIST and explicit stdio HANDLE_LIST attributes, pins and hashes profile files, checks held image file identity and creation time, verifies membership, controls resume, arms an external native Timer, and queries Job/root closure. Reader and write counters gate channel closure. Timer join is outside the callback's lock. Abort is explicitly not successful disposal; Release requires affirmative cleanup. Unknown native identity or native emergency errors remain unverified.
- windows-control-host-v7.mjs: ordered injected dispatcher, nonce/profile/opaque capability checks, immutable cutoffs and request deadlines, explicit membership-before-resume, parent loss/late creation reconciliation, pending command/launch accounting and release barriers.
- windows-control-transport-v7.mjs: bounded in-memory conformance transport joining dispatcher to the existing V6 message adapter and V5 watchdog. It does not launch a native process or implement live transport.
- windows-control-host-v7.test.mjs: 18 final checks, comprising 17 injected behavior checks and one clearly labeled C# TEXT-only check.

The C# source follows Windows documentation for [Job limits](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_basic_limit_information), [atomic Job-list and explicit handle-list attributes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute) and [process creation](https://learn.microsoft.com/en-us/windows/win32/procthread/creating-processes). Documentation-guided source is not compiler/ABI or operating-system evidence.

## Verification

| Check | Evidence |
| --- | --- |
| Initial full serial offline suite | 345/345 across 34 files; zero failures |
| ESM syntax at that checkpoint | 85/85 |
| Final affected checks after cutoff correction | 18/18; includes one C# TEXT-only check |
| Final behavior faults | 11/11 syntax-valid JS faults, detected through assertion failures |
| Separate native fault | 1/1 TEXT-only C# marker fault detected; not C# syntax/runtime verification |
| Preserved source pins | All 82 earlier files unchanged |
| Final effective disjoint checks | 328 unchanged earlier tests + 18 current checks = 346; not a second fresh 346-test full run |
| Frozen Stage 8/runtime bindings | Stage 8 read-only protocol passed; prior inactive packet and 315 runtime pins still verify |

The extra cutoff probe reproduced acceptance of a request deadline 22,000 ms after an original absolute cutoff of 21,000 ms. The dispatcher now rejects such requests before native work, and a dedicated regression/fault checks it. The initial probe, pre-correction full suite/source inventory and byte copies are preserved. Native-source self-review also moved root identity validation before image validation, prevents zero/unknown identity from becoming verified proof, and retains timer/emergency failures. These C# changes have source inspection only.

Audit: [verification](audit/region-lab-stage9-m4-control-host-20261210/verification.json), [full initial suite](audit/region-lab-stage9-m4-control-host-20261210/full-offline-suite.log), [final faults](audit/region-lab-stage9-m4-control-host-20261210/fault-results.json), [source pins](audit/region-lab-stage9-m4-control-host-20261210/source-inventory.json). This is solo author verification, not independent review or physical acceptance. All provenance/acceptance/production calibration flags remain false.

## Concrete native binding still required

The future separately registered executable must dispatch the wire protocol into this managed kernel and enforce the same state guards. Bind createJob to WindowsJobKernel construction; configure/arm to queried native policy and mapped native deadlines; createSuspended/startReaders to held process and owned reader setup; assign/resume/acquired to the explicit native guards; requestStop to bounded framed input; snapshot/closeChannels/release to actual kernel/read/write/timer joins. It must retain raw failures rather than fabricate affirmative return objects.

That shim must validate exact pinned Node executable/entry/arguments/environment and source closure, private receipt/ledger, owned helper identity and process exit; preserve control/workload/stderr separation; handle parent loss and partial creation; and establish a measured parent-to-native clock mapping with uncertainty. The present dispatcher uses an injected mapped clock and does not establish such a mapping. Neither physical constructor is enabled.

The native memory flag limits **Job committed memory**, not proof of an RSS or heap cap. RSS enforcement and production resource policy remain M6 work. This candidate has a 60-second local lifetime bound suitable for the proposed short qualification cells; it does not support arbitrary longer acceptance cells. No existing accuracy threshold, Stage 8 artifact or active protocol was modified. Any later longer/native profile requires an exact versioned review.

The [inactive source packet](audit/region-lab-stage9-m4-control-host-20261210/inactive-source-review-packet.json), SHA-256 2f9234effd3c9201c5777355139ea4985962f94011881e809fb3ed6b87ade4e6, pins 86 source files (85 ESM and one C# candidate) and binds the previous runtime/evidence packet. It authorizes zero attempts and is not ready for build or physical execution review. No executable build manifest is presented as ready while the shim/bootstrap remain absent.

## Next and remaining work

Next: implement the executable wire shim and private profile/clock bootstrap, test those boundaries with fakes, then prepare the exact native build/freeze and qualification packet before separate execution authorization. Actual compilation/ABI/hardware evidence, sufficient-sample extension accuracy collection and real-backend save/reopen, run/cancel, compare/export journeys remain M4 work. M5-M7 are not advanced.

All four new files and this audit/report/shared-doc checkpoint are uncommitted. No prior source/test or native binary was edited; owner services/data were untouched. No subagents, native build/loading, real workload Workers, physical preflight, power/HTTP/PostgreSQL workloads, fitting, receipt activation, commit or push. Claim released.
