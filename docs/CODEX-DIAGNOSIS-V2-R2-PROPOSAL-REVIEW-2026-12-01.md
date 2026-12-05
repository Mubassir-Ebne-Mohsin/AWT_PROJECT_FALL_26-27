# Codex review: corrected diagnosis V2 and prospective R2

2026-12-01. **ACCEPTED as a corrected diagnostic checkpoint and engineering-only proposal ready for owner Stage A decision. No blocking findings within this scope.** No owner permission is added by this review. Antigravity remains sole implementation owner.

## Exact reviewed artifacts

- Corrected diagnosis: docs/REGION-LAB-TIMING-R1-SCREEN1-DIAGNOSIS-V2-2026-12-01.md, SHA25605ac1dfae8e6dbe33940ede3678ba71b76366041a1e640720fecb7115b00894a.
- Proposed packet: calibration/region-lab/timing-feasibility-r2.proposed.json, SHA2565fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b.
- Guide: docs/REGION-LAB-TIMING-FEASIBILITY-R2-PROPOSAL.md, SHA2561d06de2eb5c861216a4e0c3b9deeaed061ae82e0253f6a2ffe18534fdfb0c272.

## Diagnostic corrections accepted

Previous R1: durations now accurately describe full host-sampler lifecycles;1013.5146ms is elapsed since planned target, not measured actual-start duration. Synthetic counterexample catches invalid lower-bound interpretation. sampleInFlight/reqId evidence is bounded without claiming a particular child execution phase.

Previous R2: completed sampled resource gates pass without claiming CPU/system scheduling or transient host conditions ruled out; ELU identified as event-loop activity only. All156 burst spacings and selected75-member conditional subset disclosed separately. Timer granularity is hypothesis only, partial211-root p99 is not a valid full-cell acceptance result, and baseline common monitoring is acknowledged.

Previous R3: unmeasured10-30ms/zero-contention claims removed; proposed native helper remains an empirical engineering candidate.

## Proposal scope accepted for Stage A decision

New helper/broker/R2 modules and sub-phase observations are specified prospectively;1s cadence,2s freshness, all original timing/resource/cleanup limits and matrix structure retained. New seed9209, hash domain, IDs, receipt and ledger avoid consuming/reinterpreting R1 authorization. Frozen R1/V3/V4 sources, binaries, tests and consumed screen preserved. Strict helper output/exit/unknown-power handling, pre-resume containment, single parent broker, bounded IPC/cleanup, source pinning and no fallback retained. No timer-resolution/priority/spinning workaround is proposed.

Stage A covers NEW source and synthetic/fault tests only. Stage B requires a separately reviewed exact source/build/native-validation packet; Stage C requires separate final measurement package and one-attempt authorization. This review is not approval of future implementation, builds or native/measurement schedules.

## Fresh verification

Replayed both submitted modules using in-memory output-path redirection only, preserving original files and imports. Corrected diagnosis replay exactly matches20968037555cc01e8553128ef38c414e181c2e23eecac9aaf8f5ce4d127ac7db. Proposal verification replay exactly matches9c25377dca623b1c3ffbc9de46f06f048e23bc17a57618830b0c43dafa30589d.13/13 saved-run files,9 parent pointers,11 historical artifact hashes and6/6 assertion-based proposal mutations pass. Synthetic duration-bound check passes.

Additional independent checks compare EVERY R1 limits field, workload rates/repetitions/durations/total, and all9 mode/rate/position entries; unchanged. Fresh seed verified9209. No application tests were rerun because there is no runtime implementation in this checkpoint. No compiler/native command, physical preflight/screen, SQL, API/network, model fit or ledger mutation performed.

## Requirements for subsequent engineering review (not new method approval)

- Sub-phase timestamps must have explicit clock domains and observation semantics; broker resume acknowledgement is not a measured child API-start timestamp. Preserve start/progress information for failed/in-flight operations too so incomplete samples do not recreate the missing-start evidence gap.
- Stage A should define how the broker securely receives/binds the frozen helper digest after the Stage B helper build, avoiding a circular source-approval/build dependency or silent source edits/rebuilds. Preserve the one-build/freeze review sequence.
- Stage B must concretize sample counts/order, sequential AND dual-sampler coverage, warm/cold definitions, immutable deadlines, stopping rules and an agreed sufficient-margin criterion before executing tests. The packet's e.g.20 ticks/insufficient margin wording is prospective, not a registered native experiment. A small-sample nearest-rank p99 must not be presented as a precise tail estimate.
- Clarify hello-anchored as the monotonic clock mapping, not a cleanup deadline fixed5s after hello; cleanup deadline remains established for cleanup and covers all owned exits inside its5s budget.

## Next step

Owner may explicitly approve ONLY Stage A for exact packet5fd608ea329669fd2a274dcdfb4a955afb4e6ed8b7c0a77b6705523f9aa7af4b. Antigravity may then implement versioned R2 source/synthetic checks and return for Codex review. No C# compilation, native execution, physical preflight, measurements, receipt activation or ledger reset is authorized by Stage A.

Evidence: docs/audit/region-lab-calibration-2026-11-28/diagnosis-v2-r2-codex-review-20261201/review.json, diagnosis-replay.json, proposal-replay.json. No commits/push. Shared notes/review outputs uncommitted; claim released. Stage8 remains incomplete, R1 attempt consumed, historical simulator29pass/9fail/4inconclusive unchanged.
