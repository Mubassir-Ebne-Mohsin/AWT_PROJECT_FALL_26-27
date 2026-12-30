# AI Investigation I2: model adapter and validation — 2026-12-17

Status: source-only offline development verified. I2 remains partial; the feature is default-off and unavailable through this new adapter. No live Gemini request, credentials read, API activation, UI registration, database migration, full integration rerun, commit or push occurred.

## Implemented

Added four files under nest-boilerplate/nest-boilerplate/src/modules/ai/investigation/:

- investigation-model.ts: minimal evidence projection, alias mapping and strict proposal validation; explicit model_generated_unreviewed result requiring user approval. No database, executor or apply operation.
- gemini-investigation.provider.ts: standalone Gemini REST transport, disabled unless explicitly configured by its caller. It is deliberately not registered in AiModule and reads no environment variables.
- investigation-model.spec.ts and gemini-investigation.provider.spec.ts: offline tests using injected transports only.

The projection omits design/run IDs, engine/input/snapshot hashes, labels and original node/fact/candidate identifiers. It includes server facts with their units, aliased node links and the existing server-authored candidate changes. The bounded question is serialized as data, separately from system instructions. Traffic sensitivity retains changed_workload labeling; no comparison deltas are calculated by the model layer.

Replies must match the existing strict proposal schema: at most three hypotheses, unique known fact/test references, and bounded statements. Unknown aliases, duplicate references, extra metrics/tools, contradictory status, digits (including Unicode numbers), markup and URLs are rejected. Hypotheses receive server-authored local IDs. The result does not create an approval, dispatch a test, edit a design or bypass existing owner/current-run checks. No post-experiment interpretation model was added.

The transport uses the fixed Google generateContent HTTPS endpoint with the key in a header, redirects rejected, one candidate and no tools. It makes one attempt with no retry/provider fallback. Text input is capped at20KiB; the response is read incrementally up to64KiB; output is capped at1024 tokens; the request/response-read deadline is8seconds. Caller cancellation and stalled injected transports/readers are bounded. Only a complete STOP response with one text-only candidate, reported model version and consistent token accounting is accepted. Total usage is preserved rather than assuming prompt-plus-output excludes thinking tokens. Errors expose stable codes and not provider bodies, prompts or keys.

## Evidence

- 55/55 new tests in two suites PASS, including ts-jest diagnostics.
- Seven passing-baseline, syntax-valid in-memory faults detected: candidate grounding, fact grounding, numeric/markup claim check, binding privacy, default-off gate, streamed byte cap and truncated completion rejection. Source files were not mutated on disk.
- Focused typecheck of both new production modules and transitive imports PASS under production compiler settings.
- Whole-application typecheck and attempted four-file unchanged unit regression run both exhausted their512MiB process heap limits. These are INCOMPLETE checks, not passes. No larger-memory retry was made after observing842MiB free. The new modules were already type-diagnosed in the passing focused tests; this is not a substitute claim for a complete application build.
- Initial provider test creation failed from a duplicated folder prefix; initial27 passing projection tests plus one missing suite are retained in tests-initial.json. Corrected final run passes all55.
- Verified962 prior source/runtime pins,68 native binary pins, all47 original passing-run artifacts and five historical Stage9 closure artifacts unchanged. The original R3 cleanup warning remains preserved alongside its supplemental R4 resolution.

Audit: docs/audit/ai-investigation-model-i2-20261217/verification.json. The broader resource failures are recorded in broader-check-limitations.json; initial and successful test results are separate files.

## Limits and next work

Structural/lexical checks do not prove that natural-language hypotheses are true or guarantee prompt-injection resistance. Render model prose as unreviewed plain text and show authoritative server facts separately. The user question is not automatically scrubbed for secrets; eventual sending needs an explicit review boundary.

This adapter is not yet connected to the owner-bound API, durable model-request admission or UI. Existing saved plans remain user_reviewed_not_model_generated; their provenance was not relabeled. Before exposing this adapter, add an owner/current-run-bound request lifecycle, durable single-dispatch receipt, quota/token reservation, safe usage retention and explicitly distinguished model provenance, then connect review UI. Existing experiment approvals and every-outcome retention remain in the verified I1 path.

Model selection, account entitlement, no-new-spend controls and real-model quality need separate authorization/qualification. Time/size/token caps alone do not guarantee zero cost. Google AI Pro access has not been assumed to cover API usage. No actual API key was accessed and no model identifier was selected as a production default.

Protocol references consulted: [Gemini generateContent reference](https://ai.google.dev/api/generate-content) and [structured output documentation](https://ai.google.dev/gemini-api/docs/structured-output). These support the transport shape, not a compatibility/quality claim for an untested model.

All work remains uncommitted. Historical Stage8/9 evidence, numerical authority, existing provider behavior and unrelated proposal/planning files are preserved.
