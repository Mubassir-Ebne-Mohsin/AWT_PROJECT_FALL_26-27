# Codex S9-M2 V2 narrow re-review - 2026-12-07

Verdict: CHANGES_REQUIRED. R1, R2, R3 and R5 corrections pass this source-only review. R4 remains open for one P2 correction.

Exact reviewed V2 contract: 01863bd82a5d0d0e670b1d8343abbda896f1e2c08b03ca5a28936f9f5324eee9. Original full checker replay passed 16 structural checks, 8 valid and 22 invalid fixtures; its evidence write was intercepted in memory. Independent checks confirm canonical pool acceptance, V1 rejection, setup expiry, zero-queue rejection, fail-closed result budget and retry precedence independent of input order. No implementation or original artifacts were edited.

## R4-P2: Queue redelivery multiplicity uses the wrong normalized node shape

In docs/audit/region-lab-stage9-m2-contracts-v2-20261207/verify-m2-contracts-v2.mjs, computeMaxPoolVisits reads n.maxDeliveryAttempts. Actual normalized component nodes and region-policy.ts:161 use n.properties.maxDeliveryAttempts. The regression puts the multiplier at the helper-only top level and misses this integration mismatch.

Reproduction: app has a direct path through pool p1 and another path through queue q -> worker w -> pool p2. With q.properties.maxDeliveryAttempts = 3, the helper returns 2 pool visits instead of the required 1 + 3 = 4. The contract at line 469 explicitly claims to mirror the actual V1 visits calculation. A projection could be valid, but no canonical-to-helper projection/parity test is supplied.

Correction: resolve queue profiles/properties through an explicit adapter, or consume actual normalized nodes; add a regression using that actual shape. Do not change the frozen V1 engine or increase limits. Return for narrow re-review of R4 only before accepting the implementation baseline.

Evidence: docs/audit/region-lab-stage9-m2-v2-codex-review-20261207/evidence.json and review-v2.mjs. Six independent checks pass; normalized_queue_delivery_multiplier fails. Prior pins and all four V2 inputs remained unchanged. This is an isolated admission-helper defect, not a production exploit or a physical test result. Additional idle-timer counting example in evidence is explanatory only and is not a separate blocker.

Stage 8 remains COMPLETE for its controlled frozen scope. Stage 9 INCOMPLETE; M2 PARTIAL. No runtime, browser, SQL/native, service, physical measurement, commit or push occurred. Review claim released; the owner has now requested a separate project-proposal document task.
