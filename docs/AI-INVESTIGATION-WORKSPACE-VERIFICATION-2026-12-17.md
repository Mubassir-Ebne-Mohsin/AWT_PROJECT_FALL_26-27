# Investigation complete-workspace integration verification

2026-12-17 — OFFLINE PASS; actual Next.js route/browser execution remains pending.

## Completed

Added web/tests/investigation-workspace.test.cjs without editing production source or existing tests. It mounts actual Workspace, QueryClient, DraftProvider, UiProvider, real Results/report UI and InvestigationReview. Auth/navigation/API boundaries are mocked and all unstubbed fetches fail before network activity. Existing AI task/readiness APIs are explicitly disabled in fixtures.

Nine integration checks pass: initial no-dispatch Results/report/compare wiring; exact selected run plus separate review/approval; historical stale-result blocking; pending/failed exclusion; cached-run private-state reset/abort; account switch reset; leaving/returning Results; unsaved draft blocking; reopening and cancellation.

Combined suite53/53 PASS (9 new,10 existing review,5 existing Investigation API,29 existing client). Four syntax-valid in-memory Workspace faults are detected: missing panel, constant run key, blocked:false and incorrect run binding. No source bytes are changed by fault injection. The constant-key fault initially survived because uncached navigation unmounted the subtree; the strengthened test preloads the destination run and detects it. Initial incomplete fixture failures and all diagnostic logs remain saved.

R5 packet verification1172pins and saved-run12check verification both still PASS. No rebuild, database/browser/Worker process, live model call, owner-service interaction, old-test change, commit or push occurred in this work.

## Limits and next step

This is a real workspace component integration test in jsdom, not a Next.js production/browser pass. Its auth/router/API doubles and empty graph fixture do not establish full auth, hydration, graph layout, browser accessibility, report downloads or backend integration. Approximately1110MiB RAM was observed before the decision to keep this work offline, below unchanged2048MiB qualification floor. No physical attempt was started or consumed.

NEXT-WORKSPACE-REHEARSAL-PLAN.md in the audit directory describes the concrete remaining full-application runtime/auth/build/isolation prerequisites and journeys. An exact build/runtime/receipt packet still must be prepared and reviewed before any new registered execution. Live calls remain disabled; AI Investigation remains incomplete.

Evidence: docs/audit/ai-investigation-workspace-20261217/summary.json, combined-tests.tap, fault-results.json and retained initial/fault logs. New test, audit and this report/shared docs remain uncommitted. Claim released.
