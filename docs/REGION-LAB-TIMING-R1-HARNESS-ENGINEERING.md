# Timing feasibility r1: full harness engineering checkpoint (synthetic only)

2026-11-30. Antigravity completed the remaining approved engineering for exact packet `d8f0cd263d6790a2b78642bd617dabaa3f752fefb2510a8427cf175a40088d0a` (`approval.timing-feasibility-r1.json`, `attemptsAuthorized: 0`, `measurementExecution: deferred_pending_separate_authorization`). No physical measurement, live worker, PowerShell process, SQL, commit or push occurred.

## Implemented (all new modules; prior reviewed core/sampler preserved)

- `calibration/region-lab/lib/timing-r1-native.mjs`: explicit 13-file `TIMING_SOURCE_ALLOWLIST` (not globbed), `scrubEnv` (`TEMP`/`TMP`/`SystemRoot`), fixed-spec `createOwnedChildScope` (`shell: false`, `windowsHide: true`, held `ChildProcess` handle + Windows `/PID /T /F` tree kill strictly on tracked PID + exit/descendant proof), and `GuardedHostSampler` (delegates to reviewed `OwnedHostSampler` in synthetic mode; enforces `authorization(receipt, { physical: true })` before any OS call in physical mode).
- `calibration/region-lab/lib/timing-r1-workers.mjs`, `timing-r1-resource-worker.mjs`, `timing-r1-echo-worker.mjs`: pure testable RPC handlers for resource and 64-byte echo workers, physical `NodeWorkerEndpoint` (enforces physical authorization + `192/16/1 MiB` resource limits + scrubbed env before `new Worker`), and deterministic `SyntheticWorkerEndpoint`.
- `calibration/region-lab/lib/timing-r1-collector.mjs`: whole-cell collector (`collectTimingCell`) and complete lifecycle/resource/timer/source validator (`validateTimingCell`) enforcing common monitoring in all 3 modes, parent monitoring + worker-memory RPC in `monitoring`/`messaging`, fixed 64-byte echoes with immutable 1000 ms deadlines and expiry cancellation in `messaging`, `DeadlineTimers` 128-rearm guard, `> 50 ms` immediate abort, `eventLoopUtilization`, whole-cell `64 MiB`/`400000` record bounds, and 5000 ms owned cleanup.
- `calibration/region-lab/lib/timing-r1-campaign.mjs` and `calibration/region-lab/timing-feasibility.mjs`: bounded 9-cell orchestrator with preflight non-consumption, exclusive `plans/`/`registration.json`/consumption ledger/manifests, `300 s` watchdog, pre/post-cell source-drift checks, exact packet `failPolicy` (operational failure stops remaining cells as `notExecuted`; valid p99-only miss continues matrix), `verifySavedTimingRun`, and `--max-old-space-size=192` guarded CLI refusing deferred receipt before side effects.

## Verification

52 synthetic tests pass (`16` unchanged core + `18` unchanged sampler + `18` new harness), `7/7` targeted in-memory faults caught with `AssertionError`, `8/8` new ESM files clean on syntax and scoped ESLint. `10` frozen diagnostic sources, `22` saved PG artifacts, and `19` prior reviewed candidate files verified byte-identical. Initial virtual-clock microtask/sub-ms-rearm and defense-in-depth source-drift fault issues are retained in `docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/HANDOFF.md`.

Audit: `docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/timing-r1-harness-checks.json`.
Reproduce (pass a fresh exclusive output path): `node --max-old-space-size=192 docs/audit/stage8-antigravity-takeover/timing-r1-harness-engineering/run-timing-r1-harness-checks.cjs "C:\ADVANCED WEB TECH\AWT_PROJECT_FALL_26-27\STRESSFORGE" "<new-output.json>"`.

## Limitations & Next Step

Synthetic child/worker scopes do not establish OS-level Windows containment or laptop dispatch timing feasibility (`<= 5 ms` p99). Next: Codex review of this checkpoint, then separate explicit owner authorization for one measured 9-cell timing screen under unchanged resource/power/timing gates. Stage 8 remains incomplete.
