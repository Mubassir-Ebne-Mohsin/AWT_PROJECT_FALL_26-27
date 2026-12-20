# AI Investigation: scope and offline foundation R1

Date: 2026-12-17. Status: I0 offline foundation verified; feature incomplete and unavailable in the application. No live model authorization or acceptance is implied.

## Purpose and user journey

A user opens a completed standard StressForge design result, asks why a modeled symptom occurs, reviews competing hypotheses and approves up to three bounded tests. The application runs those tests sequentially against detached snapshots, retains every outcome, and explains which observations support or weaken each hypothesis within the model. Investigation is separate from Describe a System, Fixes and What-if. It does not import drawings, replace deterministic simulation, prove production root causes or edit the saved design automatically.

The earlier Diagram-to-Simulation proposal is retained as an unimplemented alternative, not selected for implementation. The realism roadmap remains on hold. Existing Stage 8 and Stage 9 evidence, historical AI NO-GO gates and productionCalibrated:false claims remain unchanged.

## Fixed delivery sequence

| Phase | Required outcome | Current boundary |
| --- | --- | --- |
| I0: contracts and offline core | Typed strict schemas, deterministic bounded candidate catalogue, validated references, immutable exact plans and explicit test selections; regression and deliberate-fault evidence. | Current authorized initial foundation. |
| I1: application lifecycle | Owner-bound current-run API, durable plans and approval receipts, deduplication, quotas, cancellation, all-outcome ledger and sequential preview execution. | Not implemented by I0. |
| I2: separate model and user interface | Default-off investigation capability, provider-specific structured response adapter, bounded prompt, hypothesis/test review, progress and evidence report. | No provider or UI registered yet. |
| I3: quality and release | Registered quality fixtures, held-out ambiguity/failure cases, privacy/security, real model quality checks, cancellation/recovery/browser validation and exact release evidence. | Mock/offline checks cannot close this phase. |

Each later phase needs its implementation scope established; real model requests and wider feature activation require separate explicit authorization under repository rules. No paid service or model download is authorized. Do not divert the presentation deployment into an unfinished AI release.

## Initial supported investigation space

I0 supports standard design schema V1 only, not Region Lab V2. It consumes a projection of an already owned, current, completed simulation supplied by a future service using currentSimulationRun. Hash verification in this pure library is not authentication or proof that supplied summary numbers came from a run.

Facts include recorded modeled p95 latency, error ratio, maximum utilization and each node utilization. No account identifiers, labels, user descriptions, notes or credentials are needed in the model evidence packet. Internal baseline bindings contain opaque design/run identifiers; the later provider prompt should omit them unless required.

Candidates change exactly one explicitly supplied application-server property: double replicas capped at 200; double capacity capped at 1e9; or move the application to one of the other two supported regions. A separate candidate halves baseline RPS. It is explicitly marked changed_workload. Omitted properties produce no inferred property candidates; databases, cache policies, graph rewiring and Region Lab controls are outside the initial catalogue.

Catalogue maximum: 12 candidates, with one slot reserved for traffic sensitivity. Application nodes are visited in descending recorded utilization, then identifier order; replicas, capacity and the fixed region order are considered. The limit can exclude later candidates. This is a bounded experimental search space, not a comprehensive optimizer. A capacity change is an idealized model parameter, not a priced infrastructure upgrade or a confirmed feasible deployment action.

## Contract and trust boundaries

The new ai-investigation.schema.ts is not registered as an HTTP operation. Requests bind design, run, expected revision and request ID; approvals bind plan revision, hash, request ID and unique selected candidate IDs. Each evidence packet binds engine version and canonical semantic input fingerprint. Cosmetic canvas movement is excluded by the existing fingerprint semantics.

Model output contains only a bounded hypothesis statement, known fact IDs, one known candidate ID and an expected signal. Strict schemas reject extra metrics, graphs, code, tools and execution arguments. Unknown or duplicate references and repeated tests are rejected. This structural validation does not establish that natural-language statements are true: the UI must label them hypotheses, render plain text and show server facts separately. Future reporting must validate numerical references and cannot present model-written numbers as authority.

Plans include the exact question, evidence packet and proposal in a deterministic SHA-256 hash. Plans and packet data are deeply frozen. Only the creating core instance accepts its own original plan object; copies and cross-instance plans are rejected. Approval must match the exact plan and current baseline binding, and can select only explicitly proposed tests. Returned snapshots are detached. I0 does not persist receipts, consume budgets, prevent repeated execution, re-fetch ownership, schedule work or execute simulations. Those guarantees belong to I1 and cannot be inferred from the offline approval helper.

## Execution and reporting requirements for I1/I2

Reuse the owned currentSimulationRun guard at plan creation and again at approval. Persist the immutable question, baseline, catalogue, proposal and plan hash; atomically consume one execution receipt before dispatch. Deduplicate by owner/request ID and maintain a bounded per-owner budget. Reconnects must resume the saved investigation rather than dispatch again. Use existing simulation limits and sequential private previews; keep original designs intact and apply a successful candidate only through a separate explicit save/revision operation.

Store each selected candidate as queued, running, completed, failed, cancelled or inconclusive, including raw server metrics, errors and exact candidate hash/engine identity. Never discard unfavorable outcomes. Existing Fixes filters unsuccessful candidates and therefore must not be used as the investigation outcome ledger. Existing Compare correctly rejects traffic differences; preserve that contract. Changed-workload tests may show sensitivity observations but must not masquerade as fixed-workload comparison deltas or efficiency improvements.

Use server-owned metrics and predeclared interpretation rules. Little change and noisy/ambiguous outcomes must remain visible. Hypotheses may overlap, and multiple mechanisms may contribute; one-factor model experiments offer conditional evidence, not unique causal identification. Missing results, cancellation and resource failures are not evidence against a hypothesis. No hidden retry or best-result selection.

## Privacy, provider and cost

Default off; independent investigation switch, no changes to Describe/Fixes/What-if provider behavior. There is no silent local mock or alternate provider fallback. The future prompt receives minimal facts/candidates and a bounded user question. Treat all user/model strings as data; no arbitrary tool execution, URLs, database queries or shell commands. Model keys stay server-side. Do not read .env values.

Google AI Pro does not establish this application's API entitlement or zero cost. Confirm eligible account/project, current official API terms, quota and no-new-spend controls before provider activation. Token accounting, quota reservation, request deadlines, maximum output, retention and safe diagnostics require provider-specific implementation. Do not log complete prompts or secrets by default.

## Completion evidence and next step

I0 is complete only after targeted regressions, type diagnostics, baseline-gated deliberate faults, integrity checks and shared status updates. This report will be accompanied by audit artifacts describing exact checks and limitations. The next implementation scope is I1 owner-bound API and durable lifecycle. No live model request, API/UI readiness, production build, deployment or real-model quality acceptance is claimed by I0.

Verified I0 evidence: 23/23 targeted Jest tests with ts-jest type diagnostics; 6/6 syntax-valid in-memory guard faults detected after a passing baseline. Initial 22-test run also passed; final run adds the catalogue-cap regression. Existing tests and runtime modules were not edited. Audit: docs/audit/ai-investigation-foundation-20261217/. No full production build or real-model quality claim.
