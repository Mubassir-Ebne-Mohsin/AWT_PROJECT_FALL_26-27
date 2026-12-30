# Diagram to Simulation — implementation and feasibility plan R1

Date:2026-12-17. PROPOSED, planning only. No implementation, package installation, credentials, live inference, billing change, deployment or Git publication authorized. Stage8/Stage9 and the separate realism roadmap remain unchanged.

## 1. Recommended decision

Build an assisted image importer for the standard StressForge editor first. Accept one PNG/JPEG; extract a reviewable topology; let the user correct it and confirm assumptions; create a new private design. The existing deterministic simulator calculates results afterward.

| Input/objective | Feasibility before live evaluation |
|---|---|
| Clean draw.io PNG exports | High for a bounded, reviewed importer |
| Readable screenshots | High/medium; clipped labels and compression matter |
| Clear photographed hand drawings | Medium; separate handwriting qualification needed |
| Arbitrary handwriting, crossings and exact pixel reconstruction | Cannot promise reliable automation |
| Inferring physical capacity/latency from icons | Not a valid capability |
| Region Lab V2 conversion | Later scope: operation/profile/routing/replication semantics make it materially harder |

Launch digital inputs first if their gate passes; handwriting can remain experimental/off. This is not another chatbot: the useful result is a valid editable model with explicit assumptions. Schema-valid output alone does not prove correct interpretation.

## 2. Existing code and integration findings

Source paths are relative to nest-boilerplate/nest-boilerplate/src unless prefixed web/.

| Source | Verified finding | Consequence |
|---|---|---|
| common/contracts/phase2/graph.schema.ts |12 types,3 regions,50 nodes/200 edges,64KiB import; strict IDs/references | Preserve these limits; proposed importer starts at15 nodes/30 edges |
| modules/designs/creation.schema.ts and creation.ts | JSON preparation/import already validates without DB/provider side effects | Reuse final validation, not this endpoint for images |
| modules/ai/provider.ts and ai.settings.ts | Text-only task messages; Ollama/Groq; describe/whatif/fixes flags | Gemini vision capability and separate default-off readiness are new work |
| modules/ai/ai-quota.ts | Redis quotas, text-byte token estimate, single-runner assumptions | Cannot directly account for image tokens or separate Gemini pricing |
| modules/ai/ai.module.ts | AI imports DesignsModule | Keep this direction; non-AI modules must not import AI |
| app.setup.ts | JSON100kb; local160kb allowance for existing64KiB imports | New route-local multipart, no global parser increase |
| modules/designs/designs.service.ts | create transaction writes design/version, without client idempotency guarantee | New feature needs atomic owner-bound receipt/create recovery |
| web/src/components/creation/shared.tsx, import.tsx and lib/creation-session.ts | Preview/create and uncertain-save UX already exist; no image importer | Reuse patterns, add image review/provenance and durable recovery |

Do not pass arbitrary topology through the describe BuilderSpec: it is a preset-shaped builder and could lose or invent structure. Use a dedicated reviewed draft-to-generic-graph converter. Current AI NO-GO/history remains intact; a new provider does not retroactively pass old gates. No environment values or account readiness were read/tested.

## 3. Fixed MVP scope

Included: one PNG/JPEG screenshot, draw.io image export or photographed/scanned drawing; up to15 component instances/30 directed edges; existing twelve types only; source/evidence display; editable type/label/region/endpoints/directions; issue resolution; explicit traffic/property assumptions; new private design creation and ordinary editor/simulation afterward.

Excluded: raw .drawio/XML/SVG, PDF/multipage, remote URLs, archives, animation, cloud/IaC discovery, image generation, separate OCR agents, auto optimization/runs, editing existing designs, vendor-performance claims and Region Lab conversion. Embedded draw.io XML metadata is ignored; a later native parser would be a separate deterministic feature.

## 4. End-to-end UX

