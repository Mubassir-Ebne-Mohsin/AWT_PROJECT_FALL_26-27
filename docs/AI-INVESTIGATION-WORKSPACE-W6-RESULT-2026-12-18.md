# W6 consumed Build failure analysis

W6's single Build attempt is consumed. All25 sealed file hashes independently match. The run did not produce a qualified build and must not be retried.

Preparation exited0. Next16.4.6 selected Webpack, enabled webpackBuildWorker and webpackMemoryOptimizations, and entered optimized compilation. Compiler root1556 recorded fork22544 and accepted its recorder handshake. Root and child hello files bind1556->13428 and22544->1556 respectively.

The stop sentinel names worker22544 and reason UNREVIEWED_WORKER_LAUNCH. Compiler stderr points directly to the bridge guard's replacement for child_process.spawn. That replacement rejects every spawn call; the compiler/worker exited2, so the launcher reported PHASE_FAILED_NO_RETRY:build. This is a coverage/integration limitation of the guard Codex implemented, not evidence of a memory-floor failure or a general Webpack defect.

Recorded available RAM minima: parent2340.21875MiB, preparation2342.0078125MiB, compiler2435.80078125MiB, worker2446.4140625MiB; all above2048MiB. These are sampled observations, not proof of complete memory coverage or final peak usage. Root compiler sampled RSS reached99.19140625MiB and worker89.953125MiB before this early abort; do not interpret them as successful-build peaks or a numerical memory improvement over prior runs.

The existing error captures the blocked API but not the requested executable/arguments or the originating framework/dependency caller. It is therefore premature to claim that a specific helper is safe or to allow arbitrary spawn. The empty worker journal and missing completion/exit records are consistent with abort during an unreviewed launch; they do not qualify the worker tree. Whole-Job cleanup proof reports root13428 exit2, rootExited:true, activeProcesses:0, verified:true and hostDescendantsVerifiedEmpty:true. No lingering owned processes are reported by that saved proof.

Next source-only work should locate the exact installed dependency spawn path, reproduce it with injected fakes, and implement a bounded launch classifier with redacted executable/caller evidence. Any permitted Node/helper launch must retain exact source identity, ownership/containment, preload/heap binding where applicable, recorder handshake, memory and exit/close reconciliation and original deadlines. Unknown launches must remain blocked. Do not remove the guard globally or weaken any RAM/typecheck/cleanup gate. No new run should be prepared until that path is understood and its negative regressions pass.

No source implementation, existing test, receipt or sealed evidence was changed in this analysis; no build/preflight/native work reran. Supplemental JSON is outside the sealed run. Passing R5 evidence is preserved. Rehearsal remains inactive; live model calls remain disabled; AI Investigation remains incomplete. Uncommitted review/shared docs; no commit/push.
