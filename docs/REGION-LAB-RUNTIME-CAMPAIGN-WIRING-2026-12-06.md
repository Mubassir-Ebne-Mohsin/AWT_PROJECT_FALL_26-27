# Region Lab: typed runtime campaign/bootstrap connection

2026-12-06, Asia/Dhaka. Source-only work; solo review, no subagents.

## Outcome

The typed collector and native-thread probes are connected to a versioned parent/worker/session/cell/campaign path. **Native end-to-end execution remains pending:** a concrete reviewed parent binding/workload entry, exact configuration/import closure and build/physical qualification are still required. Existing defaults and preparation refusals remain intact. M4 is active; Stage 8 is incomplete.

## Connected path

- [Parent bootstrap V3](../calibration/region-lab/lib/pgcpu1-owned-parent-bootstrap-v3.mjs) publishes owned ports and hooks before importing the pinned entry. Cancelled imports cannot publish readiness. All cleanup actions are attempted after a close fault.
- [Worker bootstrap V3](../calibration/region-lab/lib/pgcpu1-observed-thread-bootstrap-v3.mjs) attaches the native-thread server using the existing child grant before importing the worker entry. It transfers the original activation only after observed entry boot and closes both services on failure. Native overrides remain forbidden.
- [Owned worker lease](../calibration/region-lab/lib/pgcpu1-typed-runtime-worker-v1.mjs) transfers a dedicated native-thread port alongside the existing driver/observation ports. It binds the actual Worker thread ID, nonce, owner and scope, retains ownership through activation failure, and bounds readiness/termination at the original cutoff. Partial MessageChannel allocations and every port/client/service close are accounted for. Port-close errors cannot report cleanupComplete:true.
- [Session V2](../calibration/region-lab/lib/pgcpu1-typed-campaign-session-v2.mjs) composes RPC V3, acquisition pipe/provider/lifecycle V5 and observer bridge V2 with the typed runtime collector. It uses one acquisition control host; it does not start the old separate broker. Parent and worker addon probes warm before module baselines are collected. All six persistent roles must be present before exposure. Both runtime checkpoints use the correct parent/worker loaders and thread probes.
- The acquisition plan/policy/journal binding occurs **after** the control host startup identity is acquired. The native entry does not invent a future PID or accept a caller-supplied host identity. Pipe binding independently verifies its exact held host/profile/context joins.
- [Cell V2](../calibration/region-lab/lib/pgcpu1-typed-campaign-cell-v2.mjs) connects prepare/launch/runtime hooks and cached evidence. Workload cleanup and runtime closure are separate so concurrent coordinator/finally cleanup cannot replace the actual exposure window with a null one. Workload cleanup is bounded; runtime closure remains reachable after a timeout.
- [Campaign V3](../calibration/region-lab/lib/pgcpu1-observed-campaign-v3.mjs) uses a [private typed result verifier](../calibration/region-lab/lib/pgcpu1-typed-campaign-result-v1.mjs) instead of coercing complete:false into the legacy complete:true DTO. The verifier binds the session, byte hashes, inner runtime bytes, cell context, exposure window and original cleanup cutoff. Failed sidecars are still saved. Attempt consumption, collection/analysis gates and no-retry behavior are preserved.

Runtime JSON bytes are base64-chunked within the existing 4,096-character canonical string limit, with their original byte hash retained. The 16 MiB final sidecar cap is unchanged. Saved-data consistency does not grant physical qualification, fitting or stage completion. Overall complete / physicalQualified / physicalQualificationAccepted remain false.

## Verification

**33 new offline tests; 426/426 combined tests pass**, with no skips or cancellations in the full suite. **18/18 syntax-valid actual-source mutations detected** by assertion failures; timeouts, syntax errors and missing imports do not count. All 18 new JS source/test/tool files pass syntax checks. All **142 prior source pins** remain byte-exact.

Tests cover six-role checkpoint joins, warm-before-baseline ordering, post-startup plan binding, parent/worker cancellation, dedicated proof ports, failed activation, scope/nonce validation, every cleanup action, expired cleanup, source/module inconsistency, private result identity/hash/window checks, cached byte preservation, campaign fallback runtime closure, failure-sidecar saving and in-memory attempt/no-retry behavior. No real Worker is started.

Retained initial failures: first integration run passed 20/26. The new fake control host gave a baseline timestamp before its broker birth; corrected its startup clock/hello QPC ordering. The new sidecar originally placed a large base64 string into a frame-oriented canonical encoder; changed it to bounded chunks, preserving the exact inner bytes. First mutation run detected 16/17; source-loss also invalidated the bridge, masking the runtime-only guard. Added a distinct unpinned-module replay regression; the final mutation run detects that guard. Solo source review additionally fixed partial port allocation ownership and port-close errors being reported as successful cleanup. All earlier logs and the survivor are retained. No existing test was edited.

Evidence: [summary](audit/region-lab-calibration-2026-11-28/pgcpu1-runtime-wiring-20261206/summary.json), [18-file source inventory](audit/region-lab-calibration-2026-11-28/pgcpu1-runtime-wiring-20261206/source-inventory.json), combined-tests.log, initial-tests.log, tests-v2/v3/v4.log and faults/faults-final results in the same directory. This is solo source verification, not independent or physical acceptance.

## Native execution boundary and next work

The native parent loader must be bound to a concrete pinned entry exporting **bindTypedPgCpu1Acquisition** and **createTypedPgCpu1Workload**. These exports are interfaces checked by this connection; this change does not implement or install that concrete PostgreSQL/workload entry. The acquisition binding receives actual host startup identity/profiles/context; the workload must use the same typed acquisition host, register its PostgreSQL/control identities, connect its driver/power channels and provide its cleanup/proof joins. The old legacy workload cannot be substituted by relabelling its broker or runtime result.

Review that concrete entry and its source/import/configuration closure next, including native addon and Windows catalog/path roles, control/Job evidence sealing, filesystem ownership/emergency control and the full workload's exact SQL/traffic binding. The explicit hard stop must cover the reviewed campaign lifecycle without resetting any operation/cleanup budget. Then prepare the exact build inventory and inactive execution package for review. No native build or physical execution is authorized by the current source connection.

New native factories require the V3 parent/worker bootstrap pins, V3 observer, V5 ETW, V4 TDH emitter, runtime snapshot source and native-thread addon/configuration roles. The copied pipe V5 retains the existing acquisition host V4 wire/config contract; it changes JS private bindings and observer source pins only. Existing V1/V2/V4 sources, method bytes, host-resource thresholds and accuracy gates remain unchanged. The historical 114-input inactive packet still verifies and remains blocked; it does not inventory these new files. Exposure was not refreshed, and no receipt or executable package was created.

No native compilation/load/execution, ETW, real Worker, PostgreSQL/SQL, preflight, activation, fitting or measurement occurred. Physical attempts: zero. Synthetic attempt tests use in-memory authority only. Latest full accuracy remains **29 passed / 9 failed / 4 inconclusive of 42**.

## Uncommitted handoff

Eleven new lib modules, six test/fixture files and one mutation tool are enumerated in the new source inventory, together with this report, audit records and four shared status updates. Earlier pending changes are preserved. No commit or push; last pushed HEAD remains 457a45b4d7230b0e596241959d239749fa69f56f. Claim released.
