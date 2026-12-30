# Codex M2 browser evidence and closure review - 2026-12-08

Verdict: CHANGES_REQUIRED_FOR_M2_CLOSURE. The saved evidence supports the tested isolated editor workflow. It does not establish all mandatory M2 exits; two bounded corrections remain below. This review does not restart or revoke completed Stage 8 or the accepted F1-F4 correction review.

## Evidence inspected and limits

Read the complete Playwright spec, browser-verification.json and newest handoff; visually inspected all three saved screenshots. Current hashes of the spec, summary and four updated source/test files match the full handoff hashes (six pins recorded in audit JSON). Screenshots show saved revision 2, the reopened light layout and completed run with p95 103.14 ms, 0% errors, 2,000/2,000 and cache diagnostics. These are model outputs, not measured infrastructure accuracy.

The supplied Playwright spec asserts create/add/connect/drag/region/property/JSON/history/save/reopen/reload/run behavior. The exact successful run is reported as one test in 11.2 s; this reviewer did not rerun that live stack. The saved audit directory contains a boolean summary and three screenshots, not the raw Playwright reporter, source/build manifest, orchestrator or cleanup transcript. Accept those as saved workflow evidence; do not describe this review as a fresh independently executed browser or teardown pass. Keep the reported sandbox/build failures and fixes in history. The accepted browser run used Next development mode, not a production build.

Authentication was controlled: sf_session was inserted and auth refresh/me routed to __stage7/session; Region Lab calls were forwarded and Origin was rewritten. This is appropriate for the isolated editor workflow but is not full production-auth/CORS/security acceptance. Such checks remain later M6/M7 work.

## B1 P2 - Overlapping region boxes select the wrong numerical region

Source: web/src/components/region-lab/regional-canvas.tsx:65-154, 337-352, 422-457; editor-model.ts MOVE_NODE_REGION; fixed scope docs/REGION-LAB-STAGE9-SCOPE.md:33,37.

The handoff labels this M5 visual polish, but findRegionAtPoint uses the same overlapping boxes to determine region membership for palette drops and cross-region node dragging. It returns the first containing lane. Inspector movement changes node.region while retaining its old coordinates, and computeRegionLanes expands the new region around those coordinates without preventing overlap.

Independent reproduction uses the actual functions extracted/transpiled in memory, with no file changes: start from the real starter, add a cache at (500,24) in us-east, connect us_app to it, then MOVE_NODE_REGION to eu-west without coordinates (the Inspector path). The draft remains valid and Save-enabled. Cache center is (592,56). US lane spans y=-44..104; EU spans y=-20..292, both covering that center. findRegionAtPoint returns us-east even though the component belongs to eu-west. A small reposition/drop in the apparent EU area can consequently issue MOVE_NODE_REGION back to us-east. This affects numerical geography and makes the grouped areas ambiguous, so it is an M2 blocker, not merely styling.

Correction: keep disjoint stable region frames and rebase/clamp placement atomically when a region changes, or implement an equivalent unambiguous coordinate/frame mapping with one shared hit-test authority. Region membership, visible frame and drop hit-testing must agree after Inspector moves, cross-region drags, undo/redo and reopen. Preserve one-step undo and numerical hash invariants for layout-only edits. Add unit/fault and live browser checks demonstrating a small subsequent drag and palette drop retain the intended region.

## B2 P2 - Mandatory focus-selected navigation is missing

Fixed scope docs/REGION-LAB-STAGE9-SCOPE.md:34 explicitly requires pan, zoom, fit-to-view and focus selected component. Canvas currently exposes zoom/reset/Fit (whole graph), but no selected-component focus action or equivalent navigation command. Changing selection in the Inspector only dispatches SET_SELECTION and does not move the viewport. Thus an offscreen selected node cannot be brought into view through the required control.

Correction: provide a named keyboard-accessible Focus selected action or equivalent selection-navigation behavior that brings the selected component into view without changing document coordinates/region or history/numerical identity. Test at minimum an offscreen node, empty selection and viewport bounds; include a browser assertion. This implements an existing mandatory M2 item, not a new milestone or scope expansion.

## Browser coverage to finish with those corrections

Extend the next isolated verification to assert persisted node x/y, replicas, exact profile ID/version and changed profile values after hard reload. Current reload checks assert revision, quota, label, region, p95 and Run readiness but not those specific stored values. Also exercise remaining mandatory graph controls: duplicate/delete with repair and undo, edge select/update/disconnect, basic pan/zoom/Fit/Focus and cross-region dragging (current region change uses Inspector only). Keep the successful existing assertions and dedicated data. Do not silently weaken tests to make layouts pass; owner approval is required where AGENTS.md applies to correcting an existing test.

Keep a reproducible runner/configuration, source hashes and raw pass/cleanup evidence with the next browser audit; avoid capturing session tokens or secrets. Full mobile/performance/accessibility, production build, real auth and release rehearsals remain their declared later gates.

## Independent offline checks in this review

- Full web unit suite: 625/625 PASS, zero failed/cancelled/skipped, 30.907 s reported duration.
- Actual reducer: rejected client CONNECT_EDGE clears connectFromNodeId.
- Actual canonicalJsonStringify: reordered JSON object keys compare equal.
- Actual geometry/model counterexample above reproduced wrong region selection; no fresh live browser was launched.
- Six handoff pins match; saved JSON/script and unit log under docs/audit/region-lab-stage9-m2-browser-codex-review-20261208/. Run m2-browser-evidence-review.cjs from repository root with SF_M2_BROWSER_REVIEW_OUTPUT pointing to a new review-owned JSON output.

No implementation/existing-test edits, application server start/stop, browser/Playwright execution, SQL/PG/worker/native/physical experiment, commit or push occurred in this review. Only new review artifacts/report and three shared status docs are uncommitted. Existing dirty work preserved; review claim released.

Stage 8 COMPLETE for its frozen controlled scope (productionCalibrated false). Stage 9 INCOMPLETE; S9-M1 COMPLETE; S9-M2 PARTIAL: tested browser workflow passed, but B1/B2 and remaining mandatory interaction/round-trip coverage must be resolved before closure. Next Antigravity bounded B1/B2 corrections, regressions and expanded isolated browser evidence, then narrow closure review. Do not start M3 yet.