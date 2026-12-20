# W5 consumed Build evidence review

W5's Build attempt is consumed. It failed the unchanged resource gate, with no qualified build. Do not retry this run.

All18 sealed evidence hashes independently match. Source-pinned preparation validation passes. The exact snapshot profile bytes and source/derived config lineage validate through verifySnapshotProfile. The Next/Turbopack log confirms turbopackFileSystemCacheForBuild disabled and begins optimized production compilation; compiler stderr is empty. The profile was applied, but this screen did not pass.

Preparation completed in12683.3131ms,34records, minimum available2125.140625MiB and sampled helper RSS134.69921875MiB. Parent sample28 at13744.1932ms records2029.64453125MiB available, below2048MiB. This is the exact recorded trigger, not a semantic TypeScript or compiler-error diagnosis.

Only two compiler samples were saved, at06:40:34.729Z and06:40:35.282Z; their sampled RSS maximum is83.77734375MiB. The parent trigger occurs later at06:40:35.672Z. These incomplete, non-simultaneous observations cannot establish the actual compiler/process-tree peak, distinguish every allocation from other host activity, or support a numerical memory-saving comparison with W4. Do not report83.8MiB as the compiler's complete peak or conclude the cache change solved memory pressure.

Saved native proof: root10936 exited125 during termination, rootExited:true, activeProcesses:0, verified:true, hostDescendantsVerifiedEmpty:true. R5 passing evidence and all frozen source/gates are unchanged. Rehearsal remains inactive; live model calls stay disabled. AI Investigation remains incomplete.

Next proposed engineering checkpoint is source-only Webpack/CSS compatibility assessment against the installed Next/Tailwind versions, including typecheck, worker-memory attribution and unchanged containment/cleanup requirements, before any fresh packet or run. Do not repeatedly rerun the local Turbopack screen or weaken resource/typecheck gates. No new implementation, packet, activation or physical execution occurred in this review.
