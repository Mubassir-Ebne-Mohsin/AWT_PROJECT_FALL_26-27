# Stage 8 checkpoint 2 V2: Codex review

2026-12-01. **ACCEPTED within the execution-binding engineering and prospective package scope. No blocking findings in the reviewed change.** This is checkpoint acceptance, not measurement authorization or Stage8 completion. Antigravity remains sole implementation owner.

## Exact reviewed package

- File: docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201-v2/timing-r1-v4-final-package-20261201-v2.json
- SHA256: d2593b14c725e3d8fc1cd803bcc056d27504728bfb72bb382a3d12024b388d29
-44-file source inventory SHA256: c857ca480852f9d2852d57e82792db9c163f9f17e6fcd707921dfd4743182c75
- Proposed run ID: timing-r1-20261201-screen1
- Guide: docs/REGION-LAB-TIMING-R1-FINAL-PACKAGE-2026-12-01-V2.md

## Prior P1 resolution

Inspected full new timing-r1-package-binding-v4.mjs, harness integration,8-test binding suite, generator/verification runner, refreshed package and guide. Both physicalPreflightV4 and runTimingCampaignV4 call the verifier before constructing/starting a broker. The verifier checks the explicit receipt package path/digest, complete expected source inventory, protocol/containment/broker provenance, all nine fixed plans, unchanged limits/analysis and approved run ID. Conflicting/corrupt ledgers and an existing requested run directory are refused before initial native work. The active-run flag is internal to the campaign closure and set only after writing registration; subsequent cell preflight permits only that run's own readable ledger while rechecking package/source binding. Runtime source-drift checks remain.

The previous in-memory wrong-hash/wrong-run counterexample is now rejected with zero broker.start calls. Positive-path tests use a broker.start sentinel that stops before any OS spawn; they demonstrate reachability after successful binding, not physical execution correctness. Approved package/inventory/run fields are stamped in registration/report; the CLI does not expose auditSha256 overrides and uses the package digest default.

## Fresh independent verification

- Replayed Antigravity's submitted runner to an exclusive Codex output: **115/115 synthetic tests pass**, no failures.
- **6/6 runtime binding assertion faults caught**; four changed/new ESM syntax/scoped-lint checks clean.
- Submitted verification-v3 digest956b3cb1f44aa143e140492999f4ac46a4c8d9af2da11461238327cc3724628a verified.
- All44 live source pins/aggregate,9 plan identities/hashes/root counts, schedule fields/151000ms total, limits and analysis match the refreshed package.
-64 prior frozen and12 historical hashes replayed successfully;20 protocol/broker/review/history references independently recomputed. V1 package and historical failures remain preserved.
- Eight additional Codex checks: exact in-memory binding accepted; isolated wrong package hash, inventory hash, package/run linkage and containment hash rejected; own consumed ledger refuses new admission; matching active ledger accepted for cell continuation; corrupt active ledger rejected. No on-disk receipt activation.
- Fresh deferred CLI preflight/measure both exit2 PHYSICAL_NOT_AUTHORIZED, no ledger/run directory/consumed attempt.

## Limits and next authorized boundary

Power wording now accurately preserves initially unknown power as power-unverified, battery refusal and loss-of-readable-AC refusal. Previously disclosed P3 NaN/closePorts observations remain unchanged. Checkpoint1 narrow rollback acceptance remains intact. This review does not independently recertify every historical native/model result. Integrated physical broker/worker performance, host eligibility and numerical simulator calibration remain unverified.

**Next is separate explicit owner authorization** for physical preflight and exactly ONE nine-cell screen pinned to package d2593b14c725e3d8fc1cd803bcc056d27504728bfb72bb382a3d12024b388d29, inventory c857ca480852f9d2852d57e82792db9c163f9f17e6fcd707921dfd4743182c75 and run ID timing-r1-20261201-screen1. Only after that authorization may Antigravity archive the deferred receipt and activate the exact documented receipt schema. Keep all existing resource/timing/cleanup gates, exclusive consumption ledger, failed/partial evidence and no-automatic-retry rule. Checkpoint3 is the subsequent result review.

No implementation, old test, approval receipt or prior audit changed by Codex; no native workload, physical host preflight/screen, SQL, compilation, commit or push. Review artifacts and shared notes remain uncommitted. Stage8 incomplete; last full reported accuracy remains29 passed/9 failed/4 inconclusive.

Evidence: docs/audit/region-lab-calibration-2026-11-28/checkpoint2-v2-codex-review-20261201/review.json, replay.json and independent-evidence.json; independent-review.mjs is reproducible only after selecting a fresh exclusive output/ledger path.