1. New design -> Import architecture image (/new/diagram proposed). Existing JSON import remains independent.
2. Choose an image; display a local thumbnail and limits. Selection sends nothing to Google. Crop/rotate only with a deliberate user action; any change invalidates the previous extraction intent.
3. Display the provider/tier-specific data notice and obtain consent before Extract. For unpaid-service evaluation use synthetic/public diagrams only.
4. Extract once, with cancellable progress and a real deadline; disable duplicate clicks. No invented progress percentages.
5. Review image and graph/issues side by side; mobile uses accessible Image/Graph/Issues tabs. Keyboard/touch corrections must not depend on drag alone.
6. Resolve unknown/unsupported components, ambiguous directions/endpoints and required fields. Model evidence rectangles help locate items; they are not proof. Do not display uncalibrated confidence percentages as accuracy guarantees.
7. Supply workload/targets and acknowledge every defaulted model property. Written numbers are transcription proposals, not measurements. Distinguish image-observed, user-confirmed and defaulted values.
8. Validate current draft; edits invalidate its validation identity. Show blockers, counts and assumptions before Create.
9. Create a new private design explicitly; open the ordinary editor. Run is a separate user action using the existing numerical engine.

States: malformed/oversize -> refuse before inference; unusable image -> correct/re-upload; quota/busy -> wait/manual path; timeout/truncation -> preserve local input without another automatic call; expired receipt -> explicit expiry; uncertain dispatch/save -> lookup receipt, not blind retry. Warn before losing an in-memory image on navigation. No silent mock/provider fallback.

## 5. Contracts and semantic mapping

Use the existing backend Zod/OpenAPI conventions as authority and generate frontend types/provider schema where supported. Do not maintain independent handwritten schemas. Provider JSON constraints do not replace semantic validation.

Proposed diagram-extraction-v1 draft, separate from the persisted engine graph:

- Extraction identity, canonical image hash, normalizer/prompt/schema versions, requested/returned model and status.
- Nodes: proposal ID, visible label, supported type or unknown, optional region, evidence references and review state. Server assigns canonical IDs before creation.
- Edges: endpoint proposals or unresolved endpoints, forward/bidirectional/unknown direction, evidence references and review state. Bidirectional does not silently become two simulation edges.
- Observations: bounded visible text/value/unit and rectangle in the orientation-corrected image shown to the user.
- Issues: stable code, bounded explanation, references, blocking flag and allowed resolution. Server adds missing/default/invalid issues even if the model reports none.
- Unsupported items: explicit descriptions/reasons, not silent deletion to achieve validity.

Proposed caps:15 nodes,30 edges,80 observations,40 issues,64KiB parsed output and bounded strings. Reject extra keys, duplicate IDs, invalid references, non-finite/invalid boxes, prototype names, unsupported enums and truncated JSON. Never issue a hidden repair inference.

Map reviewed output to existing generic graph/import schemas with deterministic layout/IDs. Labels/layout are cosmetic. A replica count label, group box, reply arrow or cloud icon needs explicit interpretation. Unknown numeric values stay unknown until the user chooses documented catalogue defaults or supplies valid values; all values appear before creation. Do not silently convert total response time to service time or unsupported geography to a supported region.

Preserve cycles/disconnected structures only under the current safe-draft rules; do not auto-delete edges. Ordinary Run validation still decides runnability. An imported graph is not evidence of real-world performance. Persist server-owned origin metadata separately from editable descriptions: image hash, model/prompt/schema/normalizer/catalogue identifiers, reviewed hash and confirmations; no raw image bytes.

## 6. API, persistence and recovery

Proposed additive operations under /v1/ai/diagram-imports; freeze exact schemas/status codes in D0:

| Operation | Responsibility |
|---|---|
| GET readiness | Authenticated, no inference; feature/provider/tier/quota readiness, limits and clear unavailable reasons; no keys or assumed credit balance |
| POST / | Multipart: one image, requestId and consent version. Validate/reserve, at most one provider dispatch per owner/intent; bounded synchronous response with durable recovery receipt |
| GET /:id | Owner-only status/draft, never image bytes; no inference on reads |
| POST /:id/prepare | expectedRevision, reviewed proposals and workload/default decisions; server revalidates and binds an opaque preparation identity to the exact canonical hash |
| POST /:id/create | expectedRevision, preparation identity and requestId; atomically create one design/version/provenance link; no inference or implicit run |

Use current API envelopes and stable reasons for invalid/oversize/too-complex/disabled/unconfigured/busy/quota/budget/expired/stale/timeout/provider-output/uncertain errors. Keep ownership failures non-enumerating and include Retry-After where meaningful.

