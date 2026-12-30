# Stage 8 checkpoint 2: Codex review

2026-12-01. **CHANGES REQUIRED: one P1 execution-binding blocker.** Reviewed exact package 2e0636de871083af822ddd546514c7ad0f69e533159eadb2b35fa5dc29439fc1 and docs/REGION-LAB-TIMING-R1-FINAL-PACKAGE-2026-12-01.md. Antigravity remains sole implementation owner; Codex made no implementation changes.

## R1 [P1] Bind the approved package and run before broker startup

Guide lines74-85 require one campaign pinned to this exact package and inventory, but the documented CLI at calibration/region-lab/timing-feasibility-v4.mjs:21-23 reads only the generic timing/containment receipts. timing-r1-core.mjs authorization checks protocol SHA, engineering and attempt flags, never package SHA, expected inventory or proposed run ID. runTimingCampaignV4 forwards straight into runTimingCampaignV3; the latter performs physical preflight before capturing current sources for registration. Comparing sources against their registration later detects drift during a run, not a change between this review/approval and registration. Neither command loads the final package; auditSha256 defaults to null.

**Reproduced with no native execution:** a copied receipt existed only in memory, with authorized attempt flags, all-zero package and inventory hashes, receipt run ID timing-r1-20261201-screen1 and requested run ID timing-r1-unapproved-run. The authorization function accepted it. Calling the actual V4 campaign reached the broker's start method. That method was replaced in memory with a sentinel throw BEFORE any OS spawn; shutdown/EOF were also stubbed. No receipt on disk was activated or changed and no worker, broker or SQL workload ran. See review-evidence.json counterexample.

Thus the proposed activation command can consume an authorized attempt using a different source baseline/run than the one reviewed. A manual stop instruction and document-only mutation tests do not establish the exact execution contract. This is a package-to-runtime binding defect, not a claim that the current deferred receipt allows execution.

**Antigravity correction:** define the exact activation-receipt schema and add a reviewed entry-point/wrapper guard that validates package bytes against the explicitly approved digest, receipt/package linkage, complete expected source inventory and proposed run ID before any native preflight or campaign side effect. Fail closed on missing/mismatched bindings. Validate the exact schedule/protocol/provenance linkage through that package; retain runtime source-drift checks, exclusive ledger and all existing gates. Include pre-start ledger/run-directory conflict checks as required by the package stop conditions. Do not edit frozen historical artifacts. Any new/changed runtime file must be pinned in a NEW refreshed package; preserve 2e0636de... and its audit as reviewed historical evidence. Add no-native positive-path sentinel and negative missing/wrong package, source, run-ID and conflicting-ledger tests with assertion-based faults. Return checkpoint 2 for review before seeking measurement approval. Do not activate the receipt or run measurements as part of this fix.

## Verified without discrepancies

- Exact package digest 2e0636de871083af822ddd546514c7ad0f69e533159eadb2b35fa5dc29439fc1.
- All39 current source pins and aggregate8af8ee92... match the package.
- All9 deterministic plan identities/hashes/root counts, seed9103, timing fields and151000ms schedule match the approved packet; limits and analysis objects exactly match.
-64 frozen/prior preservation hashes plus19 protocol/broker/review provenance references independently recomputed successfully; historical draft/guide and deferred timing receipt unchanged.
- Fresh actual CLI --preflight and --measure both exit2 with PHYSICAL_NOT_AUTHORIZED, no ledger, no run directory and no consumed attempt.
- Submitted6 faulty-package mutation results were inspected, not re-executed: the generator is exclusive/create-once. Those are document-object tests and do not exercise activated runtime binding. Prior107-test engineering suites were not redundantly rerun for this unchanged-source package review.

## Minor documentation clarification

Guide line64 says AC power is required; unchanged protocol commonMonitoring.power and resourceGate explicitly allow unknown power as power-unverified unless previously readable AC is lost. State this accurately, or explicitly propose/reapprove a stricter gate; do not claim the unknown-power policy changed silently. This wording does not independently block the numerical method.

## Handoff and limits

Checkpoint1 narrow R1 acceptance remains intact. Checkpoint2 is not accepted for activation; Antigravity owns the binding correction and refreshed package, then Codex reviews. No native workload, physical preflight, screen, model fit, SQL, old test edit, package/receipt edit, commit or push. Review outputs and shared coordination notes are uncommitted. Stage8 remains incomplete; last full reported accuracy remains29 passed/9 failed/4 inconclusive.

Exclusive evidence: docs/audit/region-lab-calibration-2026-11-28/checkpoint2-codex-review-20261201/review-evidence.json and review-probes.mjs.
