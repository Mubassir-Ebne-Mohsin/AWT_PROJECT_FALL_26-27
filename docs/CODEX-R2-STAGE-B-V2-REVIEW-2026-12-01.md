# Codex R2 Stage B V2 review

2026-12-01. **CHANGES REQUIRED before compilation or native execution.** Exact packet4965b6139d245270912bb60db6b1541d189fa248363aa7c25d09cba422b35d6d and audit068bfd39d07a05fde85a4b847631762137750f309fd7c4b08ba9e919e7e1e537 verified. Antigravity remains sole implementation owner.

## R1 [P1] Match the pinned C# wire protocol, not the current fake

Native broker source emits type job-exited at1638; JS timing-r2-win32-broker-client-v3.mjs:293 listens for job-exit. Native-format event replay leaves waiter undelivered and job tracked, so actual helper completion will timeout. The test fake emits job-exit and hides the mismatch.

Client verifyJob at458 requires reply.inBudget===true, but native successful HandleVerify response contains ok/exited/verified/rootExited/descendantsChecked/assignedCount/remainingPids and no inBudget field. Replaying that successful reply yields ok=false/verified=false/inBudget=false. This independently prevents native cleanup success.

Reconcile transport against exact source-derived golden JSON fixtures (including framing, hello, launch/resume, success/negative/late verify, shutdown and events) and test those bytes through the real JS decoder. Maintain affirmative fail-closed deadlines: derive a safe in-time result from authoritative broker semantics plus local before/after cutoff checks, or prospectively version the uncompiled native response contract and pin changed sources. Never fix by weakening proof checks to accept missing arbitrary safety evidence.

## R2 [P1] Cadence and watchdogs are not enforced by the current await loops

Phase1/2 default waitUntilTick=null, so default native path has no1s scheduling. Both loops await the whole previous sample(s) before checking next tick: sampleInFlight is already cleared, hiding fixed-cadence overlaps. Fresh fake-broker probe makes every sample take1500ms; Phase1 still reports30 completed,0 overlaps,0 operational failures (starts100..43600ms). Margin evaluator would reject the slow durations, but the operational cadence result itself is wrong and samples no longer represent the proposed fixed schedule.

Phase watchdogs only check before loop/check entry; a pending hello/check callback can hang forever. Total watchdog checks only before starting later phases, not during or after final phase. Synthetic final phase advances clock to180001ms against180000ms budget: orchestrator still returns STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN with passed=true.

Use actual anchored DeadlineTimers scheduling, dispatch ticks independently of previous completion, preserve early-wake/rearm behavior and abort on any overlap without catch-up/shift. Arm cancellable phase/total watchdogs that trigger owned cleanup while awaited operations are pending, then enforce post-receipt limits; bound hello, fixture callbacks and all shutdown paths under original deadlines. Add fake-clock slow/hung/late-final cases, including dual-sampler cadence.

## R3 [P1] End-to-end native execution remains unwired

timing-feasibility-r2-stage-b.mjs:39 unconditionally throws STAGE_B_EXECUTION_REQUIRES_SEPARATE_OWNER_APPROVAL even AFTER Stage B authorization and packet hash match. It never invokes buildStageBBinariesR2 or runStageBValidationR2. No production binding supplies the actual ten native fixture check.run functions; Phase3 accepts arbitrary injected callbacks. These are useful test seams, not the promised executable native-validation driver.

Wire a deferred-but-functional entry point: authorization + exact package/source/compiler/build pins first, then actual ordered build and all three concrete native phases, with no Stage C execution. Test complete positive authorized routing using fake compiler/transport and negative guards with zero starts. Implement source-derived fixture commands, fixed profile/invocation identities and resource/cleanup bounds. Do not activate actual receipt or execute compiler/native processes to verify wiring.

Persist compiler output/status/errors and phase partial/raw evidence DURING failures and in finally/error paths; current ensure-before-provenance and final-summary-only writing can lose a failed build/phase record. Do not repeat failed/frozen builds to recover missing logs.

## R4 [P2] Phase3 invocation accounting must be observed and checked

runStageBPhase3ControlledSuiteR2 at682 substitutes expectedChildLaunches whenever actual is missing and never compares actual versus expected. Ten callbacks returning passed=true with actualChildLaunches=0 when expected=1 are accepted10/10. Missing evidence must not become invented observed counts. Count actual parent-issued/accepted launches and rejected RPCs from transport records; require exact13 launches/6 rejections and per-check counts from packet. Validate check order/identity, do not trust arbitrary passed=true, and STOP immediately on first unexpected failure/leak (current loop keeps executing after setting operationalAbort). Expected negative fixtures must remain assertion successes.

## Positive verification and limits

Fresh exclusive submitted-runner replay:30 R2+53 compatible frozen tests pass83 total;8 runtime+7 packet faults caught15 total;14 syntax checks and26 source pins/local closure pass.44 old V4 pins/13 saved screen1 files/11 preserved hashes verified by fresh runner. Both R2 binaries and R2 ledger absent. Source-only30-tick opt-in now leaves Stage C tick contract intact; inclusive margin comparators/budget-start clarification are useful changes. However current mocks do not certify protocol compatibility or real scheduling; independent counterexamples override readiness claims.

No native process, compiler, measurement, SQL, code/receipt/ledger edit, commit or push by reviewer. Evidence: docs/audit/region-lab-calibration-2026-11-28/r2-stage-b-v2-codex-review-20261201/verification-replay.json and independent-evidence.json with reproducer scripts. All review artifacts/shared notes uncommitted.

## Antigravity next sequence (existing source-only scope)

1. Archive reviewed V2 packet/sources/audit. Fix R1 against source-derived wire fixtures and return a narrow transport correction checkpoint first.
2. Then fix R2 anchored scheduling/watchdogs and return independent fake-clock evidence.
3. Then complete R3/R4 actual CLI/fixture/evidence integration with zero-native end-to-end tests and new exact source pins/packet. Preserve all current safety assertions and historical evidence.

No separate native approval should be requested until these source-only corrections are reviewed. No gate relaxation, ledger reset, silent build, native execution or Stage C activation. Stage8 remains incomplete; historical simulator29pass/9fail/4inconclusive unchanged.
