# Region Lab sober palette — 2026-12-16

Status: implemented and visually verified; uncommitted. UI-only change, not a new production release or numerical acceptance.

## Reference and visual direction

Owner screenshots sampled via System.Drawing at 4px intervals. Main values: #191919 (main), #1F1F1F (panel), #303030 (raised), #EFEFEF (text), #D97757 (small accent). These are screenshot observations, not official Claude tokens. The light theme uses complementary warm paper surfaces. Scope: Region Lab public introduction, dashboard/topology previews, editor, properties/policies, results and navigation; other StressForge screens retain their theme.

Replaced teal/cobalt/neon accents and full-colour verdict panels with a scoped token palette and muted semantic states. Removed glass, background glow, decorative gradients, hover lifts, shimmer/reveal and moving flow arrows. Grid and connection line styles remain; flow toggle controls static labels/paths and its tooltip now says so. Pan/zoom, drag, selection, keyboard and simulation controls remain functional. SVGs use theme tokens rather than hardcoded yellow/blue/white values.

## Verification

- Seven unchanged mocked-API Chrome workflow journeys PASS; four added presentation checks PASS (11 total).
- Desktop 1440x1000 and mobile390x844 dark/light screenshots; tablet/touch and keyboard checks in existing suite PASS.
- Completed pass/fail/inconclusive, queued/failed/cancelled, stale/missing-data, loading, empty, HTTP500 and403 states exercised with synthetic API data.
- 48 existing Region Lab offline tests across nine files PASS; Next type generation and isolated frontend TypeScript check PASS.
- 18 token contrast pairs PASS: selected text pairs >=4.5; checked control/edge/focus pairs >=3. These checks are not a full accessibility certification.
- Two deliberate injected visual faults detected (teal main background, navbar animation); removed and healthy state restored.
- Canvas/preview byte invariants verify that only allowed colour strings and one tooltip changed; no graph or model behavior changes. Five Stage9 closure artifact hashes unchanged.
- Design evidence checker PASS. Temporary frontend on3031 stopped; isolated source copy and dependency junction removed. Owner3000/5001, databases and services untouched.

## Initial failures retained

Pillow was unavailable; screenshot sampling used installed System.Drawing, without installing dependencies. The temporary dependency junction was outside Turbopack's root; initial build/browser failures were retained, and only the task frontend switched to Webpack. A new visual test initially checked programmatic focus after mouse use, which does not establish keyboard focus-visible; corrected the new audit to use ArrowRight. Existing tests unchanged. A new audit fixture's Node.remove typing error was corrected to parentNode.removeChild; initial typecheck output retained. Final checks pass; no production source workaround for tooling failures.

## Limits and handoff

Mocked-API presentation verification is not new backend/security/numerical acceptance. Historical Stage8/Stage9 results remain as recorded. This newer source candidate is not the previously accepted image: rebuild and review affected hosted/browser/manual checks before deployment. No engine/API/contracts/tests changed, no paid service, physical experiment, receipt, commit or push. Realism upgrade remains on hold; deployment is not performed in this task.

Evidence: docs/audit/region-lab-sober-theme-20261216/. Main source: web/src/styles/region-lab.css plus regional-canvas.tsx and region-topology-preview.tsx. Unrelated proposal and planning files preserved.

## Follow-up: functional flow restored before publication

The owner reported that the blanket motion suppression also stopped functional flow arrows. The final source restores moving dashed flow paths while keeping navigation/decorative motion static; drag pause and reduced-motion suppression are preserved. Actual SSR canvas + Chrome CSS verification passed and reproduced the earlier defect. See docs/audit/region-lab-flow-restoration-20261216/. The earlier all-descendant-motion-off checks are historical, superseded for functional flow only. Final publication source identities are in docs/audit/ui-publication-20261217/source-manifest.json.
