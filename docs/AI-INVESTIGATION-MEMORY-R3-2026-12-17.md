# Investigation R3: lower-overhead startup and memory evidence

Date:2026-12-17. Status: engineering preparation and offline verification complete; fresh12-case SQL/HTTP integration NOT executed. Feature remains incomplete and off by default.

## Evidence from the previous run

The user-executed R2 run investigation-i1-96e16d82ca39486fabec5ef6dab582b1 passed migration apply/rollback/reapply. It observed2639MiB free after PostgreSQL startup, then the existing memory guard stopped API bootstrap. There were zero simulation dispatches and no model calls. Cleanup stopped the fixture processes and database and removed the temporary directory. The exact violating memory sample was not retained by R2, so this review does not attribute all lost RAM to a particular process.

## Startup changes

Both old processes invoked the transpile-only TypeScript loader. R3 performs that work once, during offline preparation, and loads only emitted JavaScript during execution. The compiler version and transpile-only options match the old harness, including decorators and metadata. Alias requires are rewritten to verified relative paths at preparation time, so emitted workers need no runtime alias or source compiler hooks. The emitted artifact lives in the owned, Git-ignored test/investigation-integration/_runtime_r3_compiled directory, beneath the backend so normal package resolution works for Workers too. Original application TypeScript, numerical engines, R1/R2 launchers and existing tests are unchanged.

The prepared runtime contains461 sealed files. Execution verifies artifact and input hashes before startup; missing or modified artifacts are refused. R3 blocks typescript, ts-node and @swc/core compiler loading in its parent/host processes and reports compiler-free status. The compiled simulation worker uses the existing emitted-JavaScript branch of the unchanged factory, with its original resource/deadline limits. No TypeScript compiler remains in either runtime process.

The first preparation detected an incomplete Windows glob and refused the missing worker artifact. A subsequent full-program512MiB preparation exhausted its offline compiler heap. Both failures are retained. The final preparation uses the original harness's per-file transpile-only semantics under a384MiB preparation cap, avoiding a retained full type-checking program. It reported zero transpile diagnostics. This is not a new full-project typecheck: the prior successful I1 typecheck applies to byte-unchanged application sources, whose pins were verified. No failed preparation was treated as a ready runtime.

## Measured offline observations

A sequential, isolated import/metadata/DI probe measured approximately132.17MiB final RSS for the compiled runtime versus290.16MiB for the original loader, a157.98MiB difference in those process snapshots. The compiled probe loaded zero compiler modules; the original loaded23. Both built19 ORM entity metadata sets and27 migration classes, passed real AiModule dependency construction and produced identical model output and fingerprints for the same fixture. Neither connected to SQL nor started HTTP.

These are import-only process observations, not full-stack peaks or a guaranteed amount of available-RAM improvement. RSS includes shared pages and must not be summed as unique physical memory. A separate smoke check started and closed one real owned compiled preview Worker, matched its result against the pure calculation and loaded no compiler in the parent. It started no SQL or HTTP service. Actual complete-run startup memory and all12 integration results remain unmeasured.

## Memory evidence and unchanged safety gates

Parent and host write bounded JSONL evidence from before dependencies load, through imports, ORM initialization, module construction, API readiness, dispatch and shutdown. Rows include UTC/monotonic timestamps, phase, PID, available RAM and process RSS/heap/external/array-buffer values. Parent samples include the peer PID and most recently received host phase; peer phase is reset for a new host. Host RSS is process-wide and can include its Worker threads; heap figures describe the reporting isolate.

The independent parent enforces the same2048MiB available-memory floor at the same500ms interval, with additional phase snapshots. It writes the first violating sample and trigger file before stopping the owned host. Invalid telemetry or evidence-write/size/sample failures stop the run explicitly rather than substitute zero/default values. Stop reasons now distinguish MEMORY_GATE, MEMORY_OBSERVER_FAILED and RUNNER_DEADLINE. Host sampling is observational; the parent owns the independent stop decision. Polling and phase snapshots do not prove every instantaneous peak between observations.

Each process evidence file is bounded to1200 samples/1MiB. Startup samples and the first violation persist even if the host never reaches readiness. The overall180-second orchestration budget now also accounts for early startup. Existing worker deadlines/memory limits, SQL timeouts, R2 file-backed subprocess supervision, stdout/stderr limits, owner checks, ports55439/55440 and all12 integration test bodies are unchanged. No safety floor or acceptance threshold was lowered.

## Verification and fresh readiness

Seven recorder tests passed: exact inclusive floor/one-byte-below behavior, durable trigger-before-stop ordering, finite metrics/sequences, invalid telemetry refusal, evidence cap refusal, separate host observation and restricted context/closed writers. Three syntax-valid faults were detected: weakened floor, omitted sample persistence and ignored observer failure. The original source bytes were restored. A changed compiled artifact was rejected by the fresh manifest verifier and restored exactly. The12 integration case bodies remain byte-identical to R2.

The fresh manifest verifies953 source/runtime/config pins and68 unchanged installed PostgreSQL executable/DLL pins. Actual Windows PowerShell5.1 preflight verified them and stopped with619MiB available versus2048MiB required. No fresh PostgreSQL/API integration run was launched. Prior24 I1 artifact pins and five historical Stage9 closure pins remain unchanged; old failed runs and preparation evidence are preserved.

## Fresh standalone command

Use the R3 path after freeing adequate RAM. Keep PowerShell open until test results and cleanup complete. Docker is not required. Runtime preparation is already complete; -Execute does not compile or silently rebuild changed artifacts.

~~~powershell
Set-Location -LiteralPath 'C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE'
& '.\docs\audit\ai-investigation-memory-r3-20261217\Run-InvestigationIntegration.ps1' -Execute
~~~

If it stops, preserve result.json, events.json, memory-parent-*.jsonl, memory-host-*.jsonl and any *-trigger.json, plus the final launcher cleanup receipt. The integration feature is not accepted until all12 cases and cleanup are verified. No provider activation, live model request, deployment, commit or push occurred. Preparation/source changes are uncommitted; generated runtime files are local ignored test artifacts.
