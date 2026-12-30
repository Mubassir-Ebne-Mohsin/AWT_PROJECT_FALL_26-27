# Codex M2 B1/B2 narrow closure re-review - 2026-12-08

Verdict: CHANGES_REQUIRED for one residual B1 P2 case. B2 is ACCEPTED_SOURCE_AND_SAVED_BROWSER_EVIDENCE. The original Inspector move regression is fixed, and the expanded browser evidence substantially addresses the requested workflow coverage. Do not restart the accepted contract/F1-F4 reviews. M2 remains PARTIAL solely pending the residual geometry correction and its focused acceptance.

## Evidence independently checked

All nine current source/test pins match browser-verification.json, including layout eece4fa2..., model 51fc14ff..., canvas d8aa4d5e..., unit test c614f183... and spec 327f4599.... Read the extended spec, reproducible orchestrator, raw Playwright output, teardown record and exact persisted-value summary; visually inspected all three refreshed screenshots. Saved Playwright output reports exitCode 0 and one test passed in 13.8 s. Teardown records web stopped, graceful API exit 0, graceful PostgreSQL shutdown and absent temporary PostgreSQL directory. These are saved-run records, not fresh live execution or cleanup verification by Codex.

The extended spec now includes disjoint lane rectangles, Inspector move and subsequent drag, direct cross-region dragging, duplicate/delete/impact/undo, edge editing/disconnect/undo, pan/zoom/reset/Fit/Focus, and exact coordinates/profile/replica/property reload checks. Screenshots show clear lane separation and Focus selected. The narrow source/offline checks confirm the original (500,24) Inspector move has no wrong-membership nodes.

Independent full web suite: 627/627 PASS, zero failed/cancelled/skipped, 33.354 s reported duration. Original source/test files were not edited. The reported 13-mutation runner and fresh TypeScript/lint were not independently rerun in this narrow review; their engineering results remain reported evidence rather than new Codex executions. The actual independent residual counterexample below fails despite the green suite.

## B2 closed

computeFocusViewport centers the selected cache near (450.2,249.6) in a 900x500 stage with finite bounded k=0.85. Applying its viewport leaves document, undo depth and numerical fingerprint unchanged. The toolbar and editable-safe F shortcut are wired. The pan-selection fix suppresses post-pan clicks while retaining plain-click deselection. Saved extended browser assertions exercise offscreen pan and focus with unchanged Undo count. No new B2 P1/P2 finding in scope.

## Residual B1 P2: loading/applying an existing valid layout does not rebase nodes

Source: web/src/lib/region-lab/layout.ts computeRegionLanes (naturalTop/y/bottom calculation), editor-model.ts createInitialEditorState / LOAD_SCENARIO / APPLY_JSON_BUFFER / MOVE_NODE_POSITION. The placement repair is applied to ADD_NODE, MOVE_NODE_REGION and DUPLICATE_NODE, but not across all document entry paths.

Reproduction using the actual starter, client validator, reducer, layout functions and backend input adapter:

1. Clone the starter; set only eu_clients.y and eu_app.y to 0. This is a legal V1 visual layout. Both client validation and the actual backend input adapter accept it. No numerical field is changed.
2. Pass it to createInitialEditorState (the initial/load path), or enter it in Advanced JSON and APPLY_JSON_BUFFER. Both paths retain those coordinates and are save-enabled.
3. computeRegionLanes makes boxes disjoint by pushing the EU frame to y=136..284, while its EU nodes still render at y=0. US frame spans y=-44..104.
4. Both EU node centers hit-test as us-east, despite node.region being eu-west. Thus saved/imported layouts can still display nodes in the wrong region frame and a subsequent drag/drop can select the wrong numerical region.

Exact case, lane bounds, wrong-membership rows and source pins are in m2-b1-b2-rereview.json. Server acceptance is explicitly recorded true; this is not an invalid input that could simply be discarded. The existing B2 test also uses MOVE_NODE_POSITION with large Y values without checking the other nodes remain in their own frames.

Correction: enforce one coherent node/frame mapping for every admitted editor document, including older saved snapshots, LOAD_SCENARIO, APPLY_JSON_BUFFER, history restoration and direct coordinate commands. Use a deterministic visual projection or complete layout rebasing/repair with correct persistence/dirty/history semantics. Preserve older V1 save compatibility and numerical region assignments; do not reject otherwise valid old snapshots or silently change their numerical inputs. Disjoint boxes alone are insufficient: every rendered node must belong to the frame and hit-test region matching node.region. Shared geometry must cover rendering, hit-testing, placement, Fit and Focus.

Add regressions for overlapping legal coordinates on initial load, LOAD_SCENARIO, Apply JSON and Undo/Redo (two and three regions), plus coordinate edits that would shift a preceding frame over another region. Verify numeric fingerprints unchanged for layout repair and no accidental region reassignment after a small drag. Include one targeted browser save/reopen/import case before the final narrow B1 review. Keep the accepted B2 and existing browser assertions intact; add new tests rather than weakening them.

## Reproduction and boundaries

Audit: docs/audit/region-lab-stage9-m2-b1-b2-rereview-20261208/. Run m2-b1-b2-rereview.cjs from repository root with SF_M2_B1_B2_OUTPUT pointing to a new review-owned JSON. It uses actual pure source/input adapters, not a numerical simulation. Nine source pins are recorded; 627-test log preserved.

No application/existing-test edits, live browser/SQL/PG/real Worker/numerical simulation/native/preflight/services/physical execution, commit or push occurred. Only new review artifacts/report and three shared status docs are uncommitted; existing dirty work preserved. Review claim released.

Stage 8 COMPLETE for frozen controlled scope (productionCalibrated false). Stage 9 INCOMPLETE; M1 COMPLETE; M2 PARTIAL. B2 closed; original B1 move case closed, residual B1 load/JSON mapping remains. Next Antigravity correct this single remaining B1 boundary, add focused regression/browser evidence, return for narrow B1 acceptance before M2 closure or M3. No new milestone or extension scope is introduced by this review.