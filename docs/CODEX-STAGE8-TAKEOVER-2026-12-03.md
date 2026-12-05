# Codex Stage 8 implementation takeover

2026-12-03 (Asia/Dhaka). User instruction: "CODEX takeover from here". Codex now owns remaining Stage 8 implementation and evidence collection. This supersedes the prior Antigravity sole-implementation-owner arrangement for future work; historical ownership records and evidence stay intact. No concurrent Antigravity edits should be made to this scope. Future corrections implemented by Codex should receive an independent reviewer checkpoint before physical acceptance; an author self-check is not independent review.

## Current accepted checkpoint

S8-M1 ACTIVE. Part A v3 source review accepted in CODEX-R2-V7-DIAG-PART-A-V3-REVIEW-2026-12-03.md. Packet calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json; SHA256 0b9815a8bf457a52f51034ef95d0e0323668b49c801501be7e5f3e334c6ca11a. Inventory 7032d91ea5a02c4142cac2e66a981aede0fda4776ad6e617cfb95850c8df5234. Rechecked all 36 source pins and both frozen binaries; no changes. Prior review recorded 9 passing tests, 16 caught assertion mutations and six independent probes; these were not needlessly rerun for the ownership change.

## Concrete next step

Obtain separate explicit owner authorization to activate the distinct diagnostic receipt and run exactly one bounded Phase-1-only Part A v3 diagnostic. The takeover instruction changes implementation responsibility; it does not override the accepted packet's requirement for separate exact physical-run authorization. Draft: docs/audit/region-lab-calibration-2026-11-28/codex-stage8-takeover-20261203/diagnostic-receipt.inactive.proposed.json; diagnosticExecutionAuthorized false and attemptsAuthorized 0. It is not written to the active receipt path and cannot authorize execution.

Authorization, if granted, covers only receipt activation and one diagnostic session using existing frozen V7 binaries (up to 30 one-second samples, 60-second phase watchdog, existing 5000 ms sample/cleanup bounds, 1 MiB capture cap, strict AC Online, 2048 MiB preflight and 1536 MiB during execution, at least 4 logical CPUs). No rebuild, full Stage B phases 2/3, Stage C measurements, Part B drain, retry, gate relaxation, ledger reset, commit or push is included. Retain the packet's existing exclusive output directory and one-shot marker even though their names contain the earlier date.

Before activation/run, recheck source/binary pins, absent active receipt/run directory and host resources. Current read-only RAM observation 934 MiB is below 2048 MiB; no physical/native preflight was executed. Do not close owner apps/services or consume an attempt to work around resource shortage. Observe AC through the reviewed native path only once authorized. The diagnostic CLI writes its one-shot start marker before its own host check; a marked run cannot be silently retried even if host gates then fail.

Once authorized and host-eligible, activate the exact one-attempt receipt derived from the packet schema with the verified packet hash. Execute only:

    node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a.mjs --run-diagnostic calibration/region-lab/timing-feasibility-r2-stage-b-v7-diag-part-a-v3.proposed.json

Review saved raw initial verify/cleanup evidence before selecting any correction. A root-only snapshot does not establish spontaneous rundown; 30 non-recurrent samples are inconclusive. Any further physical observation needs its applicable bounded scope/authorization.

## Fixed sequence and current limits

- M0 complete historical baseline.
- M1 active: exact diagnostic authorization, physical diagnosis, evidence-justified correction and reviewed corrected native packet.
- M2 waiting: full isolated Stage B native validation.
- M3 waiting: physical integration, nine-cell timing screen and resource diagnostic.
- M4 waiting: model corrections, fresh fitting/held-out accuracy campaign and closure.

No new milestones or completion percentage. Latest full reported simulator accuracy remains 29 passed, 9 failed, 4 inconclusive of 42. Stage 8 incomplete. Takeover checks and inactive draft are in docs/audit/region-lab-calibration-2026-11-28/codex-stage8-takeover-20261203. Source/binaries/active receipts untouched; docs uncommitted. Claim released after preparing this handoff; next implementation scope will be claimed when authorized work resumes.
