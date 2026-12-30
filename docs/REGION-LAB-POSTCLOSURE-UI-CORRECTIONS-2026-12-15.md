# Post-closure R1/R2 corrections and updated UI verification — 2026-12-15

Outcome: both identified engineering gaps are corrected. The current editor/dashboard UI is functionally verified in a real Chrome browser against isolated API fixtures. Git inclusion and future candidate-source registration/snapshot/verification now cover the missing deployment test and exclude generated inputs. This is a new, uncommitted candidate, not a rebuilt production image or a replacement for the historical Stage 9 acceptance records.

## R1: updated UI and browser coverage

Updated the existing workflow browser suite to open Policies (V2) before upgrading/configuring DNS, reopen it after reload, open Workload & Outage for naming/conflict recovery, and return to Edit for canvas controls. All original assertions were preserved. The reusable real-backend rehearsal browser adapter also opens Policies before upgrading, for the next candidate; it was not run against real services here.

Added browser regressions for five accessible tabs, arrow-key focus/selection, one exposed tab panel, persistent unsaved title and pending policy edits across tab switches, save/run blocking, dashboard topology accessibility/search/sort, and responsive page bounds. Existing save/reopen, revision conflict, late reload, navigation guard, panel controls, coalesced drag/undo, mobile and touch checks remain.

Verification exposed and corrected two actual UI defects:

1. A diagnostic render counter differed between server markup and the first Strict Mode client render. It now uses stable hydration markup and updates the diagnostic attribute after commit, without adding application state updates or changing simulation behavior. Browser checks explicitly reject hydration errors.
2. Successful save/reload/validation messages were stored in error state, producing a red FAILED banner even when saving succeeded. Informational notices now have separate status state; genuine request/query failures retain error handling. The browser asserts successful saves have a status notice and no failure banner.

Seven Chrome journeys PASS: desktop workflow; mobile light; tablet dark; panel/drag controls; touch controls; keyboard tabs/draft preservation; dashboard topology/filtering. Screenshot spot-checks confirmed the desktop studio, mobile saved notice and dashboard layout. There is no historical screenshot baseline comparison claim.

Two intentional defects were applied only to the temporary source copy: route successful-save information back into error state, and disable keyboard tab activation. Both corresponding browser tests failed as required, and the temporary copy was restored byte-for-byte. Workspace source was not mutated by the fault exercise. Healthy baseline: browser-run3.log, 7/7 PASS. Fault evidence: browser-deliberate-faults.log and browser-fault-check.json, 2/2 detected.

## R2: Git inclusion and reproducible candidate source

Added the narrow !environment.test.cjs exception to deploy/.gitignore, and included the deployment test in the root release CI job. Only deploy/.gitignore and deploy/environment.test.cjs were staged. They are now present in Git's index, ready for the next selective commit; no commit or push was performed. Other user changes and proposal files remain untouched.

Added CANDIDATE_SOURCE_V2 for future registrations: it excludes web/next-env.d.ts and web/test-results* generated artifacts, while preserving intended tests and production source. New packet preparation, source checking, build initialization/snapshotting and image-source verification dispatch on the explicit policy. Frozen packets lacking that field continue to use the original source policy; unknown policies are rejected. The original source-manifest.cjs and historical packet bytes were not rewritten.

New unit checks cover Windows/POSIX paths, generated clutter, real source drift, refusal to overwrite a snapshot, unknown policy rejection, and the actual build-init path using an injected consumed registration without Docker or active receipts.

Final candidate: 1,147 source pins; 88 generated paths excluded; 560 frontend source hashes matched the temporary frontend actually tested. Source SHA-256: d5132c562081472a86a07daa1c25c3d77549cc68b9d60b4921d857ecf89c4b21. See candidate-source-manifest-final.json. The earlier candidate-source-manifest.json is retained as an intermediate snapshot before policy-integration corrections; use the final file.

## Verification and operational limits

- Web typecheck PASS with a 1,024 MiB tool heap. The first 512 MiB tool-heap attempt exhausted V8 heap; its log is preserved. No application/container/campaign limit was changed.
- 662/662 existing web unit tests PASS, run serially.
- 112/112 deployment/release/candidate offline tests PASS.
- 53/53 route registrations have page files.
- 7/7 functional browser journeys PASS; two injected browser defects detected. Existing nine adapter and six readiness source-fault checks also passed.
- 1,220 unaffected prior source pins match the accepted INV-05 inventory; the registered HOST policy is identical. Backend engines and numerical thresholds were not modified.
- The task frontend ran on isolated port 3029 from a credential-free temporary source copy, using mocked API/auth responses. No real owner account or database was used. The server and its child tree were stopped, port 3029 verified free, dependency junction removed without following it, and the checked temporary copy removed. User services and dependencies were left intact.

The updated source has NOT been built into new production images, exercised in a new real-backend HTTPS rehearsal or manually retested with Narrator/NVDA. The historical acceptance remains attached to its original source/image identities; do not transfer its zero-drift assertion to this candidate. This functional UI verification does not claim fresh calibrated frame-time acceptance or full WCAG conformance. No consumed receipt was rerun and no new physical campaign was activated.

## Handoff

R1/R2 engineering corrections: complete for the declared functional/browser and source-reproducibility scope. Historical Stage 8/9 acceptance retained; productionCalibrated:false. Candidate remains uncommitted. Before promoting it, selectively commit/reconcile intended files, build the changed release images through a separately reviewed plan, and perform the affected real-backend/browser/manual accessibility release checks. A layout change alone does not require reopening numerical calibration.

Changed by this task: deploy/.gitignore and intended test inclusion; root CI; candidate-manifest helper/tests; registry/build/verification/contracts policy dispatch; real-backend browser upgrade navigation; tab-aware workflow tests and isolated Playwright configuration; the small notice/hydration corrections in region-lab.tsx; new audit/report and shared status docs. The larger pre-existing Antigravity studio/dashboard/canvas/CSS work was preserved.

Initial aborted browser run and intermediate logs remain. A missing tab step was corrected before the passing runs; a later snapshot-dispatch edit anchor mismatch was caught in inspection and corrected with an actual build-init regression. No prior assertion, historical failure, evidence file or safety rule was removed to pass a test.

Audit directory: docs/audit/s9-postclosure-ui-corrections-20261215/. Key records: summary.json, tested-web-manifest.json, candidate-source-manifest-final.json, browser-run3.log, browser-fault-check.json, web-typecheck-1024.log, web-tests.log, routes.log, release-tests-complete.log and ui-cleanup.json. Review/implementation claim released.
