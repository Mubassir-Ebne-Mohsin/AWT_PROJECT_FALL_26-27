# Codex Stage B V3 R3/R4 integration review

2026-12-02. **CHANGES REQUIRED: two fixture ownership/abort blockers. Stage B V3 is not ready for native authorization.** Antigravity remains sole implementation owner. R1/R1a and the narrow R2/R2a/R2b source/synthetic acceptances remain historical checkpoints; new fixture integration must preserve those contracts.

## Reviewed checkpoint and fresh evidence

Packet SHA256 d823ae91e77ed51e22709e35ff109d602dc61548959c2c6caa3a0d0c5240e860; fixtures daa253293d9dfc4b8f840111e95bdb754fd4788fda41af14d49b5e42698ad570; submitted audit2bc6832c5e7e06feb2434e5f12766d966098e22da74f4d103d90b3bef81a00a6. Inspected actual CLI routing/source verification, build provenance persistence, phase summaries, observed-count enforcement, fixture adapters and broker/native cleanup contracts.

Fresh exclusive verification replay passed104 tests (51 R2+53 compatible frozen),15 assertion mutations (8 runtime+7 packet) and18 syntax checks;30-file closure matches with0 missing imports.44 prior V4 pins and consumed screen1 manifest preserved; Stage B/C deferred CLIs deny; no R2 binaries or ledger. Green suites do not detect the two counterexamples below. Existing audits retained.

## [P1] Check10 treats broker exit as verified owned-tree cleanup

calibration/region-lab/lib/timing-r2-stage-b-fixtures.mjs:276 skips cleanup and marks closedCleanly when emergencyExitVerified && broker.exited, without checking activeJobIds or affirmative tree-exit evidence. Lines880-887 and904-906 set this flag from framing-fatal broker exit or clean stdin-EOF exit alone.

Independent exported Check10 probe supplies observed launches and expected framing/EOF exits while both broker activeJobIds sets retain one unverified owned job. Check10 returns passed:true,cleanupComplete:true,unresolvedContainers:0 and empty unresolvedIds despite two known unverified job IDs. The fake shutdown method would return negative proof, but is bypassed. This is an adapter counterexample, not a claim that real Windows children actually leaked.

The pinned C# EmergencyCleanupAllJobs requests TerminateJobObject, closes handles and clears ActiveJobs without waiting/querying affirmative empty-tree proof. Thus broker exit and intended kill-on-close behavior do not establish observed child/descendant exit within the cutoff. Preserve owned identities/debt until authoritative bounded exit proof is obtained. Add independently observed owned-process/tree evidence for the emergency paths, or fail closed/inconclusive when proof is unavailable. Never manufacture empty debt from broker exit or a cleared native dictionary. Any changed native methodology/source requires separate packet/version review before execution.

## [P1] Fixture execution can resume after abort and acquire a new broker

buildCheck's aborted flag is checked only in the executor catch branch (line423); successful awaited continuation is not fenced. createCheckTrackerR2.openBroker/launch/RPC dispatch have no abort-generation fence, and onAbort merely starts cleanup of brokers known at that time.

Independent Check10 probe pauses its first launch, invokes check.onAbort with a fixed cleanup cutoff, then resolves the paused launch successfully. The executor continues and opens Broker B: broker count1 at abort becomes2 afterward. The late executor even returns passed:true in the probe. Real runner timeout races do not cancel the executor promise, so cleanup can finish while a late continuation acquires new owned resources outside its snapshot.

Fence broker creation, child launch, RPC/resume and post-await continuation with a monotonic abort state. Propagate the abort signal/shared cutoff into fixture adapters. On abort, prevent all new work; quarantine late handles/ownership and join their cleanup under the ORIGINAL cutoff or retain explicit unresolved debt. Do not reopen/reset abort state for an in-flight check, renew cleanup windows or relabel late success. Add delayed hello/launch/completion regressions proving no later fixture broker starts, no late child can escape ownership accounting, and final evidence retains cutoff failures/debt.

## Next narrow Antigravity correction

Archive the reviewed V3 source/packet/audits. Fix these two R4 fixture gaps in source only, preserve accepted transport/scheduling/cleanup contracts, add counterexample regressions plus targeted assertion mutations for each gap, and rerun relevant synthetic/preservation verification. Follow AGENTS.md before correcting genuinely obsolete existing tests. Do not broaden the implementation scope.

Return a fresh proposed packet/version with rehashed full source closure, accurate guide and exclusive evidence; preserve V3 byte-for-byte. Update resolution claims to reflect review outcome. Codex must re-review before exact owner Stage B build/native authorization. No compilation, native fixture execution, physical preflight/measurement, receipt activation, ledger creation/reset, gate relaxation, commit or push.

Evidence/scripts: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v3-codex-review-20261202. Review and shared status notes uncommitted; claim released. No implementation edits by Codex. Stage8 remains incomplete; latest full reported accuracy29passed/9failed/4inconclusive of42 and consumed R1 attempt preserved.
