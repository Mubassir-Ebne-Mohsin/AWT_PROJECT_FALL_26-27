# Codex Stage 9 M2 R4 V3 narrow independent re-review - 2026-12-07

Verdict: ACCEPTED_SOURCE_ONLY. R4 P2 is closed; no new P1/P2 findings within this narrow helper/adapter scope.

## Exact reviewed inputs

- docs/REGION-LAB-STAGE9-M2-R4-CORRECTION-V3-2026-12-07.md: ebbb50c5147cf8b3d5e3bb607fe2d0c39b685e26f1d19fe47f4d6c284b8c3192
- docs/audit/region-lab-stage9-m2-contracts-v3-20261207/r4-canonical-fixtures.json: b1104210a86ac5bebe004f8f4acb9ce3fc7d1c84b7c1f04ea2de5b4111d3af80
- docs/audit/region-lab-stage9-m2-contracts-v3-20261207/verify-m2-contracts-v3.mjs: 8d9b97e709b5f07c98ce1d5a5531041ec3cd7c59d9d7ba5f61e09fabb6e17d72
- docs/audit/region-lab-stage9-m2-contracts-v3-20261207/consistency-review-v3.json: 6ca355f68439aa4deb5d45c8cb82296e365415a581300130cdb41041ddc050df

## Independent evidence

Replayed the complete V3 checker in an isolated VM, capturing its evidence write in memory. Its nested V2 replay also captures its evidence write; no submitted artifact was overwritten. Verified all four V3 hashes before and after execution. All 59 prior source pins, three planning files, four V1 inputs and four V2 inputs remain exact.

V3 replay: 8/8 canonical R4 checks and the submitted mutation proof pass. V2 replay: 16/16 structural, 8/8 valid, 22/22 invalid, 8/8 adversarial probe rejections, R2 7/7 and R5 5/5. The aggregate-result reference remains 365,151 bytes. These are isolated draft/reference checks, not application runtime validation.

Independently authored checks: 20/20 pass. Coverage includes the four-visit canonical graph; omitted properties default; invalid numeric/type bounds; legacy top-level override refusal; exact queue profile-version selection; missing/mismatched queue and pool profiles; cycles and unknown nodes; and 54 branching, reconvergent nested-queue / array-order cases. A separately constructed mutation restoring the incorrect top-level read returns 2 rather than 4 and is detected.

Source inspection confirms component-input.ts stores queue delivery attempts under properties and bounds them to integers 1..3; region-policy.ts multiplies visits using that canonical field. regional-scenario.ts resolves profiles by id/version and carries profile properties into normalized nodes. The V3 adapter is an admission-specific projection, not a complete scenario validator: callers still require the declared strict scenario/graph validation. Defaults in this helper do not loosen the existing runtime schema.

Evidence and reproducible reviewer script: docs/audit/region-lab-stage9-m2-r4-v3-codex-review-20261207/evidence.json and review.mjs. Run from the repository root with SF_R4_REVIEW_OUTPUT pointing to a new review-owned JSON output, then node review.mjs. Syntax check of the independent script passed. No application runtime, browser, Worker, native, SQL, service, preflight, physical measurement, commit or push occurred.

## Acceptance boundary and next work

The V2 contract baseline together with the exact V3 R4 addendum is accepted SOURCE-ONLY for subsequent implementation. Prior R1/R2/R3/R5 review acceptance remains intact. Historical V2 failure evidence is retained and is superseded only for R4 by this reviewed addendum.

Stage 8 remains COMPLETE for its controlled frozen scope, productionCalibrated false. Stage 9 INCOMPLETE; S9-M1 COMPLETE; S9-M2 PARTIAL. No canvas, editor commands or numerical extension implementation is certified by this review. Next bounded engineering work: M2 editor command/draft-model foundation and canonical adapter integration, followed by interactive regional canvas and properties using that single model. Numerical extensions remain M3a-M3e work; no physical or deployment authorization is granted here.

Only this review report, its two audit artifacts and three shared status documents were written. Existing dirty work was preserved. Changes remain uncommitted. Review claim released.