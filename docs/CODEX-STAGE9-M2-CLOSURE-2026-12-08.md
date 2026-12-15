# Region Lab Stage 9 M2 closure - Codex review, 2026-12-08

Verdict: ACCEPTED_M2_EDITOR_FOUNDATION. S9-M2 COMPLETE. The residual B1 finding is closed; B2 and prior contract/F1-F4 acceptances remain intact. No new P1/P2 finding in this narrow final review. Stage 9 remains INCOMPLETE; M3a-M3e and M4-M7 are not certified by this closure.

## Final B1 acceptance

Replayed the exact original m2-b1-b2-rereview.cjs using current actual source and wrote new review-owned evidence. Original Inspector move has no wrong-membership nodes. Both older-save initial loading and Advanced JSON Apply now have zero wrong-membership nodes, remain valid, preserve original numerical region assignment, and remain Save-eligible. The original backend adapter still accepts the older V1 snapshot. Focus remains centered near (450.2,249.6) in 900x500, with unchanged document/history/fingerprint.

Source inspection confirms normalizeRegionalLayout is used on initialization/LOAD, JSON Apply, document commits and Undo/Redo, with coordinate-command clamping/cascading. Already-coherent saves are unchanged. UI dirty comparison normalizes the saved baseline too, so a visual-only repair of an older snapshot does not spuriously require saving before Run. Apply JSON reports layout rebasing explicitly. Numerical execution remains server-authoritative and never runs merely to position a component.

Independent bounded normalization matrix: 98/98 cases pass across two and three regions, negative/positive/extreme +/-100000 coordinates. Checks cover node-center region coherence, disjoint boxes, idempotence, unchanged numerical fingerprint, unmodified original input and client contract validity. Clean starter remains byte-equivalent. Deliberately bypassing normalization reproduces the old wrong-region result and is detected by the same coherence check. This is an independent pure-helper fault probe, not a claim to have rerun all 14 engineering mutations.

Independent full web unit suite: 628/628 PASS, zero fail/cancel/skip, reported 51.608 s. Nine live source/test hashes match the final saved browser audit before and after review. Reported engineering TypeScript/lint and 14/14 mutations are supporting handoff evidence; they were not freshly rerun in this narrow final review.

## Saved browser evidence accepted within editor scope

Read the final spec, raw Playwright pass and teardown output; visually inspected all three screenshots. Saved run: exitCode 0, one test passed in 24.7 s, zero recorded page/console errors. It uses an isolated Next development server, disposable PG17 and Region Lab API/worker, with controlled auth. It proves the editor workflow; it does not prove production builds, real OAuth/session/CORS/security or OS containment acceptance.

The extended scenario explicitly verifies overlapping Advanced JSON -> correct DOM node/frame membership -> small drag preserving region -> Undo/Redo -> save revision 3 and hard reload. A second test path persists a true older overlapping V1 scenario via API (POST 201), opens revision 1 saved with Run enabled, checks node/frame membership, drags without accidental region change, and saves/reopens revision 2. Previously accepted workflows remain in the same spec: add/connect/move, profile forks, malformed/pending JSON, Undo/Redo, duplicate/delete/repair, edge selection/edit/disconnect, pan/zoom/Fit/Focus, precise persisted coordinates/properties/profile versions, themes and a valid saved worker run.

Teardown record reports web stopped, graceful API exit 0, graceful PG stop, absent temp PostgreSQL directory and absent stop file. This is inspection of Antigravity's saved run/cleanup evidence; Codex did not execute another live browser stack or independently query those services in this review.

## Fixed M2 exit checklist reconciliation

| Existing M2 requirement | Accepted evidence |
| --- | --- |
| Twelve V1 types and clearly unavailable M3 controls | Canvas source, unit checks, saved browser five disabled-extension check. Singleton client/DB rules remain explicit. |
| Versioned numerical-extension contracts before implementation | Accepted V2 contract plus reviewed R4 V3 addendum; no M3 numerical activation. |
| Add/select/move/duplicate/delete, labels/region and synchronized inspector | Actual reducer checks, extended browser interactions, B1 complete document-path normalization. |
| Pan/zoom/Fit/Focus, persisted positions, visual numerical-identity separation | B2 review, exact reload assertions, independent fingerprint and normalization checks. |
| Typed request edges with invalid graph rejection | Existing reducer regressions/fault evidence and browser select/edit/disconnect/undo checks. |
| Distinct routing arrows and replica associations | Source contract/renderer review and negative client-edge browser checks; no legacy request-edge substitution. |
| Atomic repairs for deletion/movement dependencies | Prior source/reducer acceptance, delete impact preview/undo and complete B1 history boundary. |
| Undo/redo for edits and drags; editable-safe shortcuts | Prior F4/B2 review, 14 M2 unit tests and extended browser history checks. |
| Pure geometry reuse with independent Region Lab schema | Regional adapter source, unchanged backend and passing ordinary web regression suite. |
| Positive persisted round-trip and negative graphs without placing-triggered simulation | Exact saved fields/reload checks, input/reducer failures and explicit Run-only browser flow. |

The historical frozen scope/planning documents are preserved, not rewritten to manufacture acceptance. This report and newest shared status entry record completion of their M2 requirements. M3 numerical extensions, M4 telemetry/combined qualification, M5 performance/accessibility, M6 security/reliability/OS resource enforcement, and M7 production/operations/rehearsal remain mandatory later work.

## Frozen review evidence

Audit: docs/audit/region-lab-stage9-m2-closure-20261208/. Copied the exact final browser summary, raw reporter/teardown, runner and screenshots into this closure audit so later browser work does not replace the accepted record. Added independent original-case replay, 628-test log and normalization script/results. Original historical Codex reports/reproducers remain untouched.

Final browser summary SHA256 67c74c345bcdbd9fc511b7b272926a07d673354186182928d5b1697c8690b4c9; raw Playwright output 3cb805fb8cd19db2fdab7a0c666a932feb55720c77c6524954b5fa859072d399; teardown 48765ce8211b509c1359f088e2e44dc8aefedc07669ee0b5843a40943a04bac3. Full nine source/test pins are in the copied browser summary. Closure inventory records saved evidence hashes.

No application/existing-test edits, live browser/services/SQL/real Worker/numerical simulation/native/physical execution, commit or push occurred in this final review. Reviewer tests invoke pure source/input adapters only. New closure artifacts/report and shared status updates remain uncommitted; existing dirty work preserved. Review claim released.

Stage 8 COMPLETE for frozen controlled scope (productionCalibrated false). Stage 9 INCOMPLETE; S9-M1 COMPLETE; S9-M2 COMPLETE. Next milestone is S9-M3a connection pools, sequentially followed by M3b-M3e. M3 has NOT started and requires the owner's direction under AGENTS.md; this review authorizes no new physical measurements, build/receipt activation, live AI/provider work, deployment or push.