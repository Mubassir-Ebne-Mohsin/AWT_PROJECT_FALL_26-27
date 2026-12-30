# V17 physical screen1 — consumed attempt result review

Date: 2026-12-12 (Asia/Dhaka). Outcome: FAILED_OR_INCOMPLETE. Classification: HOST_RAM_GATE_BEFORE_HTTP. M4 ACTIVE; Stage9 INCOMPLETE.

## Verified observations

- First recorded embedded RAM: 2156.76953125 MiB. Minimum: 2027.7265625 MiB against2048 MiB, short by20.2734375 MiB. The advisory values around2300 MiB did not guarantee headroom during execution.
- First invalid resource observation at parent3387.7222 ms; control-stall ended at3430.0494 ms with HOST_INVALID. CPUs12; all5 recorded power queries were online.51 resource observations retained.
- control-healthy passed and its raw replay passed. control-stall was host-aborted before emitting any control messages or exercising its required descendant/stall path. Its original failures remain CONTROL_OUTCOME_OR_CLOSURE, DESCENDANT_NOT_EXERCISED and RAW_REPLAY:CHILD_RAW_EOF. These do not establish a new precision-driver defect: the HTTP driver had not been created/exercised.
- 2 cells executed:1 passed,1 host-aborted;12 unexecuted, including HTTP and all overhead work. V17 dispatch timing and CPU cost remain untested physically.
- Both case artifacts report verified zero-active-process Job cleanup, root exit, joined native shim/readers, zero pending RPC/timers/subscriptions and no cleanup faults. The aborted case used forced Job termination. This is evidence for these two owned Jobs, not a global process census.

## Evidence verification

Verified304 packet pins, all13 saved manifest-listed run artifact hashes, exact packet/receipt/attempt/registration/manual-invocation lineage and both terminal journals. Recomputed both case evaluations including the original raw-replay rejection; saved results match. Packet SHA256 6a6c7066531dc647dda6453c804587b9437185a19ff5f3caef90c93981125637. Receipt SHA256 865d207991b3223bdd46c66c3cf261243b338d3329a92614d56893f2f33d6a70. The single authorized attempt is consumed and exactly one owner measure invocation is recorded.

The frozen full-run verifier requires all14 case intents and cannot accept this incomplete run. This bounded result review verifies the artifacts present; it does not bypass missing-cell or raw-replay gates. No artifact, failed case, source, test, threshold or receipt was changed. No new native/helper/preflight/measurement execution, retry, rebuild, services/app action, commit or push occurred.

## Next action

Do not rerun this launcher or reuse its receipt. First obtain more RAM headroom (roughly3GiB available before launching is advisable, while the unchanged mandatory gate remains2GiB throughout). The saved observations do not identify which application caused the transient drop, so no application was stopped and no OS policy was changed. Once headroom is feasible, prepare and review a fresh registration preserving this consumed evidence and unchanged source/gates, then obtain separate authorization for one new manual attempt. No implementation correction is justified by this run alone.

Prior V16 screen2 dispatch-p99 failure remains historical evidence; the V17 driver has not yet established an improvement. All acceptance/productionCalibrated flags remain false. M4 numerical/workflow qualification, M5 performance/accessibility, M6 security/reliability and M7 production rehearsal remain open.

Audit: docs/audit/region-lab-stage9-m4-v17-result-20261212/. Work is uncommitted; review claim released.