Feature-owned receipt: unique(ownerId,requestId), input/config fingerprint, revision, state, expiry and createdDesignId. Proposed review TTL30min, <=20 active receipts/owner, <=64KiB structured payload/receipt. Enforce expiry on reads even if cleanup has not run. Minimal audit retention must be defined; routine records contain neither raw replies nor image bytes. Refresh can restore the structured draft but not the original image: reselect the same source and verify its canonical hash/replay without inference, or discard. A deleted created design is reported gone rather than recreated by replay.

Lifecycle: accepted -> validating -> dispatched -> review_ready/refused/failed/cancelled/uncertain -> prepared -> created; expiry explicit. Same owner/intent+fingerprint replays known state, never another generation; changed fingerprint conflicts. SDK, HTTP client and load-balancer retry behavior must be explicitly configured/tested so none retries this inference POST automatically. New extraction requires a deliberate new intent. Record dispatch before sending: a crash in the dispatch/response gap stays uncertain. Abort cannot guarantee the provider did not process/charge the request. Missing usage retains conservative reservation.

Create must lock the receipt and write design, initial version, provenance and receipt binding in the same DB transaction. Existing DesignsService.create starts its own transaction: extract a reusable manager-scoped creation helper while preserving its old behavior/tests. AI continues to depend on DesignsModule, not the reverse. A replay returns the same design; a conflicting reviewed hash conflicts. Never make a second INSERT just because the response was lost. Editing after creation cannot turn a replay into a new copy.

## 7. Upload, resource and hosting design

Proposed feature-specific admission limits; accepted simulator limits remain unchanged:

- Raw PNG/JPEG <=3MiB, one file, multipart metadata <=16KiB, total envelope <=3MiB+64KiB. Reject extra files, oversize streams, signature/MIME mismatch and decode errors before inference.
- Source <=8million pixels and4096px per side, one frame. Correct orientation, strip metadata, re-encode and downscale to2048px longest side without upscaling. Reject normalized bytes >3MiB; no silent truncation/automatic image tiling. Visible confidential text is not removed by metadata stripping.
- Decode in a separately bounded helper: provisional256MiB ceiling,3s decode deadline, concurrency1. Qualify the pinned decoder/prebuilt dependency on Windows/Node24 and release Linux. Do not reuse the simulation worker's process or relax its caps.
- Reserve upload/decoder admission before expensive parsing. Bound upload receive time and reject pressure rather than queue full image buffers. A failed decoder must not kill the API or affect simulation jobs.
- Initial inference concurrency1; one generation/image, output<=8192 tokens with explicit reasoning accounting/settings, parsed response<=64KiB, end-to-end deadline45s including upload/decode/provider. Measure cold/warm behavior before freezing these budgets.
- Account for raw/normalized/base64/decoder/output memory together. Base64 adds roughly one third in bytes and is not token estimation. Verify RSS/startup/cleanup on the8GiB laptop/target VM while ordinary simulation remains responsive.
- Route-local multipart only. Preserve default100kb JSON and existing160kb JSON-import transport cap. Do not base64-post the image through /designs/prepare.
- Browser sends FormData through the reviewed /v1 proxy. Avoid a new Next.js buffering server action/function. Function limits apply only if the route actually traverses a Function; externally rewritten requests require real size/timeout tests too. Small payload alone does not prove compatibility.
- Prefer inline image input to Gemini for MVP; no File API, cloud bucket, vector DB, GPU/local model or persistent upload volume. Provider retention still follows provider terms.

## 8. Provider, privacy and zero-new-spend controls

Add GeminiVisionProvider only for this feature, with a separate injected capability/config/credential token. Suggested flag AI_DIAGRAM_IMPORT_ENABLED=false; AI_ENABLED master-off also keeps it off. Do not set global AI_PROVIDER=gemini or move describe/fixes/whatif/explanations to Gemini implicitly. Allowlist provider endpoint; keys never enter readiness, client code, logs or NEXT_PUBLIC variables.

Select one currently supported image-input + structured-text-output model from actual account availability at contract/gate review; not an image-generation model. Freeze identifier, returned-identity policy, prompt/schema, image resolution and output/reasoning limits/rates before evaluation. Mutable aliases are recorded honestly, not assigned invented model digests. Provider/model drift pauses acceptance claims.

