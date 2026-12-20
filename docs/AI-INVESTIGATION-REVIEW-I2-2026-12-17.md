# Investigation I2: owner-bound requests, usage and review UI — 2026-12-17

Status: source and interactive DOM checks verified; I2 remains partial pending isolated database/HTTP and real-browser qualification. Live model calls remain disabled. No owner database, service, credentials, environment files, model request, migration application, full integration rerun, deployment, commit or push was used.

## Connected workflow

Standard design → Results → Investigate this result → Open investigation. The panel is keyed by account/design/recorded run; closing it clears private component state and aborts its requests. It makes no create, inference or experiment request on mount. It uses the existing authenticated API client and local error scope. A dirty/stale result blocks new work and approval.

The panel can save/reopen a question and server evidence, build an explicitly manual plan from at most three server-authored candidates, review a saved model proposal, freeze a reviewed plan, separately approve selected experiments, cancel and refresh saved state. It retains and displays completed, failed, cancelled and inconclusive outcomes. Changed-RPS observations stay sensitivity tests with no fixed-workload improvement claim. No automatic design edit/apply exists.

Live model actions show an explicit disabled state, with no mock answer or fallback. Existing Investigation feature flags are unchanged and default-off. The production module binds liveEnabled:false and constructs the Gemini adapter without credentials. Both the service admission guard and adapter gate therefore remain off. A future activation needs separate scope/authorization; this implementation does not establish API entitlement or zero spending.

## Owner-bound request lifecycle

New authenticated routes under /ai/investigation-model provide readiness, submit, get, latest receipt for an owned investigation, and explicit review. DTOs reject client-supplied ownership. Controllers forward the authenticated account and set no-store. Current-run ownership/version/fingerprint checks happen before admission and again when accepting/reviewing a response. Existing experiment execution remains in the verified I1 service.

An owner/request nonce identifies a durable attempt. Under the same transaction-scoped advisory lock as I1, the store checks current baseline and quotas, then persists the consumed running receipt before inference. Same-ID replay/concurrency returns saved state; changed investigation IDs cannot reuse that nonce. There is no automatic retry or post-restart redispatch.

Model admission limits are two requests per owner UTC day, ten globally per UTC day, one globally running request, 100 retained receipts per owner and 67,584 reserved/observed tokens per owner UTC day. Each admitted request reserves33,792 tokens. Failed/cancelled/interrupted requests keep their reservation; accounting charges at least the reservation and includes a larger reported actual total. Invalid grounded replies retain reported usage rather than inventing zero usage. Missing usage remains unavailable. An oversized actual total is retained and blocks further allowance. These controls do not guarantee a monetary budget.

The durable deadline is10seconds including admission delay; the existing adapter has its shorter8second transport deadline. Caller disconnect/cancellation and shutdown abort the in-memory attempt. Expired running rows become interrupted on subsequent access/admission without retry or refund. Unusable replies cannot become approved plans; observed usage can still be recorded after interruption.

Explicit review requires reviewed:true and the exact saved request hash. The server validates the saved model proposal against the original deterministic catalogue and freezes its plan atomically with reviewed-plan provenance. Existing manual records retain user_reviewed_not_model_generated; accepted model plans use model_generated_user_reviewed. Review creates no experiment approval or worker dispatch. Execution remains a separate exact-plan/user-selection action.

## Persistence and retention

Added an UNAPPLIED migration and entity for ai_investigation_model_requests, with owner/request uniqueness, global single-running uniqueness, bounded JSON payload, owner/current-investigation link and indices. The composite owner/investigation foreign key nulls only its optional investigation pointer when the design/investigation is deleted. The durable payload, nonce and charged usage remain, so deleting a design cannot reset quotas. Updates do not reattach a deleted pointer. Account deletion can cascade its request rows through the independent owner FK.

Column-specific SET NULL was checked against the [PostgreSQL17 constraint documentation](https://www.postgresql.org/docs/17/ddl-constraints.html). SQL-adapter/migration tests use fakes and inspect generated SQL; real PostgreSQL migration/apply/rollback/delete behavior is not claimed qualified. No owner database was migrated. Existing source manifests remain unchanged and refer to earlier exact versions; old pinned execution packets are not authorization to run this new source revision.

## Verification

- 37/37 focused backend tests across service, SQL adapter and controller: owner isolation/forwarding, strict inputs, no-store, pre-dispatch reservation, replay/concurrency, all quota branches, source deletion/nonce preservation, response usage, stale baselines, exact review, cancellation, deadlines, recovery and reversible migration structure.
- 15/15 new frontend tests:10 actual React/jsdom interaction tests and5 API boundary tests. They exercise manual plan review, separate execution approval, disabled inference, stale context, reopen, cancellation, plain-text model prose, retained unfavorable results and timeout/context validation.
- 29/29 unchanged API-client tests pass. Default timeout remains15seconds; only approved experiment requests opt into40seconds, within a validated45second ceiling.
- Focused production-settings backend and frontend TypeScript checks pass. A complete production build was not run.
- Six passing-baseline, syntax-valid in-memory backend faults detected: disabled gate, quota, both deduplication layers, grounding, exact review hash and owner isolation. Two actual interactive UI faults detected: removed approval gating and hidden failed outcomes. Source files were not altered by fault checks.
- All47 original passing-run artifacts, five historical Stage9 closure artifacts and six previous adapter pins are unchanged. Of1,030 prior source/runtime/native pins, exactly two backend source files intentionally changed: ai.module.ts registration and the provenance enum in investigation-lifecycle.schema.ts. No unexpected drift. The two frontend integration edits are workspace.tsx and the bounded API timeout option; their pre-edit hashes were captured.

Initial failures are retained: the new backend fixture supplied full node metrics to the core's intentionally narrow input, then was corrected; the retention mock's zero-argument signature prevented typed call inspection, then was corrected without relaxing the assertion. Preparation path/config resolution issues and their corrections did not execute services. Final results are separate from initial JSON reports.

## Files and next checkpoint

New contracts/entity/migration and the model-request service/store/controller plus tests live under the backend. Frontend API, review component/CSS and tests live under web. Full exact inventory and results: docs/audit/ai-investigation-review-i2-20261217/verification.json. All work remains uncommitted; unrelated proposal/planning files are untouched.

Next: qualify the new migration and request/usage/review routes against an isolated database, then verify the connected UI in a real browser with live inference still disabled. Full-stack startup/restart, account data export/privacy coverage and production builds remain release work. No new release/readiness claim is inferred from DOM/fake-backed checks. Historical Stage8/9 completion applies to its declared earlier scope and is preserved.
