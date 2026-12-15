# Region Lab Stage 9 M3d — modeled autoscaling handoff

**Update 2026-12-08:** Separate author review found and corrected R1 telemetry validation; backend now 199/199, nine faults detected. Original evidence below is preserved as history; the current two-file correction pins and review are in `docs/audit/region-lab-stage9-m3d-review-20261208/` and `CODEX-STAGE9-M3D-REVIEW-2026-12-08.md`. Independent acceptance remains pending.

Date: 2026-12-08. Author: Codex, solo. **Implemented and offline-verified; independent review pending. M3d remains IN PROGRESS and Stage 9 INCOMPLETE.** This is implementation evidence, not an independent acceptance report. Stage 8 remains COMPLETE for its controlled scope; `productionCalibrated: false` remains unchanged.

## Delivered behavior

V2 drafts can attach up to eight controllers, one per eligible CDN, load balancer, gateway, application, cache or worker deployment. The controller edits are validated, undoable and saved with the scenario; node deletion removes the associated controller. Disabled controllers still undergo schema/topology checks but do not schedule events or alter numerical results. V1 stays explicitly separate. Only M3e DNS is unavailable.

The editor exposes enablement, labels, replica bounds, target busy-slot ratio, tolerance, evaluation/window timing, maximum additions/removals, cooldown/stabilization, startup distribution and drain grace. Recorded results expose controller counters, end-state replica counts and bounded lifecycle timelines. Autoscaling inspection, comparison foundation/policy changes and PDF reporting are integrated. Labels stay visual and do not affect numerical identity.

This implements accepted contract §4.4 in `REGION-LAB-STAGE9-M2-CONTRACTS-V2-2026-12-07.md` and the unchanged R4 V3 budget addendum. It models busy-slot occupancy, not measured CPU, real hardware provisioning or Kubernetes HPA behavior.

## Numerical and lifecycle details

- Utilization is the integral of READY busy slots divided by READY capacity-slot time over the trailing, past-only window. Piecewise occupancy history includes failed-only workloads and charges the existing shared observation ceiling before allocation. DRAINING capacity contributes to node capacity accounting but not the controller's READY utilization metric.
- At each priority-2 tick strictly before `end`, the candidate replica count is `clamp(ceil(ready * utilization / targetUtilization), minReplicas, maxReplicas)`. The absolute tolerance band, per-step bounds and cooldowns gate changes; outstanding STARTING replicas count toward desired replicas. Total live replica records including DRAINING are capped by the configured maximum.
- STARTING instances serve nothing. Readiness uses the isolated `v2:autoscale-startup` sampling domain. Readiness events may occur through `stop`; post-end changes are excluded from measurement counters. An event exactly at `end` updates the end-state snapshot without adding a measurement transition.
- Scale-down chooses least busy, then highest replica index. DRAINING accepts no new calls but completes its existing queued/in-flight work. Idle instances terminate cleanly. Priority-0 grace expiry aborts survivors as UNAVAILABLE. Active deployment outages continue to deny service, including newly ready instances.
- State carries continuously through warmup. Counters, ready-count extrema and timeline entries cover `[warmup,end)`, while `endReplicas` records the end boundary. Later drain transitions do not overwrite that snapshot. Evaluations stop before end. Timelines have 32 entries with explicit drop/omission flags; scalar counters are preserved if timelines are removed to meet result budgets.
- Admission adds bounded evaluation, readiness and drain-expiry events: `ticks + upTicks * scaleUpStepMax + downTicks * scaleDownStepMax`, then applies side/repetition expansion. Existing graph, input, event, observation, execution and result ceilings remain unchanged.
- Worker validation requires exact controller identity coverage, strict telemetry shapes, configured replica bounds, timeline times/states, bounded evaluations/starts and inert disabled-controller telemetry. Numerical engine digests include the new controller source. Frozen V1 and Stage 8 dist remain untouched.

## Verification

Evidence: `docs/audit/region-lab-stage9-m3d-20261208/m3d-verification.json`, final source pins and `artifact-hashes.json`.

| Check | Result |
|---|---|
| Complete offline Region Lab backend suite | 11 suites, 198/198 pass |
| Complete offline web suite | 645/645 pass |
| New backend regressions on final source | 10/10 pass |
| New web regressions | 3/3 pass within full suite |
| Backend and web no-emit typechecks | Exit 0 each |
| Scoped backend and web lint, zero warnings | Exit 0 each |
| Syntax-valid, in-memory deliberate faults | 6/6 detected by regression assertions; baseline passes |
| Historical review audit artifacts | 53/53 hashes preserved |
| Explicit frozen/accepted source pins | 7/7 preserved |
| Frozen Stage 8 protocol | Verified, 17 sources, manifest `3cefca0d...` |

Faults independently perturb startup delay, forced-drain event priority, scale-up cooldown, exact-end snapshot refresh, event admission and metric-history observation charging. The isolated harness runs the actual new regression assertions using the installed Jest expect library; it changes source only in memory. It is **not** an independent review. Exploratory forced-abort removal hit the existing Invalid utilization runtime guard and is not counted among the six assertion-based kills.

Owner-approved existing-test updates only narrow obsolete autoscaling/DNS placeholders and disabled-extension loops to DNS, while retaining invalid-schema and DNS rejection checks. An over-broad initial replacement changed two unrelated pool-count assertions; both were restored to their original value of four before the passing full suite. The initial new outage test fixture left a zero-share regional node unreachable and was corrected without weakening the outage assertion. Initial type errors, the exact-end snapshot defect and lint warnings were corrected. Failed/intermediate logs are retained in the audit directory.

## Boundaries and next checkpoint

No browser verification, production build, SQL, live services, physical calibration, native compilation, receipt activation, commit or push occurred. Browser interaction, accessibility and controlled compositional fidelity remain later Stage 9 gates. Source/offline tests cannot establish real-world autoscaling accuracy.

**Next: narrow independent M3d source/offline review** of the pinned 23-file implementation/test inventory, lifecycle timing, admission/observation accounting, worker corruption rejection and editor/result integration. Correct any findings before declaring M3d accepted. Do not start M3e automatically. M4 controlled acceptance and M5–M7 browser/security/reliability/operations/rehearsal/closure remain. Existing unrelated uncommitted work is preserved. Codex's M3d implementation claim is released.
