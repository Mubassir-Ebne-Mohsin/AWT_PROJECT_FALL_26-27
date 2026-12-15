# Stage 9 M4 — bootstrap R1/R2 corrections and revised package

Date: 2026-12-11 (Asia/Dhaka). Solo implementation and author verification; no independent-agent review. Uncommitted.

## Outcome

Both findings in `CODEX-STAGE9-M4-BOOTSTRAP-PACKAGE-REVIEW-2026-12-11.md` are corrected in additive V10 source with targeted offline regressions and deliberate faults. The reviewed V9 candidate, its counterexamples, all 122 prior pins and the already-built native executable remain unchanged. The V9 package remains blocked; the corrected V10 package supersedes it for source/execution-readiness review only.

This is a five-case private ABI/bootstrap/empty-Job prerequisite. It is not the pending 14-cell full runtime/load/HTTP/overhead campaign, numerical acceptance, or Stage 9 closure. M4 remains ACTIVE; M5 PARTIAL; M6–M7 PENDING; Stage 9 INCOMPLETE. Stage 8 controlled completion and `productionCalibrated:false` are preserved.

## R1 — eligibility-to-acquisition coordination

`bootstrap-host-gate-v10.mjs` latches RAM, CPU, AC, stale-power and original-deadline failures. Later successful observations cannot clear a failure. The supervisor rechecks after each awaited eligibility operation and before entering a case. The actual shim spawner requires a launch guard and invokes it immediately before `spawn`, after ownership publication and file-pin work. Thus a failure between case preparation and process acquisition prevents the child from starting.

The eligibility helper also checks the latched resource/deadline gate in its queued microtask and again immediately before its own native spawn. Resource/AC polling stays bounded and power queries are serialized. Cleanup still operates on retained child handles and joins evidence; no numeric-PID kill, retry or deadline reset is introduced.

Regressions cover RAM/AC/deadline failure during the pre-case power await, a failure during the ownership callback, stale AC, a latched failure followed by an online observation, and a failure before the queued power-helper entry. The formerly observed case-entry count of one becomes **zero**; the ownership-boundary fixture also observes zero child-spawn calls.

The physical ceilings remain 2,048 MiB available RAM, four CPUs, five seconds per case, 1.5 seconds to ready, 500 ms failure cleanup, one second per power query and 40 seconds for the screen. No host requirement was relaxed. The revised proposal explicitly declares sampled-evidence coverage ceilings: resource gaps at most 1,000 ms, power-observation gaps/freshness at most 2,000 ms, with dedicated pre/post checks per case. These are new explicit completeness rules for owner review, not new physical results.

## R2 — receipt lineage and raw evidence consistency

The spawner captures an ordered, bounded transcript of parent stdin writes (including seven-byte fragments), raw stdout/stderr, spawn identity, input EOF, stream ends, exit and close. It records monotonic receipt times and a transcript digest. Forced termination or incomplete join cannot become a successful capture.

The saved-run verifier requires the exact complete artifact set and correct V10 attempt/registration/receipt formats; one consumed attempt; the exact packet hash and run identity; the byte-identical owner-receipt snapshot bound by both attempt and registration hashes; ACTIVE PHYSICAL receipt scope; and exact physical capture/session provenance. It does not trust the `passed` field or a mode string alone.

Raw replay checks UTF-8/base64/framing, sequence numbers, process identity/image/profile, ordered hello/bind acknowledgments, five clock exchanges and re-derived mapping, request/reply causality, request IDs/methods/capabilities/payloads, reply bodies/windows/mapped intervals, empty-Job/channel/release proofs, expected negative-case input/fault/exit, actual stream/exit/close joins and raw-summary consistency. It also validates nondecreasing eligible host observations and timed pre/post coverage for every case. Missing or contradictory evidence is rejected even when all mutable artifact hashes are recomputed.

The physical verifier rejects the historical V9 synthetic counterexample by evidence format. New tests separately cover the same substantive weaknesses in correctly shaped V10 records: synthetic attempt format, receipt-hash mismatch, explicitly injected session provenance, missing raw capture and fabricated host timing. The new negative regression requires the intended format rejection rather than an unrelated path-type error.

The shared verifier can be exercised through an explicitly injected, **in-memory-only** record-model seam. It always returns `verified:false`, `verifiedOffline:true`, `bootstrapScreenPassed:false` and an offline-only status. Modeled ACTIVE/PHYSICAL records are never written or consumed as authority. This is unit evidence, not a physical run. Persisted-file consistency is not a cryptographic guarantee against a party capable of rewriting an entire local evidence set.

## Verification

