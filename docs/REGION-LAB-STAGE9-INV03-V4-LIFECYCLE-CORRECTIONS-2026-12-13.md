# INV-03 V3-R6/R7 lifecycle corrections — inactive V4 engineering packet

Date: 2026-12-13 (Asia/Dhaka). Solo source preparation, no subagents. No physical execution, native build or native library load.

## Disposition

SOURCE_CORRECTIONS_PREPARED_NATIVE_BUILD_FREEZE_PENDING. Both reviewed lifecycle gaps are addressed in source and covered by injected-process regressions. The new native boundary is deliberately uncompiled and unqualified; these results do not establish Win32 ABI or kernel behavior. This is an engineering packet for exact source review, not an executable qualification registration.

Packet: docs/audit/s9-m6-inv03-v4-20261213/m6-containment-protocol.proposed.json

SHA-256: b19c7509370d8a784cad365173048086c74749c6aefea112ddb1d2c109cbd0d8

468 registered source/configuration pins; four unchanged baseline protocols. Inactive receipt SHA-256: ef0edf57f6bf27dd7c6a3dfbbfdbcfa4d625568a597b161cc327a2ab3f2fd5e1. Native build/load and physical execution flags are false; inactive receipt authorizes zero attempts. The activation/consumption CLI explicitly rejects NATIVE_BUILD_FREEZE_AND_QUALIFICATION_PENDING. No active receipt, consumed marker, physical run or native output library exists.

## V3-R6: original-budget compiler deadline

Start-OwnedProcess now caps every host phase against both its phase limit and the original invocation/cleanup cutoff before launch. Compiler launch specifies a 240000 ms phase maximum; the actual absolute cutoff is the earlier of that and the original invocation deadline. The exact absolute UTC ticks are passed into the native factory, which calculates its remaining duration at entry and arms a monotonic watchdog. Wait-OwnedProcess and Join-OwnedProcess use bounded slices and never request the old unconditional four-minute wait. Expired/zero budget refuses a launch; timeout transitions into the already fixed cleanup allowance.

Regressions verify the near-cutoff compiler record cannot exceed the original deadline, absolute cutoff is forwarded unchanged, the phase limit cannot reset the invocation budget, no zero-budget process is created, and compiler expiry terminates/joins the full modeled tree. A syntax-valid in-memory fault that removes the original cutoff is detected.

## V3-R7: host process-tree ownership and proof

HostTrees.ps1 replaces wrapper-only Start-Process/Kill/WaitForExit logic in the compiler, Jest and Docker CLI paths. Every returned tree is registered before Resume; successful completion requires root exit plus zero Job members, not just wrapper exit. Failure cleanup terminates the whole job, performs a bounded join and verifies emptiness before closing ownership handles. Unknown accounting, failed resume or a surviving descendant stays unverified and prevents successful teardown. The final manifest and saved-run verifier require explicit hostDescendantsVerifiedEmpty evidence and per-tree root/active-count records.

OwnedHostTree.cs is a new source-only C# 5 library candidate. It borrows unchanged Win32 declarations from the historical timing-r1 broker source into a new namespace, leaving every frozen source/binary untouched. Windows 10+ PROC_THREAD_ATTRIBUTE_JOB_LIST establishes Job membership atomically at suspended creation; the controller then registers the tree before resume. KILL_ON_JOB_CLOSE is set, breakaway is not enabled, and only stdio handles are inheritable via an explicit handle list. The job handle is not inherited. A monotonic native watchdog terminates the Job at the original phase cutoff even if the caller stops polling. Native proof requires both root-handle exit and Job accounting ActiveProcesses=0; an unknown query cannot become a zero default.

This is not a modification to the Linux release compute ceiling. The new Job owns host test/compiler/CLI tools; the existing dedicated Linux serial compute container remains bounded at 256 MiB/32 tasks/zero swap. Native actual behavior and architecture compatibility remain unproven until separately approved build/freeze and qualification.

## Verification and preservation

- 42 PowerShell 5.1 lifecycle checks with injected native/process APIs; zero real children, workloads or native loads in that suite.
- Five Node lifecycle tests PASS: baseline plus four injected faults (cutoff bypass, root-only kill, registration after resume, fabricated empty proof).
- 22/22 readiness tests PASS, including 17 unsafe packet mutations rejected; 11/11 existing containment source faults detected with injected kernels.
- Six JS syntax checks; three PowerShell parser checks; actual PowerShell 5.1 default review-only launcher PASS.
- All 465 V3 pins remain byte-identical; backend sources/tests and original R1–R5 correction evidence are untouched. Seven critical legacy guard function bodies are checked against V3 by AST during lifecycle tests. The V3 serializer/ownership suite and its evidence remain historical baseline evidence; the V4 lifecycle suite does not pretend to exercise the unbuilt native library.
- Original RAM >=2048 MiB, >=4 CPUs, AC Online, Linux memory 256 MiB, zero swap, 32 tasks, 45000 ms job deadline, 900-second invocation budget, 120-second failure cleanup and no automatic retry are unchanged.

Evidence: corrections-summary.json, preservation-checks.json, native-gate-rejection.log, readiness.log, faults.json and lifecycle-output/. No historical packet, evidence or implementation was overwritten; all new work remains uncommitted, without push.

## Required next review and authorization boundaries

Review the exact V4 source/native design and build plan first. native-build-plan.inactive.json records the proposed library build, compiler/source/binary provenance and required native cases; it authorizes nothing. A separately approved build/freeze and native qualification must establish the executable boundary before a fresh executable registration can be accepted. How that native engineering evidence is scheduled relative to INV-03 must be settled explicitly during review; this packet does not promise or authorize an additional physical invocation.

Do not activate V4, compile/load its library or run INV-03 from this handoff. No physical qualification attempt was consumed. Stage 8 remains COMPLETE; M4-G2/M6 remain OPEN; Stage 9 remains INCOMPLETE. INV-03/04/05 and MAN-01 remain outstanding.
