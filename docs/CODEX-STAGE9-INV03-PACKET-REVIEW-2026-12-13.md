# INV-03 exact inactive packet review — 2026-12-13

Verdict: **CHANGES_REQUIRED — 4 P1 findings and 1 P2 finding.** Do not activate the receipt or request execution authorization for this packet.

Reviewed packet SHA-256: fe054bfe0eb8b92adf476073f4b41ba670dbc3de437eec3f959aaf82da474da5. All 461 pins and four baseline protocol hashes verify unchanged. No implementation/test correction, receipt activation, Docker/PG/Redis/native workload, preflight, qualification attempt, commit or push occurred. Solo review; no subagents. Existing 20 readiness tests still pass, demonstrating their coverage is insufficient for these launcher/workflow conditions. This supersedes the earlier readiness implication; source-prepared did not establish execution readiness.

## R1 — P1: Redis empty argument is discarded

Run-M6BackendAndContainment.ps1:44,101. Quote-Argument returns an empty string without quotes; joining produces redis-server --save  --appendonly no. The required empty save value is omitted from the native command line. The frozen Redis startup configuration is therefore not preserved, and INV-03 can stop before any backend workflow checks. Confirmed by evaluating the exact function under Windows PowerShell 5.1.26100.10248 without launching Redis or Docker. Fix empty-argument serialization and add round-trip argv tests for empty strings, spaces, quotes and trailing slashes.

## R2 — P1: expired execution budget prevents failure cleanup

Run-M6BackendAndContainment.ps1:42–54,135–140. cleanupMode is only assigned false; the finally block neither enables it nor establishes the promised fresh bounded cleanup cutoff. Consequently a slow inspect/rm client in teardown uses the already-expired execution deadline. An injected process whose wait lasts beyond one polling interval is killed even when a simulated cleanup deadline is still in the future. Owned containers may remain live. Enable failure cleanup with its own fixed bound and test expired-budget/slow-I/O paths, while preserving the original workload cutoff and surfacing any unresolved resource.

## R3 — P1: PowerShell 5.1 JSON encoding breaks database restart handshakes

Run-M6BackendAndContainment.ps1:72,83,90 and region-lab-s9-m6.e2e-spec.ts:917–918,937–938. Save-Json uses Set-Content -Encoding UTF8; Windows PowerShell 5.1 prepends EF BB BF. Both Node handshake readers call JSON.parse directly on the decoded text and reject that marker. Their catch returns null, so the stopped signal is never acknowledged and the restart exercise times out. Exact writer output reproduced and rejected offline. Use explicit interoperable encoding or a shared BOM-aware bounded reader and cover both handshake payloads. Initial PowerShell 7 probe produced no BOM and was preserved separately; the explicit 5.1 rerun is the target evidence.

## R4 — P1: comparison test requires the wrong contract

region-lab-s9-m6.e2e-spec.ts:428,448; region-results.service.ts:332–369. The test disables DNS for revision 3, compares it to DNS-enabled revision 2, then expects comparable=true. Executing the unchanged foundation/compare methods with both real admitted fixture snapshots returns comparable=false, reasons=[extensions], policyExperimentDelta.allowed=true. The comparison numerical deltas correctly remain null. This guarantees the assertion stops Phase A once reached. Correct the task-owned assertion to verify the declared allowed policy experiment and add a separate identical-foundation comparable=true case. Do not change production semantics to satisfy the wrong test. AGENTS.md requires reporting obsolete/wrong assertions before changing them; this review reports it and does not edit it.

## R5 — P2: ambiguous Docker create loses resource ownership accounting

Run-M6BackendAndContainment.ps1:64–71,137–139. The owned map is populated only after the client successfully returns a full container ID. If the daemon creates the uniquely labelled container but the CLI times out/disconnects before that response, the map stays empty. Teardown only checks mapped entries and reports its map count, so it can miss a stopped container created by this invocation and incorrectly imply zero owned resources. An injected daemon-commit/client-failure counterexample confirms zero tracked IDs. Record intended identity before creation, reconcile ambiguous responses by exact intended name plus unique nonce/label and immutable ID, and verify daemon-side absence. Never remove a pre-existing or label-mismatched container; unknown state must remain incomplete.

## Evidence and disposition

Audit: docs/audit/s9-m6-inv03-packet-review-20261213/

- launcher-offline-probes.ps1, launcher-probes.json: exact function/AST checks on Windows PowerShell 5.1.
- db-stopped-reproducer.json: real 5.1-encoded output from inert Save-Json function only.
- comparison-and-json-probes.cjs, counterexamples.json: actual source comparison methods, actual frozen fixture admission and BOM counterexample; synthetic metric rows, no simulation.
- cleanup-offline-probes.ps1, cleanup-probes.json: exact launcher functions with injected process/daemon fakes; no real clients or containers.
- baseline-checks.json, review-summary.json: unchanged pins, current green-but-insufficient suite and blocked disposition.

Next: correct R1–R5, add behavior-level regressions, preserve this packet/evidence, prepare a fresh inactive version and re-review it before separate execution authorization. Receipt remains inactive; attempt/run absent. M4-G2/M6 stay OPEN; Stage 8 COMPLETE; Stage 9 INCOMPLETE. Three planned physical invocations remain INV-03/04/05 plus MAN-01, with no guarantee of first-attempt success. Review artifacts/shared documentation remain uncommitted.
