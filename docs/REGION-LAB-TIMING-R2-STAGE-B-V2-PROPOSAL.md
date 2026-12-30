# Stage B V2 Pinned Build, Freeze & Isolated-Native-Validation Proposal: `timing-feasibility-r2`

- **Date:** 2026-12-01
- **Author:** Antigravity (sole Stage 8 implementation owner)
- **Proposal packet (non-executable):** `calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json`
- **Supersedes (preserved untouched):** `calibration/region-lab/timing-feasibility-r2-stage-b.proposed.json` (`67f42749...`), guide `32b1144c...`, verification `fe0d87c8...`
- **Addresses:** `docs/CODEX-R2-STAGE-B-PACKET-REVIEW-2026-12-01.md` (`6dde5220...`) — R1, R2, and all timing/comparator/invocation clarifications.
- **Status:** `proposed-not-approved-not-executable` (`stageBCompilationAndNativeAuthorized: false`, `stageCPhysicalCampaignAuthorized: false`, `attemptsAuthorized: 0`). Stage 8 remains **INCOMPLETE** (`29 passed, 9 failed, 4 inconclusive of 42` remains the latest full reported accuracy result).

---

## 1. Corrections Applied from Stage B V1 Review

1. **R1 [P1] Minimal source-only Stage B broker transport, build wrapper, and isolated-native validation runner implemented and pinned:**
   - `calibration/region-lab/lib/timing-r2-win32-broker-client-v3.mjs` (`3f94366a...`): minimal parent-owned Win32 Job Object broker V3 transport client enforcing exact CLI args (`--mode=<mode> --helper-sha256=<64hex>`), `hello-ack` validation (`protocolVersion === 4`, `brokerVersion === 3`, `pinnedHelperSha256`, `RTT <= 1000 ms`), immediate 4096-byte UTF-8 framing rejection, 2-phase `launch (suspended) -> onPreResume -> resume` with verified rollback, 4-field Stage A V3 handle identity + affirmative exit proof, and write-once immutable `set-cleanup-cutoff`.
   - `calibration/region-lab/lib/timing-r2-stage-b-runner.mjs` (`efea7bf4...`): enforces one-build/freeze provenance (`buildStageBBinariesR2`), Phase 1 sequential 30-sample cadence (`runStageBPhase1SequentialR2`), Phase 2 dual-sampler concurrent 2x15 coverage (`runStageBPhase2DualSamplerR2`), Phase 3 controlled fixture/containment suite (`runStageBPhase3ControlledSuiteR2`), exact comparator margin evaluation (`evaluateStageBMarginR2`), and full post-build 180 s budget orchestration (`runStageBValidationR2`).
   - `calibration/region-lab/timing-feasibility-r2-stage-b.mjs` (`de53be03...`): deferred Stage B CLI (`--max-old-space-size=192`, exact invocation command pinned in packet) refusing execution with exit `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`) until separately authorized.
   - Complete **26-file Stage B source closure** (`9ac17fe4...`, `22` local `.mjs` modules, `0` missing imports).
2. **R2 [P2] Phase 1 30-sample schedule resolved without weakening Stage C's 14,000 ms contract:**
   - Added strict opt-in `stageBScheduleOffsetsMs` to `OwnedHostSamplerR2` (`calibration/region-lab/lib/timing-r2-host-sampler.mjs` `53a084cd...`, Stage A V3 baseline `849478b8...` archived).
   - Default Stage C / Stage A behavior (`stageBScheduleOffsetsMs === null`) remains **100% unchanged** (`0..14000 ms`, rejecting `15000 ms` with `TIMING_R2_HOST_TICK`), and `kind === 'physical'` strictly forbids `stageBScheduleOffsetsMs` (`TIMING_R2_STAGE_B_SCHEDULE_FORBIDDEN_IN_PHYSICAL`).
   - Stage B Phase 1 explicitly passes `STAGE_B_PHASE1_TICK_OFFSETS_MS` (`[0, 1000, ..., 29000]`) with `role: 'common'`, performing **1** `session_first` sample at tick `0` (`preflight: true`, `2048 MiB` gate) followed by **29** `session_subsequent` new-process samples (`1000..29000 ms`, `preflight: false`, `1536 MiB` gate) inside one broker V3 session — zero extra preflights, full `2000 ms` freshness, `5000 ms` deadlines, and 4-field identity.
3. **All clarifications made explicit and executable:**
   - **Exact inclusive comparators (`<=`) everywhere:** `phase1SessionFirstSample0 <= 600 ms`, `phase1SessionSubsequentWarmMax <= 400 ms`, `phase1SessionSubsequentWarmP95 <= 250 ms`, `phase2DualSamplerMax <= 500 ms` (boundary-tested at `limit` vs `limit + 0.001 ms`).
   - **Exact `180,000 ms` budget start:** Starts strictly **after** Build #1 and Build #2 complete and freeze (builds have dedicated `30,000 ms` per-target watchdogs).
   - **Honest cold/warm definitions:** `session_first` (sample `#0`) vs `session_subsequent` (new-process samples `#1..29`), explicitly NOT guaranteeing OS filesystem-cache-cold or CLR-image-cold state.
   - **Exact Phase 3 fixture counts & fail-closed pass semantics:** `13` total child launches + `6` pre-launch rejected RPCs itemized across `10` checks; checks with `expectedFailClosedOutcome: true` PASS on clean fail-closed rejection with `0` unresolved containers, whereas unexpected non-rejection, timeout, or leaked containers FAIL (`operationalAbort: true`).

---

## 2. Exact Invocation Command (Only After Separate Owner Stage B Authorization)

```powershell
node --max-old-space-size=192 calibration/region-lab/timing-feasibility-r2-stage-b.mjs --build-and-validate calibration/region-lab/timing-feasibility-r2-stage-b-v2.proposed.json
```

Currently refuses fail-closed with exit code `2` (`TIMING_R2_STAGE_B_NOT_AUTHORIZED`, `binariesExist: false`, `r2LedgerExists: false`).

---

## 3. Honest Stage C Boundary

Full physical R2 coordinator/resource-worker/echo-worker/collector integration and 9-cell physical cleanup remain separate future engineering to be implemented, reviewed, and frozen before any Stage C package or measurement authorization is requested. Stage B never creates `timing-feasibility-r2-attempt-consumed.json`.