- **172/172** combined offline checks across eight files, including **29/29** new corrections checks. Earlier 143 checks remain intact.
- **114/114** ESM syntax checks; after tightening the new test, its syntax was checked again and the complete combined suite rerun. Corrected PowerShell launcher syntax was parsed without execution.
- Passing 29-check baseline followed by **11/11 syntax-valid JavaScript behavior faults detected by assertions**: queued helper guard, final shim guard, failure latch, stale-power guard, raw identity, transcript digest, physical provenance, attempt format, receipt binding, timed power bracket and actual close-event proof. No native/C# behavior is inferred from these faults.
- Old V9 packet still verifies **122/122** pins with its original hash `25ea9ba73ac3e8855b5c95782a581c7d47e7dccb317406cbdba3e91787269891`. Frozen Stage 8 protocol has 17 verified pins; prior inactive package verifies 84 source/315 runtime/49 audit pins.
- Native binary remains 43,008 bytes with SHA256 `e4eeed9716aaeecbbe8ec5f0e3ddc26d20d512a39095361fdd583feb6a62129f`; source and binary bytes were only read, never loaded or executed.
- Initial 28-check/10-fault evidence and later 29-check/11-fault evidence remain in the new audit directory. A verification-wrapper module-syntax error was recorded and corrected without implementation/test changes; final evidence completed successfully.

## Corrected exact inactive package

Directory: `docs/audit/region-lab-stage9-m4-bootstrap-corrections-20261211/`.

- Packet: `runtime-qualification.proposed.json`; SHA256 **ab7ceb83a77a101e4bbde4206784508fda379e38d7bd1d72acccab6d603ce860**.
- Activation plan: `activation-plan.proposed.json`; SHA256 **f9fe66cd2359b3d5d49095697577bd581e8c302d2dc52f4d63f73018b9931485**.
- Run ID: `s9-m4-bootstrap-v10-20261211-screen1`.
- **137 pins**, including the old candidate/pins, additive source/tests/fault tool, native image/runtime/support files, byte-only generator and PowerShell launcher. Executable import closure: **11 modules**.
- Cases remain: empty-Job lifecycle; seven-byte parent-write lifecycle; duplicate-key JSON refusal; parent EOF; emergency refusal. One attempt, no automatic retry/rebuild/workload child/18-cell diagnostic/full campaign.
- `receipt.inactive.json` is INACTIVE; active receipt absent; genuine run directory absent; actual attempts consumed **zero**. The attempt would be consumed before embedded host checks, including a failing host check, only after separate exact authorization.
- `Run-BootstrapQualification.ps1` defaults to byte-reading packet verification. `-Execute` still requires an independently created, exact owner-authorized ACTIVE receipt. No launcher execution, native helper query, preflight or target execution occurred here.

Read-only packet verification from the repository root:

```powershell
node calibration/region-lab/stage9-qualification/bootstrap-cli-v10.mjs --verify-packet docs/audit/region-lab-stage9-m4-bootstrap-corrections-20261211/runtime-qualification.proposed.json
```

## Limits and next action

R1/R2 are resolved for the reviewed source/offline scope. Windows ABI behavior, actual power-helper lifecycle, runtime clock assumptions, hardware responsiveness and the built shim remain physically unqualified. Identity is still pinned-shim self-attestation on its private stdout matched to the held ChildProcess PID, not independent parent GetProcessTimes observation. Parent timers are not OS realtime or parent-death survival proof; sampled host evidence does not establish uninterrupted eligibility between samples. Empty-Job checks do not qualify real workload descendants, memory pressure/process-limit saturation or full observer overhead.

Next: review the exact corrected packet and activation-plan bytes. Separate owner authorization is required before activating its receipt or executing one five-case screen. No physical run is implied by this engineering approval. The broader runtime/load qualification, sufficient-success numerical evidence and real-backend workflows remain pending before M4 closure.

No subagents, native compilation/loading/execution, real Workers, database/SQL/HTTP/services, host preflight, fitting/measurements, real activation, commit or push occurred.

## Uncommitted task files

Twelve additive files under `calibration/region-lab/stage9-qualification/`: `bootstrap-permit-v10.mjs`, `private-spawner-v10.mjs`, `managed-wire-session-v10.mjs`, `bootstrap-qualification-v10.mjs`, `bootstrap-entry-v10.mjs`, `bootstrap-cli-v10.mjs`, `bootstrap-host-gate-v10.mjs`, `bootstrap-runtime-v10.mjs`, `bootstrap-evidence-v10.mjs`, `bootstrap-corrections-v10-fixture.mjs`, `bootstrap-corrections-v10.test.mjs`, `check-bootstrap-corrections-v10.mjs`.

This report, the correction audit directory and required shared-document updates. No prior implementation/test was edited. Claim released at handoff.
