# Codex final Stage 9 evidence review — 2026-12-15

Verdict: the saved isolated acceptance evidence is verified, including INV-04 V6 builds and INV-05 V12's 19/19 rehearsal checks. The historical Stage 9 acceptance scope and productionCalibrated:false limitation are supported. Current release approval is CHANGES_REQUIRED: the working UI has changed since that acceptance, and one documented deployment test is absent from the closure commit. This review does not reclassify preserved passing runs as failures or approve the newer UI through inheritance.

## Findings

### R1 — P2: current UI is outside the tested release identity

Four differences from the accepted INV-05 source inventory:

- web/src/components/region-lab/region-lab.tsx — changed
- web/src/components/region-lab/regional-canvas.tsx — changed
- web/src/styles/region-lab.css — changed
- web/src/components/region-lab/region-topology-preview.tsx — added, untracked

The registered image-source hash is e42a248519ffb32e80b11fd4a066c87b5731c2efe480bca5cb6f0f90687ecd81; the current hash is 4961619536a0e603697b167fc6ad368931e61e6370424c987d591bd1833b1ede. Actual read-only verifier calls reject the current tree: verifyBuild returns APPLICATION_SOURCE_CHANGED and verifySaved returns SOURCE_MANIFEST_CHANGED. These expected safeguards preserve the earlier evidence; they do not indicate that its physical run failed.

The new studio introduces hidden tab panels for Workload & Outage / Policies (V2) (region-lab.tsx around lines 1218–1256). Existing stage9-workflows browser journeys still access policy controls directly, including the narrow-layout journey around line 49, without switching those tabs. Browser/performance/manual accessibility evidence collected before this UI change cannot establish its behavior. Static inspection identifies the coverage mismatch; this review did not launch a browser or claim a new browser failure.

Required follow-up: adapt the focused journeys to the current navigation, verify the affected browser/accessibility/performance behavior, and reconcile the final source/build identities. Do not reopen numerical qualification solely because layout changed; use actual change impact to determine further checks.

### R2 — P2: a documented deployment test cannot be reproduced from the closure commit

At closure commit af2ce056f94484dd68bd5d7ff9540d8539f97792, git ls-tree does not contain deploy/environment.test.cjs. git check-ignore -v attributes this to deploy/.gitignore:1 (environment.*). Nevertheless deploy/README.md:63 instructs node --test deploy/environment.test.cjs, and the registered verification inventory includes that file. A clean checkout lacks this documented test.

Of 1,231 registered paths, 1,142 are present in the commit. The other 89 comprise this test, generated web/next-env.d.ts and 87 browser test-result artifacts. Generated files need not all be committed; their inclusion in the source manifest must be explicitly reconciled with a reproducible build procedure or correct exclusions. Preserve the old packet/snapshot rather than changing its hashes retrospectively. Add only a narrow exception for the intended nonsecret test; never include private environment data.

The registered source snapshot itself remains intact. The defect concerns clean-checkout reproducibility and release reconciliation, not corruption of the passing run.

## Independently verified evidence

- Five final closure artifact hashes match, including the manual accessibility record, closure report and OFF-05 reconciliation.
- Rehashed archived inventories: V20 70 entries; INV-01 79; INV-02 7; INV-03 495; INV-04 29; INV-05 160 — 840 entries total, without claiming they are all unique.
- The exact INV-04 1,231-file source snapshot verifies. Image IDs, Linux/nonroot user settings, run labels, consumed receipts, packet hashes and INV-05's image binding agree.
- INV-01 evidence reports 14/14 cells, 44/44 aggregate gates and 274/274 lifecycle gates. INV-02's saved automated performance/accessibility verification is intact. Prior numerical acceptance was not rerun.
- INV-04 and INV-05 independent host records verify successful exits and zero survivors (five and two owned job trees respectively). Their explicit authorized profile is >=2048 MiB preflight and a 512 MiB mid-run floor, >=4 CPUs and AC. Observed minima 544/783 MiB satisfy that versioned profile. The active owner authorization receipts explicitly include the 512 MiB floor; this is not assessed against the superseded all-run 2048 MiB rule.
- Recomputed the final rehearsal proof from the saved workload, external cleanup and host evidence: 19/19 checks, zero owned resources and all registered ports free. Verified browser V2/login/cancellation/comparison evidence and JSON/PDF exports, restart identity, readiness and four rejected operational faults.
- Rehashed the PGDMP backup and matched all eight populated source/restored tables by counts and canonical content digests. The safe empty-clone rollback/reapply proof is present.
- Manual accessibility is recorded as OWNER_ATTESTED_MANUAL_WALKTHROUGH with six passing items and no observed defects. Its guide/record hashes verify. The reviewer did not independently repeat that human session, and it predates the current UI changes.
- Fresh offline rerun: 103/103 release tests, 9/9 adapter source faults and 6/6 readiness source faults. The process-boundary test uses injected fakes and explicitly reports nativeLoaded:false / processExecuted:false.

Git HEAD is af2ce05, so the frozen closure document's statement that all Stage 9 work is still uncommitted is historical, not the present Git state. The newer UI and review/status files remain uncommitted. Remote synchronization was not checked over the network, and this review makes no new push claim.

## Scope, limitations and next task

Historical isolated acceptance evidence: VERIFIED. Public deployment/general production calibration: not claimed. Current changed workspace: not release-verified until R1/R2 are resolved. Stage 8 remains outside this review and retains its prior completion status.

Next task: repair clean-checkout test inclusion and bring the focused browser checks in line with the new studio tabs, then verify the changed UI and reconcile the next release candidate. Obtain the appropriate authorization before any new versioned physical campaign; do not rerun consumed receipts. Preserve all original results and closure artifacts.

Only new audit/review files and shared handoff/status documentation were written. No implementation/tests, frozen packets, original evidence, owner services, source thresholds, receipts or Git commits were changed. No Docker, database, browser, native compilation/loading, preflight, physical run, commit or push occurred.

Audit notes: the first reader attempt treated INV-03 run-relative paths as repository-relative; the reader was corrected. The subsequent commit-inventory mismatch exposed the missing paths recorded in R2. One Git blob needed explicit LF-to-CRLF checkout normalization to compare its Windows-byte source hash. All intermediate logs are retained; no evidence was altered to pass verification.

Audit: docs/audit/codex-stage9-final-review-20261215/verification.json, current-release-rejections.json, offline-tests.log, adapter-faults.log and readiness-faults.log. Review claim released; review changes uncommitted.
