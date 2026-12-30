# Codex M2 editor F1-F4 narrow re-review - 2026-12-08

Verdict: ACCEPTED_SOURCE_AND_OFFLINE_REVIEW. All four findings from CODEX-STAGE9-M2-EDITOR-REVIEW-2026-12-07.md are closed within the reviewed scope; no new P1/P2 findings identified in this narrow correction review. This is not browser, persisted end-to-end or milestone acceptance.

## Input integrity

All seven current source/test SHA-256 pins match Antigravity's handoff and remained exact after independent verification. Full hashes are in m2-rereview-20261208.json. The unchanged CSS remains 86d2b5cfb883d5d2620059bf2d4b7220c349cdb8e0980c6eadc1619507227b72. Reviewed changes are the five M2 TS/TSX sources and the task-owned new M2 test file; no tracked backend or pre-existing test modifications were present. Existing dirty work, historical review evidence and accepted V2/V3 contracts were preserved.

## Finding closure

F1 delayed save: the actual original workspace/JSDOM counterexample now preserves the newer label after the delayed response (laterEditLost false). Source binds completion to alive/owner/experiment state, updates saved revision baseline, and suppresses local reload on its own save response. The expanded focused regression also covers concurrent document/JSON/name edits, undo-history retention, switching experiments and owner changes. The keyed public RegionLab wrapper prevents replies from unmounted workspaces updating the active owner/experiment.

F2 validation: replayed original cases using actual client reducers/validator and backend input adapter only, without simulation. All ten palette cases now agree with server acceptance. Intermediate disconnected components remain editable but block Save/Run. A replica with corrected serviceTime defaults is accepted by both sides; a connected replica also passes. Empty app properties are refused at command boundary with UNSUPPORTED_CAPABILITY, leaving the valid original document intact (both validators still pass that unchanged document). Incomplete region-operation routing is rejected on both sides. Source inspection confirms strict per-component validation including unused profiles, replica defaults, positive processing demands, queue/worker and regional graph diagnostics. This verifies the corrected scope and examples; it does not assert exhaustive equivalence over every possible input or replace server validation/admission.

F3 versions: the original actual inspector server render for a node bound to profile version 2 now shows 99 ms, not version 1's 10 ms. Full ID/version keys are used in inspector lookup, sharing groups and canvas profile display lookup. Focused regression checks reversed array order and version-specific sharing.

F4 pending JSON: the original Undo counterexample now preserves dirty text, keeps dirty true and blocks Save/Run. Source uses hasPendingJsonBuffer in document commits and both history directions. Focused tests cover valid dirty JSON, malformed JSON and failed Apply across Undo/Redo until explicit resolution.

## Independently run verification

- Original two Codex reproducers replayed to new review-owned outputs; all F1-F4 counterexamples resolved. Historical artifacts untouched.
- Full web unit suite: 625/625 PASS, zero failures/cancelled/skipped (reported 24.962 s).
- Focused M2 baseline: 11/11 PASS.
- pnpm exec tsc --noEmit --incremental false: exit 0.
- ESLint on all five M2 TS/TSX files, --max-warnings 0: exit 0.
- Four independently authored, transient read-time faults: 4/4 detected with assertion failures and explicit mutation-applied markers. F1 removes delayed-save reload suppression; F2 bypasses typed property-schema parsing; F3 restores ID-only inspector profile lookup; F4 clears pending-buffer recognition. The unmodified focused baseline passes before these probes. No on-disk implementation or test bytes were changed by these faults.

Antigravity's reported 11-fault engineering runner was not located/replayed in this review; the independent four-fault results above are separately reproducible. An initial reviewer preload hit guard incorrectly ran in the Node test parent and yielded exit 97 despite child assertion failures. Preserved initial result, corrected only the review harness to require an explicit child mutation marker plus assertion failure, then obtained four proper exit-1 detections. Do not count the initial harness result as application failure or as successful fault detection.

## Evidence and reproduction

Audit: docs/audit/region-lab-stage9-m2-editor-rereview-20261208/. The original reproducers remain under the 20261207 editor review audit. Run them from repository root with SF_M2_REVIEW_OUTPUT / SF_M2_REVIEW_HTML / SF_M2_RACE_OUTPUT pointing to new review-owned paths. For the independent four faults run node docs/audit/region-lab-stage9-m2-editor-rereview-20261208/m2-rereview-fault-runner.cjs from repository root; its logs are written beside that review-owned runner. Source pins and resulting logs/JSON are saved in this audit.

No live browser/Playwright, PostgreSQL/SQL, real Workers, numerical simulation, native build/execution, preflight, receipt activation, physical measurement, application service start/stop, commit or push occurred. Review artifacts/report and three shared status docs only were written. All review changes are uncommitted and existing dirty work preserved. Claim released.

## Next bounded task

Live browser and persisted editor workflow verification: create/open an isolated labelled experiment, add/connect/move components, edit the correct versioned profile and region membership, use Undo/Redo and pending JSON, save/reopen and verify layout/properties persist, run only a valid saved revision, and exercise clear errors. Include basic pan/zoom/palette/inspector usability and ensure M3 controls remain disabled. Use dedicated fixtures/accounts; do not edit or delete owner experiments. Record actual browser/backend evidence before declaring M2 complete. M5 performance/accessibility and M3 numerical extension acceptance remain their later milestone work; do not infer them from this review.

Stage 8 COMPLETE for its frozen controlled fixtures (productionCalibrated false). Stage 9 INCOMPLETE; S9-M1 COMPLETE; S9-M2 PARTIAL pending live browser/workflow acceptance. Prior contract acceptance remains unchanged. Do not start M3 or mark Stage 9 complete from this source/offline result.