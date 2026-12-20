# Webpack bridge components: implementation and offline verification

Verdict: IMPLEMENTED_AND_VERIFIED_SOURCE_ONLY_COMPONENTS. No execution packet, native/build qualification, actual CSS parity or memory saving is claimed.

## Implemented APIs

New task-owned sources: nest-boilerplate/nest-boilerplate/test/investigation-webpack-bridge-v1/.

profile.cjs exports a versioned WEBPACK_SERIAL_TAILWIND_V1 descriptor, guarded application to an owned snapshot config and explicit complete build arguments using --webpack/768MiB V8 heap. The profile preserves existing headers and Turbopack config objects, retains mandatory TypeScript checking, explicitly enables webpackMemoryOptimizations and webpackBuildWorker, disables parallel server compilation/traces and worker threads, and uses one build worker. It rejects prior Webpack hooks, ignored type errors, non-owned contexts and development-mode invocation. It does not edit web/next.config.ts.

css-bridge.cjs augments only recognized existing nested built-in CSS/CSS Module/Lightning CSS loader chains for installed Next16.4.6 and loader4.3.3. It preserves rule/extraction metadata and existing non-CSS-loader objects, appends the existing Tailwind loader at the preprocessing end and increments importLoaders. It checks all plans before mutation and rejects top-level CSS takeover, missing metadata, duplicate loaders, ambiguous/dynamic chains, Sass, unsupported versions and unrecognized/cyclic/oversized rule structures. This is a version-coupled source bridge, not proof of actual generated Next configurations or visual/cascade parity.

workers.cjs implements a bounded per-parent worker ledger with original-deadline checks, a five-second recorder-handshake subdeadline bounded by the original cutoff, irreversible failure state, start/handshake/exit/close evidence and required raw memory records. It validates all inherited heap settings as768MiB and all preloads against the reviewed path, including paths with spaces and short -r forms. Explicit child environments that lose NODE_OPTIONS reject before fork. Normal exit requires a recorder handshake and code0/null signal; abnormal exits retain their observed result and stop. Fork admission rejects closed/expired ledgers before launch. Unknown native launch APIs and unreviewed Worker threads are blocked. Guard restoration requires completed, successful reconciliation. The module does not install hooks or start processes on import.

runtime.cjs provides the explicit owned evidence-file adapter: matching output directory/realpath/run identity, exclusive bounded journals and per-process500ms memory sampling, actual recorder hello/completion files, and a resource-stop sentinel on memory/observer/handshake/exit failures. It uses an absolute epoch deadline so child processes do not inherit another process's performance.now origin. The existing original parent/native phase deadline remains mandatory. On a fast exit, the exit handler reads and validates the child's recorder handshake before recording the exit, avoiding reliance on the next polling tick. Child completion parentPid and ledgerOwnerPid are recorded distinctly. Missing child close/completion or resource-invalid raw memory cannot produce a successful parent completion.

verify.cjs recursively reconciles raw root/child handshakes, completion records, ordered start/hello/exit/close journals, exact parent identity/run, sample counts/byte counts and raw memory across the recorded tree. It rejects PID reuse/cycles, missing or truncated evidence and oversized input. Reader callbacks must be bound to the owned run and enforce file-size/path limits before reading, as in the runtime adapter. The future host adapter must also reconcile the observed worker graph with its native owned-descendant evidence; a self-reported graph is not independent OS process enumeration.

## Scope boundaries retained

Available RAM2048MiB floor,768MiB compiler V8 heap,500ms observers,1200 samples/1MiB per memory artifact and mandatory typechecking remain. Existing CPU>=4/AC admission and ongoing checks, whole-phase/command/cleanup deadlines, source/config/output hash checks, native Job containment and no-campaign-retry policy are not replaced by these APIs. They remain required in the versioned execution harness. New ledger/file/tree bounds and handshake checks add rejection conditions; they do not enlarge existing safety budgets.

No installed loader or Next source was modified. No local app, frozen W5/R5 source, existing test, receipt or sealed evidence was edited. No subagent was used. No application/CSS/native compiler, real worker/thread, service, browser, dependency install, host preflight, receipt activation or physical campaign ran.

## Verification evidence

-31/31 offline regressions passed using injected file stores, EventEmitter child processes, fake clocks/threads and installed schema/tokenizer checks.
-21/21 syntax-valid in-memory faults detected under the passing final baseline, covering typecheck bypass, disabled optimizations, parallelism, CSS takeover/metadata/import ordering, memory floor, lost heap/preload, missing close, abnormal exits, lost child environment, I/O failure, handshake timeout, missing memory, late forks, fast-exit reconciliation, completion parent identity, raw-tree count/hello evidence and wrong bundler mode.
-9/9 CJS syntax checks passed. Source hashes recorded in source-inventory.json.
-All18 sealed W5 evidence hashes reverified; passing R5 saved verifier again reports12checks and zero live calls.

Initial fault results are preserved. One initial CSS-takeover mutation deleted the entire unbraced loop body and was rejected as invalid JavaScript, so it was not counted as a detected behavioral fault. The mutation was corrected to an empty statement and then detected behaviorally. Final results are in final-v2/; earlier results remain available. No existing product tests were weakened or edited.

## Remaining binding before a packet

Connect these APIs into a new versioned isolated collector/preload and snapshot derivation. Bind exact Next/Tailwind/bridge source hashes, CLI args, profile/config bytes, owned run/receipt, original absolute deadlines and all artifact readers. Install the fork recorder before framework modules can retain unguarded child-process references; reject late/duplicate installation. Reconcile the graph with the frozen native host's descendant/exit evidence, seal every worker artifact, and require the recursive verifier plus W5 TypeScript-success/config/output checks in final acceptance. Add adapter-level injected regressions/faults, then prepare and review the exact inactive packet. Do not activate or execute one automatically.

The concrete generated Webpack configurations, native Tailwind output, complete route/CSS/browser parity, real fork argument propagation, OS cleanup coverage and hardware peak memory still need qualification under separate authorization. Include CSS comparisons in the already required build/rehearsal qualification; do not infer performance from mock outputs. W5 remains consumed with no retry. AI Investigation remains incomplete and live model calls stay disabled.

Uncommitted: new bridge source/tests, audit artifacts, this report and shared status updates. No commit or push.