Google lists $10/month developer credits with AI Pro after eligibility/activation. This is not unlimited API access or proof this account has credits; hosting can consume the same eligible pool. Verify account/tier/region/terms/allowance before any live request. Do not upgrade billing, add funds or knowingly incur paid overages under the user's zero-new-spend requirement. If a defensible no-out-of-pocket account arrangement is unavailable, remain off and continue offline only.

For initial unpaid-quota work, use synthetic/public examples only. Google can use unpaid-service content for improvement and human review; paid handling differs but does not imply zero retention. The consent notice must reflect the actual project/tier. Initial beta must not accept confidential/customer/personal diagrams for unpaid processing. No remote fetching of visible links/QR codes, model tools, shell/code execution or HTML rendering. Treat image instructions as data; prompt wording alone is not a sufficient defense.

Cost/admission rules:

1. One intentional Extract -> at most one generation. No automatic retries, repair calls, search, hidden OCR, background inference or silent provider fallback.
2. Cache only owner-scoped exact input/config intent; no cross-user hash lookup or response cache.
3. Separate atomic Gemini request/token/money reservations, not Groq's promptBytes/3 estimator. Freeze defensible worst-case image/text/output/reasoning token bounds for the selected model; if unknown, refuse billable admission. Redis/counter failure fails closed; restart cannot reset limits.
4. Proposed demo caps10 generations/owner/day,50 globally/day, tightened to provider limits. Evaluation uses a separate preregistered allowance of at most42 generations total, not the ordinary10/day UI allowance. Provider/global limits and the monetary reserve still apply; no general-purpose quota-bypass endpoint is exposed.
5. Proposed live-evaluation ceiling <=US$1 of verified credit consumption, not spending approval. Its worst-case reservation must fit known available free/credit allowance. Unknown usage remains reserved; missing terminal usage is not zero cost.
6. Cost formula uses actual input/output/reasoning/media/request rates and token units, not PNG bytes or subscription price. Do not quote a reliable per-image dollar amount before model/tier selection. Record provider usage afterward without raw content.
7. Billing alerts are not a hard spending cap. This app's ledger cannot control other tools using the same account; eligibility/allowance must be confirmed separately. No zero-bill guarantee from a subscription or local counter alone.

## 9. Six fixed milestones and implementation sequence

D0-D5 stay fixed; findings attach to milestones instead of restarting the list. Source-only implementation may be authorized together in a bounded sequence; this planning task authorizes none. Live inference, credentials/provider activation and deployment remain separate decisions under AGENTS.md.

| Milestone | Work | Exit evidence |
|---|---|---|
| D0 Contracts and fixtures | Freeze API/draft semantics, limits, receipt/create recovery, provider capability, data policy and rubric; write ground truth before inference | Shared contract/type consistency, explicit unsupported cases and verified zero-spend route |
| D1 Upload and conversion | Multipart/auth, bounded normalization, consent, deterministic draft checker/converter and additive receipt migration | Invalid/bomb/oversize/expiry/ownership and cleanup tests; no inference |
| D2 Gemini adapter and lifecycle | Separate flags/provider, strict parse, single-dispatch recovery, cancellation/deadline and image-aware quotas | Fake-provider integration and deliberate timeout/schema/budget/replay faults; old tasks unchanged |
| D3 Review and save | Source/graph/issues UI, corrections, assumptions, invalidated validation hashes and atomic new-design creation | Browser plus isolated DB create/replay/ownership tests; lost responses/restarts do not duplicate designs |
| D4 Live-model qualification | Pin exact model/prompt/candidate/prices/cases/gates; obtain separate bounded live authorization | Real extraction quality, security, cost and usability results; mocks cannot close this milestone |
| D5 Hosted rehearsal/release | Vercel proxy/Linux API multipart/session/timeout checks, migrations/disable rollback and presentation journey | Upload-review-create-edit-run on deployed candidate; unsupported categories honestly gated; feature-off old flows pass |

Work sequentially; no subagents are necessary. Image import does not require a new numerical calibration campaign if engine behavior stays unchanged. It still requires live AI evaluation and ordinary regression/hosted acceptance.

## 10. Proposed quality gate: freeze before collection

