# Webpack, CSS and worker compatibility assessment

Verdict: FEASIBLE_WITH_IMPLEMENTATION_AND_VALIDATION_GAPS. A source-pinned Webpack candidate is plausible using the installed dependencies. No executable profile, packet or physical-run readiness is claimed.

## Installed evidence

Next16.4.6 supports --webpack, webpackMemoryOptimizations and webpackBuildWorker. Tailwind loader4.3.3 exposes Webpack LoaderContext types and its actual JavaScript uses ordinary this.async/getOptions/resourcePath/resource/addDependency/addContextDependency APIs. It calls the already installed Tailwind compiler/scanner/optimizer dependencies. Reuse does not appear to require another package, but actual native/CSS compatibility remains unqualified.

The existing application is configured only under turbopack.rules. A CLI switch alone would omit that Tailwind preprocessing. More importantly, the installed Next webpack-config.js canMatchCss/hasUserCssConfig detector treats a top-level CSS test/include rule as custom CSS handling, then removes its built-in CSS loaders, CSS extraction plugin and minifier. Simply adding an enforce:pre top-level CSS rule is therefore unsafe for this application.

Recommended source integration: walk the version-pinned existing nested CSS loader chains, retain their rule identities, predicates, sideEffects/issuer settings and Symbol.for('__next_css_remove') metadata, and append the existing Tailwind loader at the rightmost preprocessing position. Webpack normal loaders run right to left, so it preprocesses directives before Next's CSS/PostCSS handling. Increment the relevant css-loader/lightningcss importLoaders count to reflect the added preprocessor. Preserve CSS Modules behavior; do not attach to Sass, next-font, ignore/passthrough or unrelated chains by accident. Preserve all existing extraction plugins and minifiers. Assert expected supported rule shapes and fail closed on an unknown version/rule structure. Do not evade or patch Next's detector. This is an internal, version-coupled integration and must remain tied to exact installed source hashes.

Public references:
- https://webpack.js.org/configuration/module/ (loader ordering and Rule.enforce)
- https://nextjs.org/docs/messages/built-in-css-disabled
- https://nextjs.org/docs/app/guides/memory-usage

## Compiler and typechecking proposal

A future isolated profile should explicitly use --webpack with experimental.webpackMemoryOptimizations:true, webpackBuildWorker:true, parallelServerCompiles:false, parallelServerBuildTraces:false, workerThreads:false and cpus:1. Explicit build-worker enablement matters because a custom Webpack callback otherwise disables its automatic selection. Keep typescript.ignoreBuildErrors:false, complete route coverage and the W5 success-evidence requirement for TypeScript. Do not use compile-only/subset/skip-typechecking flags. Preserve current headers and local application configuration by deriving only the isolated snapshot.

Installed webpack-build/index.js creates one worker per ordered compiler, with isolatedMemory:false, numWorkers:1, maxRetries:0, then awaits worker.end() before moving to the next compiler when parallel compilation is disabled. Installed type-check.js likewise uses one worker with isolatedMemory:false/maxRetries:0. The common Worker wrapper parses process.execArgv and NODE_OPTIONS, inherits environment, and formats options for child processes. Its heap-option deletion is conditional on isolatedMemory:true; the inspected compiler/typechecker call sites use false. This supports a reviewed preload/heap-propagation design; it does not prove actual fork arguments, preload execution, exit joins or memory coverage on hardware.

## Observation and containment gaps before a packet

The existing compiler preload can produce separate main-thread process records when inherited by Node forks. File presence for some PIDs is not proof that every build worker was observed. New integration must bind the root and each spawned worker to an owned parent/start record, require its recorder handshake and valid memory/exit evidence, reconcile missing or unexpected descendants and reject worker crashes, missing joins, recorder errors or unconfirmed cleanup. Explicit workerThreads:false avoids attributing several V8 isolates to one process as though each were a separate RSS total. Do not sum RSS records as unique physical memory.

Require offline negative checks for lost preload/heap arguments, missing worker evidence, wrong parent identity, failed worker exit/close and attempted restarts. The campaign must retain one exclusive attempt/no automatic campaign retry and original phase/cleanup deadlines. Existing frozen native Job containment remains the boundary; no new native build or security reduction is justified. Windows fork/job behavior still needs evidence under the later authorized build.

## Offline assessment performed

Eight checks passed using the actual installed loader JavaScript with fake compiler/scanner/optimizer modules: plain CSS bypass, directive-loader protocol/dependency registration, production-optimization forwarding, CSS Module polyfill selection, compiler-error propagation, actual Next custom-CSS detector behavior, preservation of nested-chain/extraction metadata in a fixture, and installed Next schema acceptance of the proposed worker/memory/typecheck options.

Native Tailwind modules were not loaded. Returned CSS was deliberately fake and cannot establish real generated selectors, @import/@theme/@apply resolution, URL/font handling, cascade or visual parity. The nested-chain fixture is not an actual generated Next Webpack configuration. Real CSS/browser comparisons should be included in the already required build/rehearsal qualification, with critical utilities, custom styles, dark/light/responsive states and CSS Modules covered. No additional physical diagnostic run is prescribed by this assessment.

Audit contains source hashes and reproducible mock-only code. Initial scaffolding and mock-constructor setup errors were corrected in the new audit code and recorded; no installed source or existing test was changed. Eight passing checks are offline engineering evidence only. All18 sealed W5 hashes reverified; R5 saved verifier passed12checks/zero live calls.

## Next task and preserved scope

Implement the versioned Webpack snapshot profile, the guarded existing-chain Tailwind bridge and worker-observation/exit reconciliation, then add regressions and deliberate-fault checks before preparing any fresh inactive execution packet. Keep2048MiB available RAM, >=4CPUs, AC,500ms observers, existing heap/evidence limits, full integrity/typechecking, deadlines and cleanup requirements unchanged. A Webpack worker strategy may reduce retained compilation memory but no byte savings or8GiB fit has been measured.

No local application or frozen source/evidence edits; no profile rollout, dependency installation, source snapshot, native loading/compilation, actual CSS compilation, Next build, host preflight, service/browser startup, receipt activation or live model call occurred. W5 remains consumed with no retry. AI Investigation remains incomplete; R5 passing evidence is preserved. Uncommitted audit/report/shared docs only; no commit or push.
