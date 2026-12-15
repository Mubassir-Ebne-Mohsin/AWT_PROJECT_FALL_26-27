# Stage 9 M4 — connected workload collector and inactive V11 runtime/load proposal

2026-12-12, Asia/Dhaka. Status: **SOURCE_CONNECTED — INACTIVE_PACKAGE_PREPARED_FOR_REVIEW**. Solo author implementation/verification; no independent-review claim. M4 ACTIVE, M5 PARTIAL, M6–M7 PENDING; Stage 9 INCOMPLETE. Stage 8 controlled completion is preserved.

The V11 entry connects real loopback HTTP collection and bounded frozen-helper power collection to the existing verified held-Job wire ABI. A branded, consumed V11 owner receipt and per-cell intent are required before physical acquisition. No old V10 authority is reusable. Source-only preparation created no active receipt, invocation marker, attempt or run directory.

The parent supervises the real root through the native Job, verifies its PID/creation identity, serializes RPCs, polls actual process membership, captures raw child records and requires reader/process joins. It preserves the original absolute cleanup cutoff; forced Job cleanup is explicit. Missing root exit-code evidence is recorded as null with UNAVAILABLE_IN_VERIFIED_V8_ABI, never replaced by a successful code. Root PID/creation identity comes from the native held process; descendant-reported PIDs supplement rather than replace kernel Job counts.

HTTP uses an exclusive 127.0.0.1 ephemeral listener, 2,000 open-loop requests at 100 rps, at most 32 pending requests, 1,000 ms original scheduled deadlines, bounded bodies and tracked request/socket cleanup. Raw successes, errors, timeouts and unsent roots remain distinct. Warm starts, real services and model accuracy are not asserted by this screen. The power cell records 30 individual timed helper exits and joined streams. A/B both use identical held-Job containment and raw output; only B adds four HTTP event observer hooks. No real listener, Worker, native helper or Job was started during this implementation task.

Saved-run verification checks receipt/attempt/registration and per-cell intent lineage, artifact hashes, raw input/output frames, native profile/clock/sequence bindings, Job snapshots, child observation arrival times, data/DONE digests, durable journals, resource coverage and all three overhead pairs. Injected records cannot be relabelled physical. All 14 cells must pass; failure/incomplete evidence is retained, never averaged away or retried automatically.

## Exact inactive package

- Proposal: docs/audit/region-lab-stage9-m4-workload-20261212/runtime-qualification.proposed.json
- Packet SHA-256: 2460bfd70fe5cc165ff7b1b4a9dd10f120d5a2f08a754fc0f55de9694f302f06
- Activation plan: activation-plan.proposed.json; SHA-256: 50b0322703d01c812cdded6a434c1054c50d9ac599837282cf8eeaca2cbbce61
- Proposed qualification-rules SHA-256: 62f74fe282d6b135d5c004c6213149f058b51a83b0c4195ad2a627337b05659f
- Run: s9-m4-workload-v11-20261212-screen1
- Pins: 162; runtime import closure: 18 modules; child imports: 8. All 142 earlier pins and 19 screen2 review/raw artifact pins unchanged.
- Frozen native shim: e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f. Reused, not rebuilt.
- Maximum serial cell budget: 408,000 ms; campaign ceiling: 450,000 ms. Host requirements remain >= 2,048 MiB available RAM, >= 4 CPUs and sampled online AC. Generator lag: p99 <= 5 ms / maximum <= 50 ms. Power: 30 samples <= 1,200 ms each. Three overhead pairs: B−A p99 lag <= 2 ms and response p50 <= 1 ms. These broader rules remain proposed until explicitly approved with this packet.

| Order | Cell | Kind | Variant |
| --- | --- | --- | --- |
| 1 | control-healthy | control | — |
| 2 | control-stall | control | — |
| 3 | control-crash-descendant | control | — |
| 4 | control-no-hello | control | — |
| 5 | control-leak-after-done | control | — |
| 6 | control-orphan-after-intermediate-exit | control | — |
| 7 | power-30 | power | — |
| 8 | http-2000 | http | B |
| 9 | overhead-1-A | http | A |
| 10 | overhead-2-B | http | B |
| 11 | overhead-3-B | http | B |
| 12 | overhead-4-A | http | A |
| 13 | overhead-5-A | http | A |
| 14 | overhead-6-B | http | B |

## Verification

206/206 offline tests across ten files (172 preserved checks plus 34 new checks); 131/131 ESM syntax checks; Windows PowerShell 5.1 launcher parsing passed without invocation. Eight syntax-valid behavioral source faults were independently applied to disposable copies after a passing baseline; all eight caused assertion failures. No native/C# behavior or real timing performance is inferred from these offline results. Logs and initial failure notes are in this audit directory.

New files: 17 additive V11 modules/tests/tools under calibration/region-lab/stage9-qualification, this report, and the workload audit directory/PowerShell launcher. Existing implementation and old tests remain byte-pinned and unchanged. Shared status docs updated; work is UNCOMMITTED. No commit/push, native build/load/execution, preflight, receipt activation, measurements, paid calls or user service/app operations occurred. No subagents used.

## Next boundary and limitations

Review this exact source/package first. A future physical attempt requires a separate exact V11 receipt/rules approval; the prepared launcher defaults to byte verification only. It must not be run with -Execute under an old authorization. A single manual PowerShell invocation after closing Codex can follow the established low-memory strategy, but only after explicit authorization. Receipt activation and attempt consumption precede embedded host checks; any failure after consumption spends the attempt. No rebuild, retry or relaxed gate is included.

A physical pass would close this declared runtime/load prerequisite only. It would not establish continuous AC availability, parent-death survival beyond the declared controls, memory/process-limit saturation behavior, full engine numerical accuracy, sufficient successful latency samples, or production calibration. The root exit code is unavailable in the reused ABI. Separate controlled-extension numerical qualification and real-backend save/reopen/run/cancel/compare/export workflows remain inside M4; M5 performance/accessibility, M6 security/reliability and M7 production rehearsal/closure remain open. acceptance:false and productionCalibrated:false are unchanged.
