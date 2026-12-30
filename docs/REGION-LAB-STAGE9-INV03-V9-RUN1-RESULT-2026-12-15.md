# INV-03 V9 run1 saved-result review — 2026-12-15

Verdict: **INV03_ACCEPTED_FOR_REGISTERED_BACKEND_AND_CONTAINMENT_SCOPE**. The owner executed the authorized V9 invocation once. This review read saved evidence only; no physical checks were rerun.

Packet SHA-256: aef94b4c263996153f59784b8ae6fd0eddd8ba19da1075758c159fe47b505765

Run: docs/audit/s9-m6-inv03-v9-20261215/s9-m6-backend-containment-run1/

## Verified evidence

All 494 saved manifest entries rehashed successfully, with unique contained relative paths and no extra run files except the saved verification itself: 495 total preserved files. Exact protocol checks verified 473 source pins, six tool pins and four baselines. The consumed attempt binds the exact active receipt and packet; no repeat is authorized.

- Phase A: 3/3 real-backend workflow cases PASS, covering all-five-extension V2 lifecycle/comparison/exports, V1 compatibility and immutable version export.
- Phase B: 7/7 PASS, covering five-role owner isolation, security/revocation/CSRF/environment stripping, adversarial admission, rate limits, real PostgreSQL leasing/fencing/expiry, crash/shutdown tombstones and actual owned-database stop/start recovery.
- Phase C: PASS for legitimate execution and deliberate native-buffer OOM, PID exhaustion, spin-hang deadline/parent responsiveness, lingering descendant cleanup, abnormal exit and parent-exit teardown.
- Real Linux limits: 268435456-byte memory cap, zero swap, 32 PIDs. Kernel OOM counter incremented. pids.events max incremented from 0 to 64; this is a count of limit-hit events, not 64 concurrent processes. Container configuration remains capped at 32 PIDs.
- Hang-test parent observations: 17 samples, maximum parent event-loop lag 1.12 ms. OOM case completed in 9795.79 ms; short declared fault deadlines were exercised without changing the 45000 ms job ceiling.
- All 45 registered host process trees have rootExited=true, activeProcesses=0 and verified=true. Teardown has zero cleanup errors, zero unresolved ownership intents and zero owned containers; isolated ports 5562/6396 are free. This is saved cleanup evidence, not an assertion about arbitrary current user processes.
- Preflight: 2308 MiB available RAM, 12 logical CPUs and AC Online.

## Progress and scope

INV-03 is complete for its registered scope. M6-G1/G2/G3 checks pass, including A05 Linux release-target containment evidence. This is dedicated single-slot container containment including its dispatcher, not a claim of Windows-native production containment or arbitrary deployment certification. The real-backend portion of M4-G2 passes; full M4-G2 still requires the real-auth HTTPS browser journey registered under INV-05. No production calibration claim is made (productionCalibrated=false), and Stage 9 remains INCOMPLETE.

Remaining planned execution items: INV-04 serial release builds/immutable image manifest; INV-05 isolated HTTPS full-stack rehearsal, real-auth Region Lab browser workflows, operations and populated backup/restore/migration checks; MAN-01 manual accessibility spot-check; final evidence reconciliation and release decision. These need source preparation and exact review/authorization first. Two planned standalone invocations remain assuming success; this is not a guarantee against failures requiring separate fresh authorization.

Immediate next task: OFF-04 source-only production/release preparation, beginning with current production configuration/readiness and build/rehearsal gap inventory. This result review does not authorize starting that milestone, native rebuilding or any new physical execution. Historical V7/V8 failures remain intact. All result/audit/shared-doc changes are uncommitted; no code edits, live services, commit or push occurred. Review claim released.
