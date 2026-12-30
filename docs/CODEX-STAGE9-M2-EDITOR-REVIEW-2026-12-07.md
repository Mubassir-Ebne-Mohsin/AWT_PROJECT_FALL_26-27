# Codex Stage 9 M2 editor Part 2 independent review - 2026-12-07

Verdict: CHANGES_REQUIRED (one P1 and three P2 findings). This reviews the submitted seven-file implementation, not the already accepted V2/V3 contract baseline. S9-M2 remains PARTIAL.

## F1 P1 - A completed save silently discards edits made during the request

Source: web/src/components/region-lab/region-lab.tsx:284-294, 327-347, 635-660.

Canvas and inspector edits remain enabled during PATCH. persist captures the submitted draft, then puts the response in the experiment cache. The revision-load effect unconditionally dispatches LOAD_SCENARIO and resets the history/name/description when that response has a new revision, even when the user has edited the local draft since submission.

Reproduced using the actual exported RegionLab wrapper/workspace mounted in JSDOM, controlled API/query/auth boundaries and a fake canvas exposing the real reducer dispatch. Save label 'Edit before saving'; while the PATCH promise is pending change it to 'Later edit made while saving'; fulfill revision 2 with the submitted snapshot. The visible authoritative draft reverts to 'Edit before saving': laterEditLost true. No network or live service was used. This is a concrete loss of newer local work, not merely a stale status label.

Correction: bind save completion to the submitted editor generation and owner/experiment identity; update the saved baseline/revision without replacing a newer local draft/history. Alternatively explicitly lock every editing path throughout the request. Add delayed-save tests covering document, JSON, title/description edits and account/experiment transitions. Preserve current user-session isolation behavior.

## F2 P2 - Client readiness validation does not mirror the server contract

Source: web/src/lib/region-lab/contract.ts:198, 357-365, 415-653; editor-model.ts:UPDATE_PROFILE_PROPERTIES; server engine/regional-scenario.ts:178-217 and component-input.ts:57-65.

Profile properties use an unrestricted record and never receive the server's component-specific schema/semantic checks. Applying empty app properties returns FORKED_PROFILE, no diagnostics, canSaveOrRun true; the real server input adapter rejects UNSUPPORTED_CAPABILITY. A replica created with the provided default properties is also locally valid and save-enabled even after connecting it to a valid read path, but the real adapter rejects its profile: the defaults supply readServiceTime/writeServiceTime instead of the replica serviceTime shape. In addition, adding a disconnected component is locally save-enabled while the server rejects it as unreachable; incomplete region-operation routing also passes locally but is rejected by the adapter.

Reproductions invoke only actual input adapters/reducers; no simulation runs. The unmodified starter passes both client and server, establishing a working baseline.

Correction: implement client parity for all declared V1 typed properties and graph/regional semantics, including unused profiles, reachability, worker/queue constraints and routing completeness/uniqueness; correct the replica defaults and inspector field bounds. Incomplete intermediate drafts may remain editable, but must carry actionable diagnostics and block Save/Run. Add parity tests against canonical accepted/rejected server inputs, including the connected-replica case and invalid property edits. Keep backend validation authoritative and unchanged unless separately justified.

## F3 P2 - Inspector resolves profiles by ID but ignores the selected version

Source: web/src/components/region-lab/properties-panel.tsx:62-72, 167-190; regional-canvas.tsx:211-215 also keys display profiles only by ID.

Both client and server accept two versions of the same profile ID. With app_reference@1 serviceTime 10 ms and app_reference@2 serviceTime 99 ms, and us_app bound to version 2, an actual server render of RegionPropertiesPanel shows the version 1 value (10), not 99. The inspector takes the first matching ID, while the reducer applies UPDATE_PROFILE_PROPERTIES to the node's real ID/version. Applying the displayed fields can therefore overwrite version 2 using version 1's values. Sharing disclosure also includes nodes bound to other versions.

Correction: use the full (profileId, profileVersion) key for inspector lookup, sharing groups, derived draft keys and canvas provenance lookup. Test multiple versions in reversed array orders and verify that applying an edit changes only the intended version/sharing group.

## F4 P2 - Undo/Redo silently discard unapplied Advanced JSON and remove its gate

Source: web/src/lib/region-lab/editor-model.ts:1027-1088.

Reproduction: commit a node label edit; enter valid but unapplied Advanced JSON changing p95 target to 123; invoke toolbar UNDO. The JSON text is replaced, dirty becomes false, and canSaveOrRun becomes true. The user never applied or explicitly discarded that buffer. Both history branches overwrite the entire jsonBuffer. This violates the accepted A03 boundary requiring unapplied JSON to be applied or discarded before Save/Run.

Correction: preserve dirty/invalid buffers across document history commands, or explicitly block/confirm history navigation while an unapplied buffer exists. Add tests for valid dirty JSON, malformed JSON, failed Apply, Undo and Redo, with continued Save/Run gating until an explicit resolution.

## Checks and evidence

- Full current web unit suite: 621/621 PASS, zero failed/cancelled/skipped (33.989 s reported duration).
- Focused submitted editor tests: 7/7 PASS.
- Independent TypeScript: pnpm exec tsc --noEmit --incremental false, exit 0.
- Independent ESLint: five M2 TS/TSX files with --max-warnings 0, exit 0.
- Seven submitted source/test SHA-256 hashes match the handoff and are recorded in m2-editor-evidence.json.
- Independent reducer/server-adapter and inspector-render counterexamples: m2-editor-review.cjs, m2-editor-evidence.json, m2-inspector-render.html.
- Delayed-save reproduction: m2-save-race-review.cjs and m2-save-race-evidence.json.
- The reported 5/5 implementation mutations were not independently replayed in this review; green existing tests do not close the reproduced failures.

Run scripts from the repository root. For m2-editor-review.cjs set SF_M2_REVIEW_OUTPUT and SF_M2_REVIEW_HTML to new review-owned output paths. For m2-save-race-review.cjs set SF_M2_RACE_OUTPUT. Both use installed workspace dependencies without installation. Initial review tooling errors were corrected locally: the first claim lookup used web/docs rather than root/docs and wrote nothing; the first delayed-save fixture attempted an unexported workspace component, then used the actual exported RegionLab wrapper. Final evidence above is from successful corrected reviewer fixtures; no implementation was changed to produce it.

No native compilation/execution, numerical simulation, real Workers, PostgreSQL/SQL, browser/Playwright session, services, preflight, receipt, measurements, commit or push occurred. Imported backend code was used only for pure input validation. Existing tests and application sources were not edited. Review scripts/artifacts/report and three shared status documents only are uncommitted; existing dirty work was preserved.

## Next step and status

Antigravity remains implementation owner. Correct F1-F4 with focused regressions and deliberate fault checks, preserve historical review evidence, provide exact updated source hashes, and return for narrow re-review. Live browser/interaction and persisted save/reopen verification remain pending after correction; do not start M3 or mark M2 complete.

Stage 8 COMPLETE for its frozen controlled scope (productionCalibrated false). Stage 9 INCOMPLETE; M1 COMPLETE; M2 PARTIAL. The prior accepted contract baseline remains accepted source-only. Review claim released.