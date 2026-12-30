# PG-CPU1 fixed qualification windows — 2026-12-04

Source-only implementation checkpoint. M4 ACTIVE; Stage8 INCOMPLETE. Historical accuracy remains29passed/9failed/4inconclusive. No physical run, native process, PostgreSQL cluster, SQL command, compilation, receipt activation or attempt consumption occurred. Real MessagePorts carry fake-worker/broker/SQL API responses in tests.

## Change

The additive qualification coordinator preserves the accepted typed ownership/lifecycle/transport composition and replaces early completion with fixed windows. Relative to exposure start: warmup[0,10000), measurement[10000,70000), drain ends73000ms. No root may be scheduled at/after70000ms, and registered cohort labels must match schedule. Reaching the last response does not end observation. FIFO execution continues during drain, including work whose client deadline expired. Dispatch is fenced at73000ms.

At the drain boundary an independent checkpoint records every root plus queued and active jobs before cleanup. Completion after that cutoff remains invalid even if safety cleanup later succeeds. External stop or an operational error aborts the window and preserves an incomplete result. Send lateness retains5ms p99/50ms max gates. Monitoring continues across full exposure/drain.

Cleanup retains the original5000ms shared cutoff. Its observed completion timestamp is recorded. Cooldown is a separate5000ms idle wait AFTER cleanup finishes; it grants no extra cleanup allowance and cannot rescue invalid work. Thus702000ms remains nominal scheduled warmup/measurement/drain/cooldown work acrossninecells, not a guaranteed wall-clock budget including setup/cleanup/monitor-response overhead. This explicit ordering must be included in the future reviewed physical packet.

The additive window mapper joins all raw query evidence and retains warmup rows. Only preregistered measured rows contribute to qualification statistics. It independently checks window/cohort/monitor/resource/lateness evidence, drain completeness, cleanup-to-cooldown ordering, client-outcome enum and absolute terminal times. Success must match raw completion before deadline; timeout stays fixed at deadline and cannot be relabeled. It never claims qualification acceptance, fitting permission or physical verification.

## Files

- calibration/region-lab/lib/pgcpu1-qualification-coordinator-v1.mjs
- calibration/region-lab/lib/pgcpu1-windowed-qualification-map-v1.mjs
- calibration/region-lab/test/pgcpu1-windows-v1.test.mjs

Existing coordinatorV2, mapperV1, frozen review packet e081aab5..., all102packetinputs and historical R3sources remain unchanged. The old review draft still intentionally reports its original blockers; it is a frozen historical draft, not silently upgraded authority. No activation-ready replacement exists.

## Evidence

14focused/228combined tests passed;10actual-source in-memory mutations detected;103snapshotpins unchanged; official64-pinR3verification passed. The dedicated lateness assertion initially encountered the earlier clock-lineage guard; gate ordering was corrected without weakening the assertion. Independent review found twoP2issues (cooldown order and client timeout relabeling); both were corrected with regressions. A new task-owned late-completion fixture was made internally consistent after stricter client validation correctly rejected it; the original drain-incomplete assertion remains. All initial failures and corrections are retained in the audit. Final independent review is saved separately.

## Remaining sequence

Next is fresh private parent/child execution authority and launch integration, then nine-cell physical analysis, complete historical exposure collision audit, scheduler/runtime closure verification and a newly frozen independent-reviewed qualification package. This checkpoint removes the fixed-window SOURCE implementation gap only; it does not qualify physical scheduling or close M4. All work is uncommitted.
