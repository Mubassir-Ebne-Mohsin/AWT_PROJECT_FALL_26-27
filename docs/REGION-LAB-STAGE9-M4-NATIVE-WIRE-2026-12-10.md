# Stage 9 M4: bounded native-message integration checkpoint

2026-12-10. **The JavaScript native-message adapter and its watchdog integration are implemented and verified with injected I/O. The Windows control host is not implemented or physically qualified. M4 remains ACTIVE; Stage 9 remains INCOMPLETE.**

## Implemented scope

Three additive files under calibration/region-lab/stage9-qualification:

- native-job-wire-v6.mjs: bounded NDJSON protocol with strict UTF-8, 16 KiB frames/64 KiB input chunks, at most 16 pending commands, 10,000-command ceiling and bounded retained faults. It binds every request/reply to nonce, run, profile hash, request ID, method and declared mapped clock domain. Opaque native Job tokens map to private in-process handle objects. There is no destructive PID API.
- watched-native-session-v6.mjs: connects that adapter to the existing held-Job port and parent watchdog. Cleanup requires drained frames, zero pending writes, channel closure and subscription teardown; sourceLifecycleClosed never implies physical acceptance.
- native-job-wire-v6.test.mjs: 23 injected regressions covering ordered launch, fragmented messages, foreign scope/profile/handles, clock/method mismatch, original-deadline timeout and late replies, duplicate frames, backpressure, oversized/malformed input, emergency dispatch, close timeout, trailing partial frames, uncertain snapshots and partial registration failure.

Timed-out commands stay unconfirmed. A late reply does not become a success; uncertain native state prevents release, and snapshots cannot manufacture a clean pending count. Bad local clocks allow only scoped best-effort emergency dispatch, explicitly unverified. The native clock-domain field is a wire contract requirement, not proof of a measured mapping. Physical construction rejects unconditionally. No native binaries or historical protocols were changed.

The frozen Stage 8 broker source supports a different qualified profile; its old receipt/qualification is not reused to launch this Node workload. The new adapter currently accepts injected I/O only. The native host, actual private launch binding and OS proof remain outstanding, as specified in [the native requirements](REGION-LAB-STAGE9-M4-WATCHDOG-NATIVE-BINDING-2026-12-10.md).

## Evidence and limits

The full serial suite passed **327/327 across 33 files**, with **82/82 ESM syntax checks**. Subsequent failure probing reproduced two leaked subscriptions if the third registration threw. That counterexample is retained in registration-initial-probe.log; the corrected constructor releases earlier registrations in reverse order. All **23/23 affected-module tests** and **11/11 syntax-valid faults** then passed/detected through assertion failures. The 79 earlier files remain byte-identical; their 305 tests passed in the full run. This establishes **305 preserved + 23 current = 328 disjoint passing tests**; it is not described as a second fresh 328-test full run.

Read-only frozen Stage 8 protocol verification passed. The previous inactive package still verifies all its 84 source/tool/guide, 315 runtime and 49 audit pins. Stage 8 controlled completion/productionCalibrated:false are unchanged. The earlier 14-case/1,297-field numerical agreement remains source/offline evidence, not new measured accuracy; low-success-sample limitations remain.

Audit: [verification](audit/region-lab-stage9-m4-native-wire-20261210/verification.json), [full suite](audit/region-lab-stage9-m4-native-wire-20261210/full-offline-suite.log), [final faults](audit/region-lab-stage9-m4-native-wire-20261210/fault-results.json), [inventory](audit/region-lab-stage9-m4-native-wire-20261210/source-inventory.json).

The [new inactive source-review packet](audit/region-lab-stage9-m4-native-wire-20261210/inactive-source-review-packet.json), SHA-256 b130d00a62bab0cdcf011d68278a167f65383cb3ec7f24d9fc0da5e6d3442196, pins the 82 sources and binds the prior runtime/evidence packet. It authorizes zero attempts and is not ready for physical execution review. No receipt/ledger or executable physical launcher was created.

## Remaining M4 work

1. Implement the Windows native control host/Node-profile launch and actual private transport, including kernel Job limits/accounting, late acquisition reconciliation, external immutable cutoffs, parent loss and broker/helper closure. Offline tests alone cannot prove those OS behaviors.
2. Assemble exact build/freeze and qualification bindings, then obtain the required separate execution authorization and qualify real hardware/clock/power/HTTP/observer behavior. Do not activate the current inactive packet.
3. Freeze a sufficient-sample extension matrix, obtain separate collection authorization, collect and analyze controlled evidence without automatic retry or best-run selection.
4. Verify isolated real-backend save/reopen, run/cancel, comparison and exports with real authentication. These workflows were not executed in this task.

No milestone advances. M5 performance/accessibility remains partial; M6 security/reliability and M7 production rehearsal remain pending. Solo author verification; no subagents or independent-review claim. No native compilation/loading, physical preflight/measurement, actual workload Workers, live HTTP/PostgreSQL, fitting, activation, owner-service changes, commit or push. All changes are uncommitted; source claim released.
