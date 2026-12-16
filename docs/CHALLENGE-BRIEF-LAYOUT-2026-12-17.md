# Challenge brief layout — 2026-12-17

Implemented, visually verified, uncommitted.

The challenge detail now uses a wider bounded workspace (max1440px), a title/action header, balanced mission/architecture top row, three-column desktop traffic facts, a dedicated rules panel, and compact resources/hints panels. At narrow widths content stacks with two-column traffic facts. All existing rules, target values, baseline caveats, learning links and hint reveal behavior remain available. The primary action appears before mission content rather than after the full brief. Graded attempt/submission logic and API handlers are unchanged.

Verification:14 mocked-API browser checks (10 existing +4 new); final affected layout checks repeated after alignment;25 existing offline tests; isolated frontend TypeScript and route type generation; heading h2 SSR check; two hidden-action fault detections; five historical Stage9 closure hashes unchanged. Dark/light screenshots at widths1920/1440/1024/390/320, no page overflow. Pending/legacy-empty/permission/attempt-error states tested. No manual screen-reader or production-image acceptance claimed.

An initial byte-invariant assertion exposed line-ending conversion; restored each file to its original LF/CRLF format, then the fetch/start and full Attempt component comparisons passed. Existing tests unchanged. Old Region Lab/dashboard work preserved.

Temporary3033 frontend and dependency junction/source copy cleaned. No local databases, owner3000/5001 services, grading data, paid resources, physical runs, receipts, commits or deployments changed. This is not new numerical calibration or hosted release acceptance.

Evidence:docs/audit/challenge-layout-20261217/. Changed source:challenge-brief.tsx, challenges.tsx, challenges.css.
