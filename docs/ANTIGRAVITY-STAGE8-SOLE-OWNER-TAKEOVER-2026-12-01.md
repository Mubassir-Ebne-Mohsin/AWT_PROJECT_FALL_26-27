# Stage8 takeover: Antigravity sole implementation owner

## Authority and coordination

2026-12-01. Owner explicitly approved: "one implementation owner—Antigravity—with checkpoint reviews by me". Antigravity now owns the remaining Stage8 implementation; Codex owns evidence-backed checkpoint review and coordination only. This supersedes earlier handoffs naming Codex as the next implementation owner, including the latest re-review's suggested Codex fix. Historical documents remain intact.

Assigned, awaiting Antigravity pickup. Codex has not contacted or started an external agent. Read AGENTS.md, current PROJECT-STATE/HANDOFF and this entire handoff. Mark your own claim Active on pickup. Work sequentially and conserve usage: one substantive task/checkpoint at a time; repeat checks only for relevant changes/failures. Codex will not concurrently edit implementation files. Exclusive Antigravity audit folders and versioned candidates prevent collisions; reread shared status before updating it.

## Immediate first task: re-review Finding R1

Read docs/ANTIGRAVITY-V4-CORRECTION-REREVIEW.md, SHA256 5ce4d1908ac711eee66240c6a017a59d34a39542a0141a775a4c278513335b7a, and its exclusive reproductions under docs/audit/antigravity-v4-correction-rereview-20261201/. Antigravity's report confirms102 synthetic tests pass and previous findings1,2,3,5,6 are corrected, but reports a narrow P1 on duplicate-scope rollback. Codex has read this new finding but has not independently replayed or fixed it.

Current onRollback unregisters by scopeId plus proof without binding the proof to the currently stored container identity. Rejected new job-2 can therefore remove a still-live old job-1 registration sharing that scope. Fix BOTH parent-vs-parent and worker-vs-parent paths. Check matching existing.containerId, existing.pid and rolled-back identity/proof before unregistering; reject resource duplicate coordinator scopes before launching. Preserve the old live registration until that same job is itself verified exited. Do not merely clear counters or weaken proof requirements.

Add NEW focused regressions for both collision cases and a deliberate identity-guard mutation. Preserve the current reviewed source snapshots, all existing assertions, frozen broker source/executable/provenance and prior audits. Run fresh verification appropriate to this fix, retain failures and return a stable checkpoint with exact hashes, call-order evidence and remaining limitations to Codex. Minor NaN-deadline/port-closure notes in the re-review should be assessed honestly; do not silently widen the task or claim them fixed without tests.

## Remaining sequence and required review checkpoints

1. **Integration correction checkpoint:** R1 fix, focused regressions/faults, relevant full verification, preservation checks and current source inventory. Return for Codex review before final measurement registration.
2. **Timing-screen package checkpoint:** Resolve review findings; freeze final runtime/source/binary/plan provenance and exact prospective method. Refresh the old provisional draft in a NEW version. Submit a concrete exact measurement package for review and owner approval; do not treat this takeover as measurement permission.
3. **Nine-cell timing screen:** Execute only after explicit separate owner authorization and unchanged resource/power gates. Preserve authoritative single-attempt semantics and all failed/unexecuted/partial evidence. Return results for review. A failed/inconclusive screen requires an honest next method decision, never gate relaxation.
4. **Corrected PostgreSQL diagnostic engineering:** Use docs/REGION-LAB-POSTGRES-CORRECTION-AUDIT-2026-12-01.md. Implement a new prospective version with corrected event/timestamp identity, bounded monotonic scheduling/cleanup, proper physical wiring/isolation and provenance. The old correction candidates are synthetic-only. Return the exact method/check evidence for review and approvals.
5. **Fresh18-cell PostgreSQL diagnostic:** Only after exact separate measurement authorization and prerequisites. Old pg-stability-20261129-ready attempt is consumed by its authoritative ledger despite the receipt's stale false flag. Never reset/reuse that attempt or repair old data. Diagnostic findings do not themselves authorize fitting.
6. **Model corrections:** Resolve and physically verify worker CPU occupancy and PostgreSQL service-time representation; cache/routing/deadline/cohort discrepancies; insufficient successful latency samples and uncertain saturation brackets. Use separately reviewed prospective methods/data, preserving failed evidence. Return evidence at each material model-method checkpoint.
7. **Fresh full acceptance package:** Freeze corrected model and separately registered fitting/held-out data, thresholds, runtime/source pins and method before a new campaign. Obtain exact owner approval of the final protocol and separate execution authorization.
8. **Final measured acceptance and closure:** Pass every required operational and numerical gate, retain all case results, verify artifacts and update the living report/status. Codex reviews the final evidence. Only then may Stage8 be marked complete. If blocked/failed/inconclusive, report precisely; completion is not guaranteed by assigning ownership.

## Standing constraints

- Takeover authorizes remaining Stage8 engineering within approved scope, not new model/provider spending, production deployment, physical campaigns or methodology approval by inference. Material protocol/method changes require prospective versioning and exact owner approval; measurements require their own explicit authorization. Existing thresholds remain unchanged.
- Never read/print/copy .env values, change protected m2-profile-source.json, weaken/delete tests, alter historical evidence or silently rebuild frozen binaries. New source/binary changes require new provenance and explicit applicable review. Obsolete existing assertions remain subject to AGENTS.md's approval rule.
- No push/merge/deploy/paid service/model download without explicit owner permission. No owner database resets, unrelated process shutdown, listener termination or use of development services as fixtures. Use labelled disposable resources only within separately approved measured scope.
- Stage9 hosting, drag-and-drop feature expansion and unrelated UI work are outside this takeover.
- A synthetic pass is engineering evidence only. Latest full reported accuracy result remains29 passed,9 failed,4 inconclusive of42. Do not overwrite it with a synthetic success claim.
- Current timing receipt remains deferred/zero attempts/unconsumed. No authorization is changed by this document.

## Per-checkpoint handoff to Codex

Provide exact HEAD/dirty scope, changed file paths and hashes, baseline/protocol/receipt references, tests/fault evidence and retained failures, physical-versus-synthetic execution labels, cleanup/resource validity, current verdict and next proposed task. Save under a fresh exclusive audit directory; list uncommitted work; update PROJECT-STATE/HANDOFF/progress report and release the checkpoint claim. Codex reviews outputs and does not become a concurrent implementation owner.

## Useful current pointers

- docs/REGION-LAB-V4-INTEGRATION-CORRECTION-HANDOFF.md and its ready.json/audit: previous102-test checkpoint, superseded as approval-ready by R1 finding.
- docs/CODEX-V4-CORRECTION-SELF-REVIEW-2026-12-01.md: explicitly author self-review, not independent acceptance; superseded by the later independent blocker.
- docs/REGION-LAB-TIMING-R1-MEASUREMENT-DRAFT-2026-12-01.md: historical non-executable preparation draft with provisional pins.
- docs/REGION-LAB-POSTGRES-CORRECTION-AUDIT-2026-12-01.md: completed read-only PG audit and prospective correction checklist.
- docs/REGION-LAB-TIMING-R1-V4-INTEGRATION.md and older native broker guides: preserved engineering history, not a claim of integrated physical timing success.

No implementation edits, measurements, receipts changed, commit or push performed during this ownership transfer. Stage8 incomplete.
