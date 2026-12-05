# Codex review: frozen Win32 broker native checkpoint

2026-11-30. Decision: changes required before V4 integration or requesting a timing-screen run. Antigravity retains implementation ownership.

## Evidence and limits

Verified submitted native audit SHA256 6d4e1eed0c576e2a882905a61e07bb4386264ef72d1d5011631964117c1e004d, all eight submitted file hashes, ten frozen diagnostic sources and 22 saved PostgreSQL artifacts. Reviewed source, adapter, approval receipt, build provenance and native tests. The eight native passes and five fault catches are submitted evidence, not independently replayed native results here. Independently reproduced three adapter contract gaps with synthetic inputs, zero broker/process execution. Cleanup deadline finding below is source review, not an observed native overrun. No new native workload, compiler, physical timing campaign, SQL, implementation/test edit, commit or push.

## Findings

1. **[P1] Parent registration happens after child execution resumes.** Native source timing-r1-win32-job-broker.cs:1251 calls ResumeThread; the successful launch reply follows at :1273. Adapter timing-r1-win32-broker-adapter.mjs:302 awaits that launch reply, then calls onPreResume at :322. Therefore the approved parent-coordinator registration callback is post-resume, even though the broker's internal ActiveJobs entry is installed before resume. Those registries are not interchangeable under the specified contract. A rejected/blocked parent registration permits execution before rejection. Synthetic callback ordering confirms launch reply precedes onPreResume; native source supplies the actual ResumeThread ordering. Fix with a genuinely pre-resume parent acknowledgment/ownership protocol, or another demonstrably equivalent approved approach; test delayed and rejected registration, asserting no child code runs before successful parent registration. If a changed command/protocol contract is needed, submit its prospective method delta for owner approval before activation.

2. **[P1] Failed rollback is reported as successful without exit proof.** Adapter :323-326 discards termination/verification exceptions and results, then calls onRollback with rolledBack:true. Counterexample: registration throws; terminate returns ok:false; verify returns exited:false/verified:false; callback still reports rolledBack:true. createOwnedChildScopeV3 consumes that Boolean and records the quarantine as rolled back. Preserve unresolved ownership and fail closed unless handle-bound root and descendant exit proof is actually successful. Test failed termination, missing/negative proof, thrown RPCs and expired cleanup independently. A failed verification cannot become rollback success merely because the launch promise rejects.

3. **[P1] Native waits and shutdown do not enforce the remaining shared cleanup budget.** Native HandleTerminate :1419 waits 2000ms after a one-time entry expiry check. HandleShutdown :1535 snapshots expiry once, then loops jobs with separate 2000ms waits at :1550 and no renewed cutoff check before subsequent jobs/proof. Starting close to the absolute cutoff can leave work waiting beyond it; a successful pre-expiry call does not prove completion within budget. Adapter shutdown :263 can also wait timeoutMs for the RPC and then another timeoutMs for exit. Clamp each wait/RPC to the same absolute remaining budget, recheck before every next operation and before accepting proof, and report late evidence invalid. Preserve emergency handle-close cleanup without calling it an in-budget successful proof. Add controlled near-cutoff/multiple-job/slow-exit regression evidence. No actual overrun was induced by Codex.

4. **[P2] The receiving adapter does not enforce 4096-byte control frames.** onStdoutData :124 appends without a byte cap and parses complete lines without validating size. Direct synthetic calls retain an 8192-byte unterminated buffer and accept an 8226-byte reply as successful. Request-side bounds and the normal broker emitter do not test or enforce receiving-side limits. Reject oversized/malformed responses fail-closed with bounded buffering, settle pending requests safely and clean up owned jobs. Add fragmented, multibyte, oversized-without-newline and oversized-complete-frame tests. The broker input reader also delays oversize rejection until newline/EOF; review it against the approved immediate-rejection contract.

## Antigravity next task

Preserve this frozen source/binary/provenance and all submitted native evidence. Prepare a scoped corrective candidate addressing findings 1-4, with fault/regression coverage; do not silently overwrite the frozen binary or erase earlier failures. New native source requires explicit build provenance and a new binary hash before controlled verification. Keep compiler compatibility, limits, profile isolation and the deferred timing receipt unchanged. Return any necessary prospective protocol delta for review, followed by corrected candidate evidence under the applicable authorization. Do not request or execute the nine-cell timing screen yet; V4 activation and Stage 8 completion remain pending.

## Coordinator artifacts

- docs/audit/region-lab-calibration-2026-11-28/win32-broker-coordinator-counterexamples.json
- docs/audit/region-lab-calibration-2026-11-28/review-win32-broker.mjs

All coordinator review files are local and uncommitted. Reviewer claim released. No implementation approval or measurement authorization granted by this review.