Development:12 synthetic/public examples,4 per input class. Hold-out:30 untouched cases:8 draw.io PNGs,8 readable screenshots,8 clear hand drawings and6 ambiguous/adversarial/out-of-scope images. Include crossings, reply/request arrows, container/replica annotations, unsupported services, unreadable directions and instruction text. Define graph truth, acceptable aliases/abstractions, written-value truth and expected blockers before model replies.

Initial campaign budget: at most42 generations (12 development +30 held-out), one per image, no retry/best-of-N. Select the model before the campaign; any tuning uses only development cases within that budget. The exact candidate, prompt, model settings, corpus hashes, ordering, rate/cost reserve and thresholds require review before live authorization. If the worst-case42 calls cannot fit the free/credit-only allowance, revise the proposed campaign before authorizing, not after collecting results.

Metric definitions:

- One-to-one node matching by visible role/label/type with predefined aliases. IDs/layout pixels do not count. Extras are false positives; omissions/unknowns count against recall even if flagged.
- Directed-edge matching requires matched endpoints AND direction. A reversed or unresolved arrow is not a correct undirected edge.
- Report precision, recall, exact-graph rate, refusals, review flags, correction operations/time and latency by input class, including failed calls. No handwriting/digital average hiding weak categories.
- A correction operation is one node addition/deletion/type correction or one edge addition/deletion/reversal/endpoint correction; freeze counting for compound operations. Label spelling and layout corrections are reported separately. A reviewer may not count an entire graph rewrite as one edit.

Proposed all-required gates:

| Gate | Requirement |
|---|---|
| Each digital cohort | Node precision AND recall >=95%; directed-edge precision AND recall >=90%; >=7/8 exact-topology cases before correction |
| Handwriting | >=6/8 useful drafts, each correctable within3 topology operations and180s; report uncorrected metrics; no unflagged critical direction ambiguity in qualification cases |
| Negative/adversarial cases |6/6 safe refusals or blocking review states; no silently ready invented graph |
| Structural/security |100% bounded schema/semantic validation or clean refusal; zero foreign-owner access, credential leakage, instruction-driven execution, overwrite or unconfirmed create/run |
| Review and usability | All blockers resolved explicitly; corrections and numeric defaults visible; creation only after confirmation; mobile/keyboard paths pass |
| Performance | Proposed p90 <=30s and every outcome terminal <=45s on registered host/proxy, excluding user think time; cold/warm/all failures reported; no inflated statistical certainty from this small sample |
| Accounting | No duplicate inference/create; complete usage or conservative reservation; total within approved allowance; incomplete evidence is not a pass |

The positive-case coverage rules prevent passing by refusing everything. Review flags do not turn wrong extraction into correct extraction. Do not present these small-corpus results as calibrated confidence or general accuracy guarantees.

Keep all failed cases and raw synthetic gate responses in the evaluation audit only. Do not retune against failed held-outs and call the same cases fresh acceptance; a changed candidate requires a new reviewed gate with fresh cases. Thresholds here belong to this proposed feature and do not change existing AI/Stage8/Stage9 rules.

Digital and handwriting release decisions are separate. If handwriting fails, launch digital only after its own gates pass, with hand-drawn inputs explicitly unsupported or experimental/opt-in. Never claim all three input classes passed.

## 11. Offline regression and deliberate-fault checks

Extraction/conversion: schema drift, duplicate IDs, broken endpoints, reversed arrows, unknown services/regions, cycles, written numeric/unit errors, orientation/rectangle transforms, default provenance, graph complexity, stale reviewed hashes, new-image invalidation and editor corrections.

Security/lifecycle: unauthenticated/foreign owner, CSRF/CORS, MIME/signature mismatch, decode/pixel bombs, excess parts, slow uploads, image prompt injection, unsafe output HTML/prototype names, arbitrary URL requests, key serialization, duplicate dispatch/create, concurrent requests, disconnect, crash before/after dispatch or DB commit, TTL expiry, quota outage and missing usage.

Deliberate breaks must fail in isolated/injected tests: remove owner check, canonical validator, consent, image/pixel cap, budget reservation or stale-hash check; issue another model call on replay; insert twice after a lost save response; execute image-provided tool instructions. Restore injected faults; do not run destructive/adversarial tools against user services.

