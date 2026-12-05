# Region Lab Stage 8 v3 integration

**Execution update — 2026-11-29:** One fresh v3 measured attempt is now authorized and unused. Preflight refuses on memory (630MiB available;2048MiB required). No registration, services or measurement traffic started. See [run readiness](REGION-LAB-V3-RUN-READINESS.md) for the standalone command and receipt-history explanation. Earlier deferred statements below describe the integration checkpoint.

Verified locally on 2026-11-29. Engineering integration is complete; measured acceptance is not. Changes remain uncommitted. No deployment or production calibration claim follows from these checks.

## Authorization and preserved history

The owner approved protocol.v3.corrected.proposed.json with SHA256 a6faddb9cf4fce7962e6952b64d53091d5f26221b000ed3d7d54db8cc8902eb9. approval.v3.json binds those bytes and records measurementExecution=deferred_by_owner. Approval covers integration and corrected saturation repetitions1103/2207/3301; it does not authorize traffic measurements. Fitting uses41 and healthy fallback43. Old202/303 are operational pilot seeds only.

Original v1, v2 and original v3 proposal files remain unchanged. The original v3 packet's inherited saturation seed list conflicted with its declared fresh seeds; the separately approved corrected file changes that list only. Structured current configuration and this receipt determine the active v3 method; inherited proposal status/registration-path prose is historical. The completed v2 measured campaign remains FAIL. No data from it was fitted again or rescored with new sources.

## Components and communication

| File | Responsibility |
| --- | --- |
| calibration/region-lab/cli.mjs | Dispatches v3 commands and exposes existing physical collection, source and validity helpers; older commands remain available. |
| lib/protocol.mjs | Exact protocol/receipt loading, source hashes and unchanged resource gates; refuses a nominal v3 validation matrix before fitting. |
| lib/v3-method.mjs | Immutable physical SHA-based arrival plans, strict fitting-only residual/proxy channels, pilot gate, fresh fitting cells and fit-derived validation cells. |
| lib/fixture.mjs and lib/collector.mjs | Actual loopback requests and worker work; matched handler-entry/pre-end interval, numeric HTTP status, transport diagnostics, exact plan IDs/offsets. |
| lib/model-adapter-v3.mjs | Validates paired fitting provenance, reuses processing-path validation, creates the private envelope, captures predictions by global root ID. |
| engine/measured-calibration.ts | Private strict envelope/schema; plan generation/config/hash/root conservation, channel coverage and empirical sample/byte budgets. |
| engine/regional-engine.ts and component-engine.ts | simulateRegionalMeasured, version region-lab-calibration-measured-v3; paired arrivals, one client outcome, retained admitted work, separate observation-return debt. |
| lib/v3-campaign.mjs | Registers staged immutable evidence, guards pilot/cooldown/fitting/validation order, persists failures, verifies saved analysis without rerunning predictions. |
| lib/analysis.mjs | Unchanged accuracy arithmetic; v3 uses the same fresh-fit-derived absolute saturation ladder for both sides. Earlier methods retain nominal references. |
| run-approved-v3-campaign.ps1 | Exact digest and deferred/resource preflight before building or executing; separate from preserved v1/v2 launchers. |

Engine files live under nest-boilerplate/nest-boilerplate/src/modules/region-lab/engine/. lib paths above are within calibration/region-lab/. The measured entry is private; hosted workers and public request schemas do not accept these empirical envelopes. Ordinary v1/v2 output and cancellation behavior remain covered by unchanged numerical assertions and replay checks.

## Registered future sequence

1. Exact owner receipt, execution permission, unchanged sources, readable power and resource checks precede any registration or service startup.
2. Freeze initial8 pilot and8 fit cell configurations and plans. Run each pilot once. Stop before fitting on the first operationally invalid pilot; overload HTTP responses and intentional client deadlines remain data.
3. After8 valid pilots with fixture cleanup, use the fixed60-second quiet cooldown and recheck resources.
4. Collect8 fresh fits. Every sent measured-arrival fitting root must be successful2xx with one matching pre-end interval. Missing, negative, duplicate, nonfinite, unresolved/all-zero or out-of-budget channels invalidate fitting; no trimming or clipping.
5. Freeze fit-manifest.json. Derive references from fresh measured service means, then freeze all42 heldout and54 saturation configurations and plan hashes in derived-validation-plan.json before any validation prediction or measurement.
6. Execute the96 validation cells once, preserving every failure or invalid result. Stop when resource/source/mapping requirements cannot be met; do not resume or retry automatically. Always attempt cleanup of owned PostgreSQL.
7. Saved analysis reconstructs summaries from retained records and verifies plan/source/raw/fit/prediction lineage. It rebuilds fitting statistics only to verify frozen integrity; it does not retune profiles or rerun saved predictions. A valid numerical failure dominates later incomplete execution; invalid collections remain inconclusive. Malformed lineage produces a refusal report.

