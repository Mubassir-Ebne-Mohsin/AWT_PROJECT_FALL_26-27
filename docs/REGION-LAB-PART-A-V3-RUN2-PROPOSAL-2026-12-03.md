# Part A v3 run2 — fresh diagnostic proposal

2026-12-03 (Asia/Dhaka). **PROPOSED, NOT AUTHORIZED, NOT EXECUTED. S8-M1 ACTIVE.** This is a separate candidate observation, not an automatic retry. The previous receipt and run marker remain consumed and preserved. No change to the existing 36 pinned source files, frozen helper/broker or numerical gates.

Packet: calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3-run2.proposed.json; SHA256 **307193ef99b388708b6da59b7545986410f3a462ae0b6ae5ff14f99f49e7e6f7**. Source inventory unchanged: **7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234**.

## Scope and environment

Same Phase-1-only real helper diagnostic: at most 30 anchored one-second samples,60-second phase watchdog,5000 ms sample and immutable cleanup bounds,1 MiB capture,2048 MiB preflight /1536 MiB in-run RAM,at least4 CPUs and strict AC Online. Same stop-on-initial-verify/fault/host/capture conditions. No phases2/3,Stage C,Part B drain,automatic retry,rebuild,gates relaxed or old marker reset. Raw timings remain diagnostic,not performance acceptance.

Previous run completed28 valid launched samples,then record28 failed RAM before launch. No original forced-cleanup recurrence was observed; cause remains unknown. The current restarted host has957 MiB available with apps open and is NOT eligible. New observation needs readiness evidence from a quiet Windows x64 environment before scheduling. Advisory3072 MiB headroom is a planning recommendation,not a substituted registered threshold. Do not start the old launcher or a new physical run to obtain that readiness evidence. A read-only RAM observation before the diagnostic is sufficient; do not run it concurrently with the diagnostic. No owner apps/services may be stopped automatically.

## Fresh namespaces and preservation

- Future receipt (absent): calibration/region-lab/approval.timing-feasibility-r2-v7-diag-part-a-run2.json.
- Future exclusive output (absent): docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-physical-20261203.
- Future one-shot marker: docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-physical-20261203/diagnostic-execution-started.json.
- Packet authorization remains executable false,diagnosticExecutionAuthorized false,attemptsAuthorized0. Its required-receipt schema describes a FUTURE one-attempt receipt; it is not an active authorization.
- priorConsumedDiagnostic.filesMustRemainUnchanged pins the prior packet,activated diagnostic receipt,four raw artifacts,wrapper manifest and physical-result review. Check these pins before any future activation/execution. The existing diagnostic verifier enforces its original V7-preservation pins; the new prior-diagnostic sidecar pins must also be enforced by the future authorization/launcher verifier. No launcher is approved or created by this proposal.

Changes from the accepted-v3 source checkpoint are confined to proposal identity/date,companion guide,exact command,new receipt/output/marker names and additive consumed-evidence/readiness metadata. Runtime format remains the supported v3 format; full closure and numerical contract are byte-value-equivalent. No existing tests are edited. Source-only verification uses disposable in-memory receipt overrides without writing any active receipt or calling a native entry point.

## Review and authorization path

Verify the exact new packet,source closure,numerical equivalence,prior evidence hashes,fresh paths and missing-receipt refusal. Once environment readiness is demonstrated,return the exact reviewed candidate for separate explicit owner authorization. Only then prepare/activate its distinct one-attempt receipt and reviewed standalone launcher. User's instruction to proceed with preparation is not physical-run authorization. Do not inherit approval from the consumed v3 run.

The unchanged classifier will conservatively mark host-rejected records missing identity/cleanup telemetry. This proposal does not fix or relax that behavior; another host-stop stays invalid/incomplete.30 clean queries stay inconclusive for the original cause. No guaranteed recurrence or milestone completion is promised.

Shared state: M1 ACTIVE;M2-M4 waiting;Stage8 incomplete. Full reported simulator accuracy29 passed,9 failed,4 inconclusive of42 is unchanged. No active run2 receipt/output,physical execution,source mutation,rebuild,commit or push. Proposal and evidence uncommitted.

## Completed source-only verification

Verifier: docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-proposal-20261203/verify-proposal.mjs. Audit: docs/audit/region-lab-calibration-2026-11-28/part-a-v3-run2-proposal-20261203/source-verification.json. In-memory positive candidate verified by unchanged runtime verifier; all36 source pins and2 frozen binaries match; numerical contract and strict behavior unchanged;8 consumed prior files pinned and checked. Ten negative checks caught: lowered preflight RAM, lowered during RAM, phases2/3 enabled, source tamper, consumed-receipt reuse, already-used new marker, unauthorized receipt, prior-evidence tamper, reused output namespace and missing live receipt. No native code ran and no live receipt/output was created. This author-side verification is not independent physical acceptance or owner execution approval.
