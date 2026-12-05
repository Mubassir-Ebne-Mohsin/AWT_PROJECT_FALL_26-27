# M3 source-only integration checkpoint — 2026-12-03

S8-M3 source engineering is implemented and frozen. **S8-M3 remains ACTIVE; Stage 8 remains INCOMPLETE.** The owner approved source-only integration, not physical execution. S8-M0–M2 remain complete and S8-M4 waits for M3.

## Implementation

Thirteen additive M3 files provide the R2 coordinator, worker proxy, worker entrypoints, collector, binding, campaign, offline verifier, CLI and regression tests. Frozen LP1/V8 sources and native binaries were reused by identity, without editing or rebuilding them.

The runtime uses one parent-owned V5 broker per session; worker threads communicate through bounded MessageChannel RPC. Query scope/role/generation ownership is registered before resume. Broker proof timestamps are translated explicitly between monotonic clock origins. The collector preserves schedule/send/deadline chronology, resource subphases and strict AC Online checks. Cleanup joins are coalesced under one immutable cutoff and retain unresolved endpoint debt. Campaign awaits are watchdog-bounded; executed raw evidence survives later source-check failures. Offline verification rejects hash tampering, cross-run or inventory substitution, contradictory preflight copies and promotion of synthetic results into physical evidence.

Physical execution remains closed: registration is pending, the physical packet and receipt do not exist, and the real R2 consumption ledger is absent. A CLI refusal check returned exit 2 with M3_PHYSICAL_REGISTRATION_PENDING before native startup.

## Freeze and verification

- Engineering manifest: calibration/region-lab/timing-r2-m3-engineering.v1.proposed.json
- Manifest SHA256: 55b98148e9aeb6d68a7929ac896903534e71afbbf4753a613d89978c77a368fc
- Complete 59-pin inventory SHA256: 9d4aaf3dd4a73da61863a29487471d14d4d01ae19961dd1ede44bf435f683218
- Main verification: **24/24 regression groups, 17/17 assertion mutations, 13/13 syntax checks**, plus engineering CLI verification and physical-mode refusal.
- Tests use fake broker transports, virtual clocks, MessageChannel and disposable filesystem fixtures. Their nine-cell synthetic campaign is not a physical timing screen or calibration evidence.
- Preservation checks: 49 LP1 source pins, 40 V8 source pins, four prior binaries, two V8 binaries, two consumed receipts, seven M2 run artifacts and five LP1 evidence files. LP1 manifest identity was separately reconfirmed during handoff.

Independent source review and narrow correction reviews found and resolved eleven gaps; the initial review snapshot and findings remain saved. The reviewer independently ran selected regressions, not the entire final suite. The final main verification and mutation results are separately attributed. See the independent decision and failure-and-correction-history.json in the audit directory; no failed physical evidence was replaced.

The engineering manifest is non-executable and its review field deliberately points to the later external decision. Do not rewrite this frozen manifest to update status. Audit scripts preserve the verification procedure; their exclusive writes make rerunning them in the same evidence directory inappropriate.

## Limits and next steps

No native helper/broker execution, compilation, physical preflight, measurement, receipt activation, real ledger consumption, simulator numerical change, commit or push occurred during this integration. Frozen pre-activation tests containing receipt-absence assertions were preserved rather than rewritten or presented as a fresh full-baseline run.

Next: prepare and independently review the exact physical runtime/source/binary packet against this engineering freeze, then request separate owner authorization. Only thereafter can the nine-cell timing screen run. M3 also needs the separately reviewed/authorized bounded 18-cell resource diagnostic and evidence acceptance. M4 requires evidence-backed model corrections and a fresh approved fitting/held-out accuracy campaign. Latest full accuracy remains **29 passed, 9 failed, 4 inconclusive of 42**.

All current M3 source files, pending registration, engineering manifest, audit evidence, this report and shared status updates are **uncommitted**. Other dirty working-tree files were preserved.
