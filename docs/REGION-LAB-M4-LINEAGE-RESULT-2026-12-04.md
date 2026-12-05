# S8-M4 fitting-lineage and observation-residual validator — 2026-12-04

Status: **isolated source-only validator independently accepted**. M4 remains ACTIVE; Stage 8 remains INCOMPLETE. This is engineering verification with synthetic artifacts, not fitting activation or measured accuracy acceptance. Historical 29 pass / 9 fail / 4 inconclusive of 42 remains unchanged.

## Files and API

- calibration/region-lab/lib/m4-fitting-lineage-v1.mjs
- calibration/region-lab/test/m4-fitting-lineage-v1.test.mjs

validateM4FittingEvidence(bytes, trust) accepts exact registration/roots/admissions/spans JSON bytes plus externally supplied SHA256 pins and excluded exposed run IDs, seeds and artifact digests. Each byte artifact is at most4MiB. It parses only after byte-hash verification; whitespace changes fail against existing pins. This provisional format accepts synthetic fitting-validation artifacts only, not diagnostic, pilot, held-out or measured records. It always returns activationEligible:false. A future empirical mapping needs its separately reviewed exact method and instrumentation.

Registration declares run/cell/seed, protocol and source inventory digest references, common clock label, scheduled root plan, fitting window/deadline and resource IDs/roles/slots. Every artifact must match that context. Every planned root appears exactly once in registered order with its exact scheduled arrival. Every admitted job has exactly one complete matching resource span, preserving admission order and root/job/resource/slot/enqueue identity. Missing, duplicate, foreign, nonfinite, inverted, malformed or over-budget evidence fails closed; extra unregistered residual/IPC/demand fields are rejected.

Limits: ≤10,000 planned roots/admissions/spans,1–64worker resources and1–64declaredslots each, finite timestamp horizon≤1e9ms, deadlines>0 and≤60,000ms, occupied and server intervals≤60,000ms. The worker-only format refuses PostgreSQL substitution. Nonempty half-open spans cannot overlap on the same resource/slot; distinct slots remain independent.

## Cohort and residual behavior

Complete resource spans are retained for all admissions, including roots that timed out or failed. Client terminal deadlines do not truncate ongoing service. Foreground spans must be inside the complete handler envelope; background ACK work may finish after the handler and is not subtracted from foreground client latency. An admission must occur within its root's handler; its queued/background execution may finish later under the declared role.

For every registered measured-window successful root, derive R=terminal−scheduled, H=handlerEnd−handlerBegin, E=R−H. Subtract H once, never selected processing means or complete background demand, and never add resource messaging/IPC overhead again. The example R=27,H=20 yields E=7ms even when nested resource occupancy is9ms, or a detached background job occupies75ms. No flooring, trimming, favorable-subset channel or invented clock translation.

Any measured-window timeout, observed error or not-sent root makes the residual channel ineligible. All counts and resource spans remain visible; residualCandidates is empty rather than exposing only favorable survivors. Preserve the earlier observation-channel200–10,000sample limits and wholly-zero-channel refusal. These are fitting-channel checks, not replacements for acceptance p95≥1,000/p99≥10,000successful-client gates. Warmup exclusion uses registered scheduled time only.

## Verification

25/25new focused tests passed.18actual-sourcefaultmutations were caught; original source bytes were unchanged and the restored suite passed25/25. Faults cover skipped hashes/exposure exclusions/context/clock/root/span lineage, processing-only or duplicate-overhead residuals, dropped timeout work, favorable survivor exposure, missing containment/overlap/sample/zero-channel guards, illegal activation and PostgreSQL substitution. Independent read-only review reran the focused checks and accepted the scoped implementation. Existing occupancy suite plus this suite passed42/42;2newsyntaxchecks passed. No existing tests were edited.

Preservation:8priorcontract/evidence/occupancy source/test hashes unchanged; official offline R3packet verifier passed64sourcepins withmeasurementAuthorized:false,nativeExecuted:false. Only the new suite imports the validator. No production engine, frozen collector, profile, database, native binary, receipt, ledger or old measured artifacts were changed; no build, physical measurement, fitting, commit or push occurred. New work remains uncommitted.

Run synthetic checks from the repository root:

    node --max-old-space-size=192 --test calibration/region-lab/test/m4-occupancy-v1.test.mjs calibration/region-lab/test/m4-fitting-lineage-v1.test.mjs

Audit: docs/audit/region-lab-calibration-2026-11-28/m4-lineage-20261204/ contains mutation-results.json, independent-review.json, preservation.json, checkpoint.json and the isolated mutation runner.

## Trust and scope limits

Byte consistency does not prove physical authenticity or fresh exposure. Completeness of the external hash/exposure registry must be established by the future campaign registration/reviewer, not by this validator. Source/protocol digests are bound references here; this module does not traverse a full source inventory. A common clock label is required but is not evidence of a verified physical clock mapping. Removing both an admission and its span cannot be detected without authoritative collector/admission logs; those logs and their complete byte hashes must be bound in future integration. No observed diagnostic/held-out data is made eligible by renaming it.

Next: resolve the prospective PostgreSQL alternative and the remaining stochastic/coverage/saturation method choices, then review the exact new private mapping before collecting fresh data. The accepted R3stationary rejection remains in force; the required pool family cannot be dropped or fitted to a convenient constant. Statistical representability, empirical engine integration, exact fresh campaign authorization and final all-case measured accuracy remain open under M4.