The maximum is112 cells including pilot8;104 cells belong to fitting/acceptance. No part of that measured sequence has run for v3.

## Timing boundaries and limits

Observation complement is (client completed - scheduled arrival) minus (server pre-end - handler entry), using within-clock durations. It includes generator issuance lateness and outside-handler HTTP/runtime costs. Sample it once at the final client observation boundary without consuming server slots; deadlines continue during return waiting. Retain admitted finite server work after a client timeout. Detached jobs keep separate delivery/ACK semantics. HTTP202 boundary ends at foreground enqueue acceptance.

Healthy primary/fallback fits supply directional proxy timer channels. Private mapped network propagation is zero so those channels count delay once. They are application timer distributions, not geographic or packet calibration. Error responses bypass the successful proxy-return wait. The full server interval contains proxy delays, so the outer complement does not fit them twice.

Combined return placement cannot reproduce forward admission jitter. Independent marginal sampling loses time/cross-stage correlations; physical and model routing/cache streams are independent. Failover controller/route ordering remains approximate. Heldout failures can still occur; no passing result is promised.

Limits remain:200..10000 observations per empirical channel;32 stages/channels and50000 samples per fitted profile;250000 expanded samples,6MiB input and existing result/event/heap/live-work limits;50000 planned roots. No clipping or automatic rung extension. Before each measured cell require2048MiB free RAM and4 CPUs, during collection1536MiB, readable AC connected, and unchanged lateness/clock/conservation limits. Numeric accuracy gates are unchanged from v2, including p95 sample sufficiency and conservative saturation brackets.

## Verification and review

Final tooling:204 passed,0 failed (v3-tooling-final.log). Existing numerical:135 passed across4 suites (v3-numerical-regression.log). These are339 test assertions across separate test commands, not339 measurements. The final54 synthetic v3 checks are included in the tooling total, not additional.

Normal backend production build, targeted481-file TypeScript check and scoped typed lint passed before documentation closure; no numerical sources changed afterward. The complete tooling rerun includes disposable localhost correctness fixtures; it is not the approved measured campaign. No new dependencies, AI calls, user DB changes or user-service shutdowns were required.

Initial new engine tests exposed strict floating-point assertions and a fixture drain shorter than its deadline; fixtures were corrected with small numeric tolerances and the existing drain contract. A typed legacy-distribution cast was replaced with schema validation. Parent integration review found and corrected a fitted-profile-format mismatch: the format remains fitted-profile-v1 while methodVersion=3 identifies the method. Malformed physical lineage now retains a refused-analysis report. Existing numerical tests were not weakened.

Deliberate wrong-engine substitution failed; restored engine/integrity checks passed. Agents exercised negative-residual and physical boundary/plan mutations. Their private-engine review found no additional actionable issue; parent completed the final orchestration/adapter review after the subagent service hit a usage limit. The proposed additional reference mutation was not executed and is not claimed. Actual fresh-reference/legacy-reference/failure-precedence analysis checks pass.

A broad restricted-sandbox run encountered localhost EACCES and was interrupted. The final approved-permission204-test run resolves that execution limitation. An approval-service usage failure temporarily prevented documentation writes; the current closure was completed after service availability returned. Original failures/logs/history remain retained.

## Safe commands and next decision

From the repository root:

```powershell
node calibration/region-lab/cli.mjs v3 status
node calibration/region-lab/cli.mjs v3 preflight
node calibration/region-lab/cli.mjs v3 plan
node calibration/region-lab/cli.mjs v3 check
```

These do not start traffic. Plan shows16 initial cells plus96 generative validation cells; concrete validation rates require fresh fits. The launcher currently refuses because measurements are deferred, regardless of available memory. Separate owner authorization is required for one fresh measured attempt; the v3 receipt must then accurately record that authorization without changing approved protocol bytes. Keep the laptop plugged in and quiet and meet unchanged resource gates. Afterward inspect every failed/inconclusive cell before deciding Stage8 acceptance. Commit/push and deployment remain separately authorized actions.
