# Region Lab V2 sealed capture/accounting join — 2026-12-06

M4 ACTIVE; Stage 8 INCOMPLETE. Solo implementation and self-review; no subagents or independent acceptance. Work remains uncommitted.

## Scope delivered

Added calibration/region-lab/lib/pgcpu1-coverage-capture-v2.mjs with a private policy/journal/catalog-bound capture receiver. It consumes canonical, sequenced TDH byte frames; retains defensive byte copies; validates metadata and typed properties through the existing V2 decoder; and joins every scoped root/descendant start and exit to the sealed graph. Preparation commands, root command hashes, parent birth epochs, raw QPC and uncertainty must match. Unknown identities, duplicate/missing records, substitutions and source loss refuse the join. Module/unload records are retained and must lie safely inside their process lifetime; this is not DLL-completeness certification.

Finalization binds the graph trace hash to the actual retained frame bytes and invokes the private V2 active-cap proof. Each Job requires exactly one matching raw immutable-limit history with exact policy/container, one set call, flag/cap values and before/accounting timestamps. Silence is never interpreted as a zero-violation proof. The final private accounting projection exposes the strict lifetime-total-below-immutable-cap result and its evidence hashes, with engineeringOnly=true, complete=false, nativePending=true and physicalQualified=false. It is a final metadata projection, not the V1 driver's live accounting DTO or an execution grant.

The 16 KiB frame, 8 MiB combined retained capture/seal budget and 8,192-record ceilings are enforced. Frames too large for this version are refused rather than silently chunked or truncated into success. Accepted bytes and in-budget seal inputs survive refusal. The first rejected frame is bounded by remaining capture capacity. Failure is sticky; no retry or reset API. This receiver owns no native handles/processes and cannot perform native cleanup.

## Verification

- Initial new suite: 25/25 passing. Self-review then added shared seal-budget/failure-retention, trace-hash and module-window regressions; final new suite 29/29.
- Related offline suite: 199/199 passing, zero skips/timeouts/cancellations. Includes prior 170 checks; existing tests were not edited.
- 12/12 syntax-valid behavioral source faults detected in isolated mirrors. Healthy mirror passed first; missing imports/syntax errors/timeouts do not count as detections.
- Four new JavaScript files pass syntax checks.
- Approved packet 5af3b8e3e4ac57a785b7bdd75b6af534ba5b94bb65facf5b48b3360a15a19947 remains exact. All 68 baseline plus 11 previous V2 source pins remain unchanged.
- Evidence: docs/audit/region-lab-calibration-2026-11-28/pgcpu1-coverage-capture-v2-20261206/ (combined-tests.log, faults/, source-inventory.json, summary.json).

## Explicit remaining boundary

No native host, TDH trace, process, PostgreSQL, SQL, compiler, physical preflight, fitting, receipt activation or measurement ran. No default factory/driver was switched. Actual Windows metadata/build/preparation command catalog, raw Job history emission, TDH frame emission and transport, genuine permit-bound provider/capture lifecycle, broker exit provenance, full DLL replay and emergency/safety cleanup remain to connect and qualify. A fabricated injected trace is not OS-origin evidence. The old V1 provider still refuses pending limit evidence. This checkpoint does not make the native execution package ready.

Next implement the native emitter and private lifecycle/provider integration against this sealed join, preserving the already-approved method and raw provenance. Then finish package/inventory/exposure review. Compilation/physical execution still require their separate exact authorization. Model corrections and fresh fitting/untouched held-out acceptance remain within M4; the full measured accuracy record is still 29 pass, 9 fail, 4 inconclusive of 42.

## Uncommitted files from this checkpoint

- calibration/region-lab/lib/pgcpu1-coverage-capture-v2.mjs
- calibration/region-lab/test/pgcpu1-coverage-capture-v2/fixture.mjs
- calibration/region-lab/test/pgcpu1-coverage-capture-v2/capture.test.mjs
- calibration/region-lab/tools/pgcpu1-coverage-capture-v2-faults.mjs
- This report, audit directory and four shared status documents.

All unrelated dirty files were preserved. No commit or push.
