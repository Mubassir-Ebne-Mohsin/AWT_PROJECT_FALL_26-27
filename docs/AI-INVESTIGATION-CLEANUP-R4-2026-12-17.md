# AI Investigation cleanup R4 — 2026-12-17

The saved R3 run passed all twelve SQL/HTTP integration checks with eight worker dispatches. Its wrapper correctly reported cleanup as unverified because the saved host receipt named host.cjs although host-r3.cjs had been launched. A second stale reference used $taskRunner.Id instead of the captured runner ID. These are cleanup-reference defects, not integration-case failures.

## Changes

Added run-r4.cjs: one shared hostScript value is used by both spawn and the receipt. Added a versioned PowerShell launcher and Confirm-OwnedHostCleanup helper: validated receipts, explicit runner ID, executable/command identity checks, bounded stop/join, and explicit failure on missing verification. The R4 launcher verifies its own 962 source/runtime pins and 68 native pins. R1–R3 source, manifests, application code, compiled runtime and all existing tests remain untouched.

## Targeted validation

- Four Node regressions passed: actual spawn/receipt identity, preserved R3 counterexample, byte-identical twelve integration-case bodies, and launcher bindings.
- Fourteen PowerShell regressions passed: already-exited/live hosts, wrong receipt script/parent/config, wrong process ID/parent/executable/command, lookup failure, timeout, surviving process, invalid runner, and detection of the original stale parent reference introduced as an in-memory fault.
- Four PowerShell files parsed; new JavaScript files passed syntax checks. No full integration suite was rerun and no new PostgreSQL/API/Worker was launched.
- All 47 original run artifacts are byte-identical. All 24 I1 pins and five historical Stage 9 closure pins match. Existing R3 source/runtime and native pins were verified before freezing additive R4 pins.

## Supplemental cleanup resolution

Removed only C:\Users\mubas\AppData\Local\Temp\stressforge-investigation-i1-185db6f471ca494b89a3dfaf46799a75. Before removal, verified exact resolved temp path, ownership marker, successful prior PostgreSQL stop receipt, absent postmaster.pid, both recorded host PIDs absent, no matching process command lines, and all 1,477 filesystem entries free of reparse points. Confirmed the target absent afterwards. No other directory or process was removed or stopped.

The original result.json remains INTEGRATION_PASSED; launcher-result.json remains OWNED_HOST_CLEANUP_UNVERIFIED. temporary-directory-resolution.json records the follow-up verification separately. This does not retroactively turn the original launcher into a successful run.

## Limits and next step

The R4 complete launcher is prepared but not integration-executed. No full rerun is needed for this requested cleanup correction. AI Investigation remains default-off and incomplete: its isolated backend lifecycle now has passing evidence, while the separately scoped model adapter, user interface and real-model quality work remain. The isolated test uses FakeRedis; it does not prove deployment or live-provider readiness. No model request, safety-threshold change, owner-service change, commit or push occurred.

Audit: docs/audit/ai-investigation-cleanup-r4-20261217/verification.json.
