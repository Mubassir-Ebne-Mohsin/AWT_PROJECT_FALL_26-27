# Stage 9 M4 — exact V11 package source review

2026-12-12 (Asia/Dhaka). **CHANGES_REQUIRED — one P1 and one P2 finding.** Solo author review; no independent-review claim. Do not activate or execute this V11 packet.

Packet: 2460bfd70fe5cc165ff7b1b4a9dd10f120d5a2f08a754fc0f55de9694f302f06. Activation plan: 50b0322703d01c812cdded6a434c1054c50d9ac599837282cf8eeaca2cbbce61. All 162 source/package pins, 13 previous preparation-artifact hashes and 19 screen2 historical hashes remain unchanged. The active V11 receipt, run directory and manual invocation marker remain absent. No attempt consumed.

## R1 — P1: parent clock samples are not anchored to the raw exchange

Location: calibration/region-lab/stage9-qualification/workload-evaluation-v11.mjs:24–26. Replay matches each stored native timestamp and probe ID, then derives a mapping from the stored parent send/receive values. It does not bind those values to the corresponding captured clock-write/read arrival times or verify that the resulting mapping covers the actual recorded exchanges and consumers.

Counterexample: start with the passing injected healthy-case capture. Add 10,000 ms to every stored clock sample sendParentMs and recvParentMs and recompute session.mapping from those altered samples. Leave every raw input/output frame and its parent timestamp unchanged. replayWorkloadCaptureV11 returns rawReplay:true and evaluateWorkloadCellV11 still reports sourceChecksPass:true. This accepts a claimed clock calibration whose parent observations contradict the actual exchange. The reproduced mode remains INJECTED_TEST_NOT_PHYSICAL; no injected record is claimed as physical evidence.

Correction requirement: derive/validate parent probe bounds from each matching raw exchange, reject out-of-window/future/stale parent samples, and verify the mapping and its RPC/arm-cutoff consumers against those observed bounds. Register any required observation tolerance prospectively; do not widen timing gates to admit contradictory samples. Add positive and negative tests that shift parent send/receive times and recompute the summary without altering raw events.

## R2 — P2: case summary identity/profile can contradict its raw capture

Locations: workload-evaluation-v11.mjs:8 and :51; workload-campaign-v11.mjs:46. The raw frames are correctly compared to the supplied profile, but the result context and result profileSha256 are never required to equal that profile. The journal verifier compares the journal context to the same unchecked result context.

Counterexample: keep the passing injected healthy-case raw capture and supplied profile unchanged. Replace only result.context with {runId:"wrong-case",nonce:"00000000000000000000000000000000"} and result.profileSha256 with 64 zeroes. Both raw replay and cell evaluation still accept. This is an inconsistent metadata/lineage acceptance, not a demonstrated escape from authentication or proof that a fabricated full physical run is accepted.

Correction requirement: bind result runId, nonce and profileSha256 to the canonical supplied profile, then bind all case/journal/intent identities to that same source. Add separate run-ID, nonce and profile-hash negative tests alongside valid captured cases.

## Evidence and scope

Reran the two V11 test files: 34/34 pass. Passing tests do not cover the two demonstrated counterexamples. The previous 206-check combined suite, 131 syntax checks and eight fault results are preserved and hash-verified; they were not relabelled as fresh broader results or repeated unnecessarily. Probe baseline and both counterexamples reproduce in the audit script, using only the injected clock/reference wire fixture.

Reproduce from repository root: node docs/audit/region-lab-stage9-m4-workload-review-20261212/reproduce-findings.mjs. The script asserts the current vulnerable behavior and will require replacement by rejection regressions when corrected; it does not modify implementation, existing tests, receipts or run data.

No source/test edits, native compilation/loading/execution, real Workers/listeners/helpers, host preflight, receipt activation, physical campaign, commit, push, subagents or user app/service operations occurred. Review artifacts and shared-document updates are UNCOMMITTED; review claim released.

Next: correct R1/R2 with rejection regressions, preserve this reviewed packet/evidence, prepare fresh corrected source/package pins, and verify the corrected package before requesting exact physical-run authorization. No execution authorization is requested while these findings remain open. M4 ACTIVE, M5 PARTIAL, M6–M7 PENDING; Stage 9 INCOMPLETE. Stage 8 controlled completion and acceptance:false/productionCalibrated:false are preserved.
