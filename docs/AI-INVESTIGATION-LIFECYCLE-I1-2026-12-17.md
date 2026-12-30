# AI Investigation I1: owner-bound saved lifecycle

Date: 2026-12-17. Scope: backend development implementation and offline verification. The AI Investigation feature remains incomplete and default-off. This phase does not generate hypotheses with a model, add a browser interface or activate inference.

## Implemented API

All endpoints are under the existing /v1 prefix, inherit bearer authentication, the global rate limiter, trusted-origin boundary and private/no-store responses. Ownership is always the authenticated user; request schemas reject owner identifiers, arbitrary graphs and execution arguments.

| Endpoint | Behavior |
| --- | --- |
| POST /ai/investigations | Save a bounded question and evidence from the owner's current completed standard-design simulation. Deduplicate by owner and creation request ID; conflicting reuse is rejected. |
| GET /ai/investigations | Return up to 100 compact saved-record summaries for the authenticated owner. |
| GET /ai/investigations/:id | Reopen the saved evidence, immutable plan, approval and all selected outcomes. No private baseline snapshot is returned. |
| POST /ai/investigations/:id/plan | Validate and freeze a supplied reviewed hypothesis proposal. This is explicitly labelled user_reviewed_not_model_generated; no mock AI is substituted. Identical saves replay; a different plan cannot replace it. |
| POST /ai/investigations/:id/execute | Consume approval for the exact frozen plan and selected tests, then run detached previews sequentially. The request waits for bounded execution; concurrent duplicates return the saved running record. |
| POST /ai/investigations/:id/cancel | Cancel a draft/plan or request cancellation of execution. Poll GET for terminal confirmation if cancellation races with a response. |

Creation uses the existing currentSimulationRun guard and rejects a historical engine version. Planning and execution recheck the source. Transactional baseline checks lock the owned design and verify revision and semantic fingerprint before saving a plan or consuming execution approval. Before each dispatched test the runner checks current source again and locks the baseline. A design edit after a test starts does not change that detached test; subsequent tests stop with an explicit stale-baseline outcome. A source-service outage is recorded separately as SOURCE_UNAVAILABLE and is never presented as evidence that the design changed. Existing saved designs, ordinary runs, Compare and verified Fixes are not modified.

## Saved state and execution guarantees

A new ai_investigations table stores the immutable baseline and summary privately, plus the public evidence/plan/approval/outcome record. The additive migration is 1797500000000-AiInvestigations.ts. It has not been applied to any database during this task. TypeORM discovers the entity and migration through the existing configuration. Both user and design deletion cascade to these records.

All repository mutations, budget checks and recovery use a transaction-scoped PostgreSQL advisory lock; owner checks occur before exposing payloads. A unique owner/request key prevents duplicate creation, and a partial unique index admits only one running investigation globally. Existing database timeouts remain unchanged. The plan and approval are saved before the first calculation is dispatched; a request retry cannot obtain a fresh execution for the same investigation. These source-level guarantees require actual PostgreSQL integration verification before release.

Limits: three hypotheses/selected tests, twelve catalogue candidates, one running investigation globally, ten new drafts per owner per UTC day, three consumed executions per owner per UTC day, and 100 retained records per owner. A database check limits each persisted payload to 512 KiB. Reaching the retention cap refuses new records; deletion/archival UI is not implemented. The compact listing avoids sending every plan and result together, although its current repository reads are bounded by the 100-record limit. No automatic deletion discards historical outcomes.

The original simulation preview worker, queue/admission logic, 2-second preview deadline and memory bounds remain authoritative. Investigation adds a 30-second overall budget measured from persisted approval time; its timer is never extended by later transaction completion. An approval that cannot pass current-source or budget checks remains unconsumed. Once consumed, executor failure, cancellation or restart does not allow another dispatch. There are no automatic retries, fitting, physical calibration or model requests.

## Every selected outcome stays visible

Each selected test has a durable row in the saved record before execution: queued, running, completed, failed, cancelled or inconclusive. Failed worker calculations do not remove the candidate or suppress subsequent approved tests. Unsuccessful modeled verdicts and worse metrics are retained just like improvements. Result identity must match the exact candidate semantic fingerprint and engine version; malformed or mismatched output is retained as a failed identity check.

Completed results retain the full validated simulation summary. Same-workload changes have server-computed p95/error/utilization deltas. RPS changes retain a sensitivity observation with deltas null; ordinary Compare is untouched. There is no generated causal conclusion or automatic success-filtering.

Cancellation of the local HTTP request aborts the active preview. The explicit cancel endpoint also persists the cancellation request, so another instance or a reconnect sees it. If a calculation's valid response arrives at the same time as cancellation, that observed result stays completed and remaining tests are cancelled. In another instance, the persisted cancellation is observed at the next runner checkpoint; the existing preview deadline bounds the current calculation.

On shutdown, local previews are aborted. On restart, there is no automatic continuation or replay. A consumed running record remains reserved until its original deadline; startup, periodic recovery and reads mark expired unfinished rows inconclusive/interrupted while retaining completed rows. This deadline-based recovery avoids one instance marking a still-valid run in another instance interrupted immediately. The underlying simulation executor remains a single-instance application primitive; this addition does not qualify multi-instance deployment of the whole application.

If persistence fails after computation, the API reports safe unavailability rather than returning unrecorded success. Recovery later marks the unresolved row inconclusive. The system cannot recover raw observations never committed before a database/process failure and must not pretend otherwise. Consumed approvals remain consumed.

## Activation and integration boundaries

AI_ENABLED and the new AI_INVESTIGATION_ENABLED both default to false and must both be true for these endpoints to access storage or execute. No environment values were inspected or edited. No startup recovery query or timer is created for the disabled feature. Existing provider and Describe/Fixes/What-if switches are unchanged. The controller/API are source-registered, but normal application use remains unavailable with the switch off.

Plans in I1 are explicitly supplied reviewed proposals, not generated AI. The future provider integration needs a separate investigation capability, minimal prompts, provider-specific accounting, quotas and real-model quality evidence. It cannot treat this engineering switch as permission for live model requests. No Gemini key, network inference, paid service or silent fallback is part of I1.

## Verification and remaining work

Audit artifacts under docs/audit/ai-investigation-lifecycle-20261217 record targeted offline suites, production-source typecheck, deliberate faults and source hashes. Tests use isolated in-memory transactional stores, stub adapters and direct pure calculations; they start no Workers, PostgreSQL, Redis, Docker or browser services. API contracts and controller delegation are checked offline. They do not demonstrate actual database DDL execution, SQL locking behavior on a server, HTTP middleware wiring or browser workflows.

Before release: apply/revert the migration in a separately isolated test database; verify real current-run ownership, concurrent approval locking, transaction rollback and restart recovery through the registered HTTP endpoints; then implement the separately authorized model adapter and UI. Run their privacy, quality, cancellation and browser checks before any wider activation. Existing Stage 8/9 evidence and prior AI quality gates remain unchanged. This task makes no production build/deployment or complete-feature acceptance claim.

Final development verification: 59/59 Investigation tests on final source; 105/105 unchanged existing regression cases in seven suites; final production-source no-emit typecheck exit 0; 6/6 syntax-valid deliberate guard faults detected after a 57-test passing baseline, source restored byte-for-byte. Earlier 45/52/55/162-test evidence and pre-refinement fault evidence are retained. Seven I0 artifact pins and five historical Stage9 closure pins remain unchanged. Tracked application whitespace check passes; pre-existing mixed-line-ending warnings in uncommitted shared planning history are preserved. No existing test was modified.
