# Region Lab Stage 9 M4 — private bootstrap binding and runtime proposal

Date: 2026-12-11 (Asia/Dhaka). Solo source engineering and author verification. Uncommitted.

## Outcome

Completed the additive private Node ChildProcess spawner, V9 managed-session bootstrap, receipt/attempt binding, raw capture and clock-provenance integration. Prepared an exact **inactive five-case ABI/bootstrap prerequisite** against the already-built V8 Build2 executable. This proposal is ready for owner review of its declared narrow scope. It does not qualify the broader runtime/load campaign.

M4 remains ACTIVE; M5 PARTIAL; M6–M7 PENDING; Stage 9 INCOMPLETE. Stage 8 controlled-fixture completion and `productionCalibrated:false` are preserved.

## Private authority and ownership

- The real factory requires a genuinely consumed PHYSICAL receipt, Windows x64, the exact pinned Node path and bytes, the exact built shim bytes and an unused ordered case allocation. Clones, injected test receipts, inactive receipts, repeated cases and repeated run directories are rejected. Verification/load are read-only; exclusive run-directory creation and `attempt.json` consume the attempt before embedded host eligibility checks. Failed preflight therefore consumes this proposed attempt.
- Ownership is published before spawn. Spawn uses a fixed executable/argument, private pipes, explicit environment, `shell:false`, `detached:false` and `windowsHide:true`. The separate acquisition timer owns the child even before the session receives its port. Early output is retained and replayed after listeners attach. An unjoined exit/pipe/close remains explicit failure.
- The first strict `ready` frame must match the actual held ChildProcess PID, positive creation FILETIME, exact image hash, protocol, shape and native clock domain. **Identity provenance is trusted pinned-shim self-attestation over its private stdout matched to the held child PID. It is not an independent parent GetProcessTimes observation.**
- Termination operates on the retained ChildProcess object, with idempotent requests and joined exit/streams/close evidence. It never reopens or kills a cached numeric PID. The pinned Node [JavaScript implementation](https://github.com/nodejs/node/blob/v24.14.1/lib/internal/child_process.js) uses its process handle, the [native wrapper](https://github.com/nodejs/node/blob/v24.14.1/src/process_wrap.cc) calls `uv_process_kill`, and [libuv documents](https://docs.libuv.org/en/v1.x/process.html#c.uv_process_kill) the process-handle semantics. These source facts are not hardware qualification evidence.
- An explicit write gate forbids workload-launch methods. The profile's bound entry throws if mistakenly invoked. The screen may exercise an empty Windows Job only. Proposed 256 MiB committed-memory and 32-process Job settings are checked through policy/snapshot/lifecycle responses, not through workload saturation.

## Clock and evidence

V9 preserves V8's immutable branded profile, strict framing, conservative clock mapping and joined session semantics. It adds real versus injected capture labels, the complete five probe exchanges (parent send/receive and native timestamps), raw stdout/stderr chunks and receipt times, native error details, mapped reply intervals, digests and actual process subscriptions/closure.

Analysis re-derives the mapping from saved exchanges and checks command/identity/profile lineage, empty-job proofs, expected negative exits and mandatory case completeness. `acceptance:false`, `numericalAcceptance:false`, `physicalQualified:false` and `productionCalibrated:false` remain explicit. A successful prerequisite is never called numerical or full-runtime acceptance.

## Exact inactive proposal

Directory: `docs/audit/region-lab-stage9-m4-private-bootstrap-20261211/`.

- Packet: `runtime-qualification.proposed.json`, SHA256 **25ea9ba73ac3e8855b5c95782a581c7d47e7dccb317406cbdba3e91787269891**.
- Activation plan: `activation-plan.proposed.json`, SHA256 **510556a822167994943711e82d823332f5a5a71b0fbccef0fad5c5188a7f43f1**.
- Inventory: 122 pins; actual executable static-import closure: 9 modules. Includes the built shim, Node, existing Win32 power helper and source, framework support/reference bytes, original source inventory, additive source/tests/tool, launcher and proposal generator.
- Target: 43,008-byte Build2 executable, SHA256 `e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f`; no rebuild.
- Cases, in order: empty-Job lifecycle; the same lifecycle with seven-byte parent writes; duplicate-key JSON refusal (exit 2); parent EOF (exit 3); emergency refusal (exit 4). Negative cases retain native fault evidence and never claim a clean release.
- Proposed ceilings: 5 seconds per case, 1.5 seconds to ready, 500 ms failure cleanup, 1 second per power-helper query, 40 seconds for the screen. Existing V8 diagnostic clock thresholds are pinned unchanged.
- Host: at least 2,048 MiB available RAM, four CPUs, Windows x64/pinned Node v24.14.1, AC online. Memory/CPU are observed before cases and at 100 ms intervals. AC is queried before/after cases and at 1,000 ms intervals: sampled evidence, not proof of uninterrupted AC between samples.
- One attempt, no automatic retry, no compilation, no workload child, no database/HTTP/18-cell diagnostic or numerical campaign. All cases and observed host gates must pass; failure stops further cases and preserves evidence.

`Run-BootstrapQualification.ps1` defaults to byte-reading packet verification. `-Execute` still requires a separately owner-authorized exact ACTIVE receipt. No active receipt was created, no run directory/ledger exists, and zero attempts have been consumed. The old 14-cell/408,000 ms runtime/load/HTTP/overhead proposal is unchanged and remains pending.

## Verification performed

- **143/143** focused offline checks across seven files, including **20/20** new private-bootstrap checks. This includes real-shaped EventEmitter process/stdio events, injected protocol/kernel behavior and temporary OFFLINE_BINDING_TEST receipt fixtures; no real Worker or native process was used.
- **102/102** ESM syntax checks; PowerShell launcher parsed without execution.
- Passing baseline followed by **9/9 assertion-detected, syntax-valid JavaScript behavior faults**: copied authority, wrong PID, missing held termination, forbidden workload permission, repeated acquisition, survivor proof, wrong expected negative exit, missing clock exchanges and omitted analysis recheck. No C# behavior/ABI proof is claimed.
- Original **96/96** source pins unchanged; built executable and Build2 source pins preserved. Frozen Stage 8 protocol (17 pins) and prior inactive package (84 source/315 runtime/49 audit pins) verify.
- An added complete-screen analysis regression initially failed because the analyzer treated the numeric probe count as an array. `initial-analysis-regression.log` retains that failure. The count check was corrected and complete exchange records/re-derived mapping checks were added; the final suite passes.
- Logs, packet/source inventory, fault results and final verification are in the audit directory. No original implementation/test file was edited; all nine root modules/tests/tool are additive. Shared documentation changes preserve history.

## Limits and next action

The executable and power helper have **not been launched or loaded** in this task; there is no new physical preflight, receipt activation, build, fitting, calibration measurement, live service, commit or push. Parent JavaScript timers do not prove OS realtime scheduling or parent-death survival; the native deadman starts only after CLR/Main initialization. The seven-byte write test cannot force Windows to preserve pipe chunk boundaries. Clock drift assumptions, workload descendants/emergency enforcement, memory-pressure/process-limit behavior, observer overhead and the 14-cell full runtime/load qualification remain outside this prerequisite.

Next: owner reviews the exact inactive packet/activation-plan bytes and declared limits. Only a separately authorized attempt may execute this five-case prerequisite; hardware failures remain failed/inconclusive and are not retried. Full runtime/load qualification, sufficient-success numerical acceptance and real-backend save/reopen/run/cancel/compare/export workflows remain required before M4 closure.

## Uncommitted task files

`calibration/region-lab/stage9-qualification/`: `bootstrap-permit-v9.mjs`, `private-spawner-v9.mjs`, `managed-wire-session-v9.mjs`, `bootstrap-qualification-v9.mjs`, `bootstrap-entry-v9.mjs`, `bootstrap-runtime-v9.mjs`, `bootstrap-cli-v9.mjs`, `private-bootstrap-v9.test.mjs`, `check-private-bootstrap-v9.mjs`.

This report; audit directory above; shared `PROJECT-STATE.md`, `HANDOFF-LOG.md` and `STRESSFORGE-PROGRESS-REPORT.md`. Review claim released at handoff.