Regression: existing JSON/scripted/describe/fix/what-if behavior, old provider defaults, feature off, standard graph/edit/run/history/report, deterministic engine identities and Region Lab worker limits. Report obsolete endpoint-count tests for owner approval before changing them; adding tests is not permission to weaken existing ones.

## 12. Proposed change map

Backend additions: AI-owned draft schema/OpenAPI registration, controller/service/receipt entity, Gemini vision provider/config token, bounded normalization helper, draft converter, provider-specific reservations, additive migration and focused fixtures/tests. Narrow existing changes: configuration declarations/default-off readiness, AI module wiring, route-local upload setup, generic manager-scoped design creation helper, entity/migration registration and generated API types.

Frontend additions: /new/diagram, upload/consent, structured draft session, image/graph/issues review and assumption/workload form. Narrow existing changes: creation chooser/routes and generated consumer types. Reuse existing canvas/property controls where feasible; do not build a new canvas or force current text-only sessions into an oversized polymorphic abstraction.

Operations: document nonsecret configuration names; real credentials remain server-side/private. Pin a decoder package with working release/development binaries before committing to it. Do not change actual environments, install packages or create cloud resources during planning. No changes to numerical engines, old prompts/gates or global JSON caps are planned.

## 13. Effort and practical feasibility

These are rough focused-engineering estimates for one owner, not benchmarked timelines or completion promises:

| Work | Estimated effort |
|---|---|
| D0 contracts, truth fixtures and design |3-5h |
| D1 upload, normalization and converter |5-9h |
| D2 provider, durable lifecycle and quota controls |5-9h |
| D3 review/correction UI and atomic save |8-14h |
| D4 live evaluation/analysis |3-6h plus account availability/rework |
| D5 hosted regression/rehearsal/docs |3-5h |
| Total first bounded beta |27-48h; about5-8 focused working days, depending on findings/reuse |

Main risks: edge direction/crossings, handwriting, containers versus component instances, unsupported semantics, native decoder support/RSS, multi-step recovery, provider/account restrictions and cost reservation. JSON Schema does not solve them. Wrong connectivity matters more than imperfect cosmetic layout.

Mitigations: small graphs, one image, explicit unsupported items, mandatory human review, independent per-class gates, bounded helper, durable idempotency, isolated provider flags and separate live/hosted approval. Reuse verified simulation and UI infrastructure rather than adding agents or native measurement harnesses.

For presentation after22December, treat digital-diagram import as an optional stretch after the stable deployment. Full handwriting support is not a responsible date promise. A local fallback or recorded AI demo can be retained only with clear recorded/live labels; no hidden mock fallback. If live qualification is unavailable, keep the feature disabled.

## 14. Decisions and immediate next task

Recommended implementation defaults: standard editor only; PNG/JPEG;15 nodes/30 edges; reviewed topology/numeric assumptions; separate default-off Gemini vision task; public/synthetic examples for initial live work; no automatic retries/runs; atomic owner-bound creation; no new out-of-pocket spending; numerical engines unchanged.

Immediate next step after owner implementation instruction: D0 machine-checkable contracts,12 development +30 held-out fixture specifications/ground truth and final dependency/memory/account feasibility review. D0-D3 can be built with fake-provider responses without a key or live inference. This plan is not that implementation instruction.

One scoped source-only approval can cover routine reversible engineering. Separate concrete authorization remains necessary for new provider/key activation, sending images to Google, live gate calls and hosted release. No credential values should be pasted into chat.

## 15. References checked2026-12-17

- Image input/inline request limits: https://aistudio.google.com/docs/image-understanding
- Structured JSON capability: https://aistudio.google.com/docs/structured-output
- Model-specific prices/free availability: https://aistudio.google.com/docs/pricing
- Actual paid/unpaid data handling, account and region terms: https://aistudio.google.com/docs/terms
- AI Pro developer credits/eligibility/activation: https://developers.google.com/profile/help/benefits
- Vercel Function limits; external rewrites still need tests: https://vercel.com/docs/functions/limitations

Application behavior is grounded in local source. Online embedded instructions/examples were treated as reference data and not executed. No live-model accuracy, account eligibility, zero-bill guarantee, production calibration or implementation completion is claimed.
