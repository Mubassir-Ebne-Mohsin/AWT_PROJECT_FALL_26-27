import { performance } from 'node:perf_hooks';
import { ensureR2, finiteR2, parsePowerStatusOutputV2, resourceGateR2 } from './timing-r2-core.mjs';
import { isVerifiedExitProofR2 } from './timing-r2-host-sampler.mjs';
import { MAX_CONTROL_LINE_BYTES_V3 } from './timing-r2-win32-broker-client-v3.mjs';

export const PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2 = 13;
export const PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2 = 6;

export const PHASE3_ORDERED_CHECK_SPECS_R2 = Object.freeze([
  Object.freeze({
    order: 1,
    id: 'mode_isolation_production_rejects_test_profiles_and_hooks',
    brokerMode: '--mode=power-status-v2',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 0,
    expectedPreLaunchRejectedRpcs: 5,
  }),
  Object.freeze({
    order: 2,
    id: 'helper_sha256_mismatch_fails_closed',
    brokerMode: '--mode=power-status-v2',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 0,
    expectedPreLaunchRejectedRpcs: 1,
  }),
  Object.freeze({
    order: 3,
    id: 'helper_unexpected_args_exit2',
    brokerMode: '--mode=controlled-self-test-v2',
    profile: 'test_helper_unexpected_args',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 1,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 4,
    id: 'fixture_malformed_output_and_stderr',
    brokerMode: '--mode=controlled-self-test-v2',
    profile: 'test_helper_nonzero_exit_and_malformed_output',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 1,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 5,
    id: 'fixture_oversize_output_1024b_cap',
    brokerMode: '--mode=controlled-self-test-v2',
    profile: 'test_helper_oversize_output',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 1,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 6,
    id: 'fixture_offline_and_unknown_tokens',
    brokerMode: '--mode=controlled-self-test-v2',
    profiles: Object.freeze(['test_helper_offline_parsing_fixture', 'test_helper_unknown_parsing_fixture']),
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 2,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 7,
    id: 'containment_pre_resume_and_assign_rollback',
    brokerMode: '--mode=controlled-self-test-v2',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 2,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 8,
    id: 'containment_grandchild_and_no_breakaway',
    brokerMode: '--mode=controlled-self-test-v2',
    profiles: Object.freeze(['test_spawn_grandchild_and_exit_root', 'test_breakaway_attempt']),
    expectedFailClosedOutcome: false,
    expectedChildLaunches: 2,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 9,
    id: 'containment_near_cutoff_multijob_clamping',
    brokerMode: '--mode=controlled-self-test-v2',
    profile: 'test_slow_exit_for_cutoff',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 2,
    expectedPreLaunchRejectedRpcs: 0,
  }),
  Object.freeze({
    order: 10,
    id: 'containment_4096b_framing_and_stdin_eof',
    brokerMode: '--mode=controlled-self-test-v2',
    expectedFailClosedOutcome: true,
    expectedChildLaunches: 2,
    expectedPreLaunchRejectedRpcs: 0,
  }),
]);

function flipLastHexChar(sha) {
  const last = sha.slice(-1);
  return sha.slice(0, -1) + (last === '0' ? '1' : '0');
}

function waitForBrokerExitBounded({ broker, deadlineAt, now, setTimer, clearTimer }) {
  if (broker.exited) {
    return Promise.resolve({ exited: true, exitCode: broker.exitCode, exitSignal: broker.exitSignal, timedOut: false });
  }
  const remMs = Math.max(1, Math.ceil(Math.min(5000, Math.max(0, deadlineAt - now()))));
  return new Promise((resolve) => {
    let settled = false;
    const t = setTimer(() => {
      if (settled) return;
      settled = true;
      resolve({ exited: broker.exited, exitCode: broker.exitCode, exitSignal: broker.exitSignal, timedOut: !broker.exited });
    }, remMs);
    Promise.resolve(broker.exitPromise).then(
      () => {
        if (settled) return;
        settled = true;
        clearTimer(t);
        resolve({ exited: broker.exited, exitCode: broker.exitCode, exitSignal: broker.exitSignal, timedOut: false });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimer(t);
        resolve({ exited: broker.exited, exitCode: broker.exitCode, exitSignal: broker.exitSignal, timedOut: !broker.exited });
      },
    );
  });
}

function createCheckTrackerR2({
  checkId,
  createBrokerClient,
  receipt,
  helperBinarySha256,
  now,
  timeOrigin,
  setTimer,
  clearTimer,
}) {
  const counts = {
    actualChildLaunches: 0,
    actualPreLaunchRejectedRpcs: 0,
  };
  const trackedBrokers = [];

  const classifyLaunchReply = (reply) => {
    if (!reply || typeof reply !== 'object') return;
    if (reply.ok === true && Number.isSafeInteger(reply.pid) && reply.pid > 0) {
      counts.actualChildLaunches += 1;
      return;
    }
    // Exact C# HandleLaunch simulateAssignFailure rollback (timing-r2-win32-job-broker-v3.cs:1437-1443):
    // CreateProcessW spawned a suspended child (pid > 0) before AssignProcessToJobObject failed/rolled back.
    if (
      reply.ok === false &&
      Number.isSafeInteger(reply.pid) &&
      reply.pid > 0 &&
      (reply.rolledBack === true || reply.reason === 'ASSIGN_TO_JOB_FAILED_ROLLED_BACK')
    ) {
      counts.actualChildLaunches += 1;
      return;
    }
    if (reply.ok === false) {
      counts.actualPreLaunchRejectedRpcs += 1;
    }
  };

  const openBroker = async ({
    mode,
    sessionId,
    expectedHelperBinarySha256 = helperBinarySha256,
  }) => {
    const broker = createBrokerClient({
      mode,
      receipt,
      expectedHelperBinarySha256,
    });
    const record = {
      sessionId,
      mode,
      broker,
      shutdownProof: null,
      emergencyExitVerified: false,
      closedCleanly: false,
    };
    trackedBrokers.push(record);

    // Non-invasive transport-level RPC accounting on the actual broker instance.
    let sendRpcObservedInLaunch = false;
    if (typeof broker.sendRpc === 'function') {
      const origSendRpc = broker.sendRpc.bind(broker);
      broker.sendRpc = async (payload, opts) => {
        if (payload && payload.type === 'launch') {
          sendRpcObservedInLaunch = true;
          const reply = await origSendRpc(payload, opts);
          classifyLaunchReply(reply);
          return reply;
        }
        return origSendRpc(payload, opts);
      };
    }
    if (typeof broker.launchContainedQuery === 'function') {
      const origLaunch = broker.launchContainedQuery.bind(broker);
      broker.launchContainedQuery = async (opts) => {
        sendRpcObservedInLaunch = false;
        try {
          const handle = await origLaunch(opts);
          if (!sendRpcObservedInLaunch) {
            counts.actualChildLaunches += 1;
          }
          return handle;
        } catch (err) {
          if (!sendRpcObservedInLaunch && err?.brokerReply) {
            classifyLaunchReply(err.brokerReply);
          }
          throw err;
        }
      };
    }

    broker.start();
    await broker.hello(sessionId);
    return record;
  };

  const shutdownRecord = async (record, { cleanupDeadlineEpochMs }) => {
    if (record.closedCleanly) {
      return record.shutdownProof;
    }
    try {
      const res = await record.broker.shutdown({ cleanupDeadlineEpochMs });
      const activeIds = record.broker.activeJobIds instanceof Set ? [...record.broker.activeJobIds] : [];
      const unresolvedIds = [...new Set([...(Array.isArray(res?.unresolvedJobIds) ? res.unresolvedJobIds : []), ...activeIds])];
      const ok = Boolean(res?.cleanupComplete === true && res?.exited === true && unresolvedIds.length === 0);
      record.shutdownProof = {
        cleanupComplete: ok,
        exited: Boolean(res?.exited === true),
        exitCode: res?.exitCode ?? record.broker.exitCode ?? null,
        unresolvedIds,
        unresolvedContainers: ok ? 0 : Math.max(1, unresolvedIds.length),
        reason: ok ? null : res?.protocolFault?.reason ?? (res?.exited ? 'BROKER_SHUTDOWN_INCOMPLETE' : 'BROKER_NOT_EXITED'),
      };
      record.closedCleanly = ok;
      return record.shutdownProof;
    } catch (err) {
      const activeIds = record.broker.activeJobIds instanceof Set ? [...record.broker.activeJobIds] : [];
      record.shutdownProof = {
        cleanupComplete: false,
        exited: Boolean(record.broker.exited),
        exitCode: record.broker.exitCode ?? null,
        unresolvedIds: activeIds,
        unresolvedContainers: Math.max(1, activeIds.length),
        reason: err?.message ?? 'BROKER_SHUTDOWN_THREW',
      };
      return record.shutdownProof;
    }
  };

  const finalizeCheckCleanup = async ({ cleanupDeadlineEpochMs }) => {
    if (trackedBrokers.length === 0) {
      return {
        cleanupComplete: true,
        noOwnedResources: true,
        unresolvedContainers: 0,
        unresolvedIds: [],
        reason: null,
      };
    }
    const unresolvedIds = new Set();
    let anonymousUnresolved = 0;
    const reasons = [];

    for (const rec of trackedBrokers) {
      if (rec.emergencyExitVerified && rec.broker.exited) {
        rec.closedCleanly = true;
        continue;
      }
      if (!rec.closedCleanly) {
        await shutdownRecord(rec, { cleanupDeadlineEpochMs });
      }
      if (!rec.closedCleanly) {
        const sp = rec.shutdownProof;
        const ids = Array.isArray(sp?.unresolvedIds) ? sp.unresolvedIds : [];
        for (const id of ids) unresolvedIds.add(id);
        if (ids.length === 0) anonymousUnresolved += Math.max(1, sp?.unresolvedContainers ?? 1);
        reasons.push(sp?.reason ?? `BROKER_CLEANUP_INCOMPLETE_${rec.sessionId}`);
      }
    }

    const totalUnresolved = unresolvedIds.size + anonymousUnresolved;
    const cleanupComplete = totalUnresolved === 0 && reasons.length === 0;
    return {
      cleanupComplete,
      noOwnedResources: false,
      unresolvedContainers: totalUnresolved,
      unresolvedIds: [...unresolvedIds],
      reason: cleanupComplete ? null : [...new Set(reasons)].join(';'),
    };
  };

  const makeCleanupEpoch = (deadlineAt) =>
    timeOrigin + (finiteR2(deadlineAt) ? Math.min(now() + 5000, deadlineAt) : now() + 5000);

  return {
    checkId,
    counts,
    trackedBrokers,
    openBroker,
    shutdownRecord,
    finalizeCheckCleanup,
    makeCleanupEpoch,
    onAbort: async (ctx) => {
      const cutoffEpoch = finiteR2(ctx?.cleanupDeadlineEpochMs)
        ? ctx.cleanupDeadlineEpochMs
        : timeOrigin + now() + 5000;
      return finalizeCheckCleanup({ cleanupDeadlineEpochMs: cutoffEpoch });
    },
  };
}

async function runContainedJobAndVerify({
  broker,
  scopeId,
  profile,
  role = 'phase3-fixture',
  generation = 'stageb-p3',
  onPreResume = null,
  simulateAssignFailure = false,
  deadlineAt,
  now,
  timeOrigin,
  terminateBeforeVerify = false,
  waitForCompletion = true,
}) {
  let stdout = '';
  let stderr = '';
  const handle = await broker.launchContainedQuery({
    scopeId,
    profile,
    role,
    generation,
    onPreResume,
    simulateAssignFailure,
    deadlineAt,
    onChunk: (stream, text) => {
      if (stream === 'stdout') stdout += text;
      else if (stream === 'stderr') stderr += text;
    },
  });

  let completion = null;
  if (waitForCompletion) {
    completion = await handle.completion;
  }

  let terminateReply = null;
  if (terminateBeforeVerify) {
    terminateReply = await handle.terminateOwnedTree({ deadlineAt });
  }

  const verifyProof = await handle.verifyExited({ deadlineAt });
  const exitVerified = isVerifiedExitProofR2(verifyProof, {
    now,
    deadlineAt,
    timeOrigin,
  });
  return {
    handle,
    stdout,
    stderr,
    completion,
    terminateReply,
    verifyProof,
    exitVerified,
  };
}

/**
 * Builds the 10 ordered Stage B Phase 3 controlled-fixture & containment native check adapters
 * derived directly from pinned timing-r2-win32-job-broker-v3.cs.
 *
 * Strictly zero hardcoded pass counts:
 * - actualChildLaunches & actualPreLaunchRejectedRpcs are observed directly from the broker client transport.
 * - Each check provides a real onAbort(ctx) cleanup hook returning authentic affirmative/negative proofs
 *   derived from broker.shutdown(...) and broker.activeJobIds.
 */
export function buildStageBPhase3NativeChecksR2({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  ensureR2(typeof createBrokerClient === 'function', 'PHASE3_BROKER_FACTORY_REQUIRED');
  ensureR2(typeof helperBinarySha256 === 'string' && /^[a-f0-9]{64}$/.test(helperBinarySha256), 'PHASE3_HELPER_SHA_REQUIRED');

  const buildCheck = (spec, executor) => {
    let activeTracker = null;
    let aborted = false;
    return {
      ...spec,
      run: async ({ deadlineAt }) => {
        aborted = false;
        const tracker = createCheckTrackerR2({
          checkId: spec.id,
          createBrokerClient,
          receipt,
          helperBinarySha256,
          now,
          timeOrigin,
          setTimer,
          clearTimer,
        });
        activeTracker = tracker;
        let result;
        try {
          result = await executor({ tracker, deadlineAt });
        } catch (err) {
          if (aborted) throw err;
          const cleanup = await tracker.finalizeCheckCleanup({
            cleanupDeadlineEpochMs: tracker.makeCleanupEpoch(deadlineAt),
          });
          return {
            passed: false,
            observedReason: err?.message ?? 'CHECK_EXECUTION_ERROR',
            actualChildLaunches: tracker.counts.actualChildLaunches,
            actualPreLaunchRejectedRpcs: tracker.counts.actualPreLaunchRejectedRpcs,
            unresolvedContainers: cleanup.unresolvedContainers,
            cleanupComplete: cleanup.cleanupComplete,
            evidence: {
              error: err?.message ?? String(err),
              cleanup,
            },
          };
        }
        const cleanup = await tracker.finalizeCheckCleanup({
          cleanupDeadlineEpochMs: tracker.makeCleanupEpoch(deadlineAt),
        });
        const passed = Boolean(result.passed === true && cleanup.cleanupComplete === true && cleanup.unresolvedContainers === 0);
        return {
          passed,
          observedReason: passed
            ? result.observedReason ?? null
            : cleanup.cleanupComplete
              ? result.observedReason ?? 'CHECK_ASSERTION_FAILED'
              : cleanup.reason ?? 'CHECK_CLEANUP_INCOMPLETE',
          actualChildLaunches: tracker.counts.actualChildLaunches,
          actualPreLaunchRejectedRpcs: tracker.counts.actualPreLaunchRejectedRpcs,
          unresolvedContainers: cleanup.unresolvedContainers,
          cleanupComplete: cleanup.cleanupComplete,
          evidence: {
            ...(result.evidence ?? {}),
            cleanup,
          },
        };
      },
      onAbort: async (ctx) => {
        aborted = true;
        if (!activeTracker) {
          return {
            cleanupComplete: true,
            noOwnedResources: true,
            unresolvedContainers: 0,
            unresolvedIds: [],
            reason: null,
          };
        }
        return activeTracker.onAbort(ctx);
      },
    };
  };

  // Check 1: Production mode rejects test profiles, fault hooks, and arbitrary command keys (0 launches, 5 rejected RPCs)
  const check1 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[0], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'power-status-v2',
      sessionId: 'stageb-p3-c1-mode-isolation',
    });
    const probeReqs = [
      { req: { type: 'launch', scopeId: 'c1-p1', profile: 'test_helper_offline_parsing_fixture' }, expectedReason: 'WORKLOAD_NOT_ALLOWED' },
      { req: { type: 'launch', scopeId: 'c1-p2', profile: 'test_spawn_grandchild_and_exit_root' }, expectedReason: 'WORKLOAD_NOT_ALLOWED' },
      { req: { type: 'launch', scopeId: 'c1-p3', profile: 'power_status_v2_exact', simulateAssignFailure: true }, expectedReason: 'FAULT_HOOK_FORBIDDEN_IN_MODE' },
      { req: { type: 'launch', scopeId: 'c1-p4', profile: 'power_status_v2_exact', executable: 'cmd.exe' }, expectedReason: 'ARBITRARY_COMMAND_FORBIDDEN' },
      { req: { type: 'launch', scopeId: 'c1-p5', profile: 'power_status_v2_exact', command: 'whoami' }, expectedReason: 'ARBITRARY_COMMAND_FORBIDDEN' },
    ];
    const replies = [];
    let allMatched = true;
    for (const p of probeReqs) {
      const reply = await rec.broker.sendRpc(p.req, { deadlineAt });
      const okRejected = reply?.ok === false && reply?.reason === p.expectedReason;
      if (!okRejected) allMatched = false;
      replies.push({ scopeId: p.req.scopeId, expectedReason: p.expectedReason, ok: reply?.ok ?? null, reason: reply?.reason ?? null });
    }
    return {
      passed: allMatched,
      observedReason: allMatched ? 'PRODUCTION_MODE_ISOLATION_VERIFIED' : 'PRODUCTION_MODE_ISOLATION_MISMATCH',
      evidence: { replies },
    };
  });

  // Check 2: Helper SHA-256 mismatch fails closed pre-launch (0 launches, 1 rejected RPC)
  const check2 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[1], async ({ tracker, deadlineAt }) => {
    const wrongHelperSha = flipLastHexChar(helperBinarySha256);
    const rec = await tracker.openBroker({
      mode: 'power-status-v2',
      sessionId: 'stageb-p3-c2-helper-sha-mismatch',
      expectedHelperBinarySha256: wrongHelperSha,
    });
    const reply = await rec.broker.sendRpc(
      { type: 'launch', scopeId: 'c2-sha-mismatch', profile: 'power_status_v2_exact' },
      { deadlineAt },
    );
    const matched = reply?.ok === false && reply?.reason === 'HELPER_BINARY_SHA256_MISMATCH';
    return {
      passed: matched,
      observedReason: matched ? 'HELPER_BINARY_SHA256_MISMATCH' : `UNEXPECTED_REPLY:${reply?.reason ?? reply?.ok}`,
      evidence: { wrongHelperSha, reply },
    };
  });

  // Check 3: Real helper invoked with unexpected args exits with code 2 (1 launch, 0 rejected RPCs)
  const check3 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[2], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c3-unexpected-args',
    });
    const run = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c3-unexpected-args',
      profile: 'test_helper_unexpected_args',
      deadlineAt,
      now,
      timeOrigin,
    });
    const parsed = parsePowerStatusOutputV2({
      exitCode: run.completion?.exitCode,
      stdout: run.stdout,
      stderr: run.stderr,
      outputBudgetExceeded: run.completion?.outputBudgetExceeded === true,
    });
    const passed = Boolean(
      run.completion?.exitCode === 2 &&
        parsed.ok === false &&
        parsed.reason === 'HOST_QUERY_FAILED' &&
        run.exitVerified === true,
    );
    return {
      passed,
      observedReason: passed ? 'HELPER_UNEXPECTED_ARGS_EXIT2_VERIFIED' : `UNEXPECTED_EXIT:${run.completion?.exitCode}`,
      evidence: { exitCode: run.completion?.exitCode, parsed, exitVerified: run.exitVerified },
    };
  });

  // Check 4: Malformed output & non-empty stderr fail-closed (1 launch, 0 rejected RPCs)
  const check4 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[3], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c4-malformed-output',
    });
    const run = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c4-malformed',
      profile: 'test_helper_nonzero_exit_and_malformed_output',
      deadlineAt,
      now,
      timeOrigin,
    });
    const parsed = parsePowerStatusOutputV2({
      exitCode: run.completion?.exitCode,
      stdout: run.stdout,
      stderr: run.stderr,
      outputBudgetExceeded: run.completion?.outputBudgetExceeded === true,
    });
    const parsedZeroExitCheck = parsePowerStatusOutputV2({
      exitCode: 0,
      stdout: run.stdout,
      stderr: run.stderr,
      outputBudgetExceeded: false,
    });
    const passed = Boolean(
      run.completion?.exitCode !== 0 &&
        run.stderr.length > 0 &&
        parsed.ok === false &&
        parsedZeroExitCheck.ok === false &&
        run.exitVerified === true,
    );
    return {
      passed,
      observedReason: passed ? 'MALFORMED_AND_STDERR_REJECTED' : 'MALFORMED_OUTPUT_NOT_REJECTED',
      evidence: { exitCode: run.completion?.exitCode, parsed, parsedZeroExitCheck, exitVerified: run.exitVerified },
    };
  });

  // Check 5: Oversize output 1024B cap enforced fail-closed (1 launch, 0 rejected RPCs)
  const check5 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[4], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c5-oversize-output',
    });
    const run = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c5-oversize',
      profile: 'test_helper_oversize_output',
      deadlineAt,
      now,
      timeOrigin,
    });
    const parsed = parsePowerStatusOutputV2({
      exitCode: run.completion?.exitCode,
      stdout: run.stdout,
      stderr: run.stderr,
      outputBudgetExceeded: run.completion?.outputBudgetExceeded === true,
    });
    const passed = Boolean(
      run.completion?.outputBudgetExceeded === true &&
        (run.completion?.outputBytes ?? 0) <= 1024 &&
        parsed.ok === false &&
        parsed.reason === 'QUERY_OUTPUT_BUDGET' &&
        run.exitVerified === true,
    );
    return {
      passed,
      observedReason: passed ? 'QUERY_OUTPUT_BUDGET' : 'OVERSIZE_OUTPUT_CAP_FAILED',
      evidence: {
        outputBytes: run.completion?.outputBytes ?? null,
        outputBudgetExceeded: run.completion?.outputBudgetExceeded === true,
        parsed,
        exitVerified: run.exitVerified,
      },
    };
  });

  // Check 6: Offline and Unknown parsing fixtures (2 launches, 0 rejected RPCs)
  const check6 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[5], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c6-offline-unknown',
    });
    const offRun = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c6-offline',
      profile: 'test_helper_offline_parsing_fixture',
      deadlineAt,
      now,
      timeOrigin,
    });
    const offParsed = parsePowerStatusOutputV2({
      exitCode: offRun.completion?.exitCode,
      stdout: offRun.stdout,
      stderr: offRun.stderr,
      outputBudgetExceeded: offRun.completion?.outputBudgetExceeded === true,
    });
    const offGate = resourceGateR2({ availableMiB: 4096, logicalCpus: 4, acPower: offParsed.acPower });

    const unkRun = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c6-unknown',
      profile: 'test_helper_unknown_parsing_fixture',
      deadlineAt,
      now,
      timeOrigin,
    });
    const unkParsed = parsePowerStatusOutputV2({
      exitCode: unkRun.completion?.exitCode,
      stdout: unkRun.stdout,
      stderr: unkRun.stderr,
      outputBudgetExceeded: unkRun.completion?.outputBudgetExceeded === true,
    });
    const unkGateAfterTrue = resourceGateR2(
      { availableMiB: 4096, logicalCpus: 4, acPower: unkParsed.acPower },
      { preflightPower: true },
    );

    const passed = Boolean(
      offParsed.ok === true &&
        offParsed.acPower === false &&
        offGate.allowed === false &&
        offRun.exitVerified === true &&
        unkParsed.ok === true &&
        unkParsed.acPower === null &&
        unkGateAfterTrue.allowed === false &&
        unkGateAfterTrue.powerUnverified === true &&
        unkRun.exitVerified === true,
    );
    return {
      passed,
      observedReason: passed ? 'OFFLINE_AND_UNKNOWN_GATES_VERIFIED' : 'OFFLINE_OR_UNKNOWN_GATE_MISMATCH',
      evidence: { offParsed, offGate, unkParsed, unkGateAfterTrue },
    };
  });

  // Check 7: Pre-resume rejection rollback + simulateAssignFailure rollback (2 launches, 0 rejected RPCs)
  const check7 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[6], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c7-rollback',
    });

    let preResumeRolledBack = false;
    let preResumeReason = null;
    try {
      await rec.broker.launchContainedQuery({
        scopeId: 'c7-pre-resume-reject',
        profile: 'test_power_status_v2_exact',
        role: 'phase3-fixture',
        generation: 'stageb-p3',
        deadlineAt,
        onPreResume: async () => {
          throw new Error('TIMING_R2_SYNTHETIC_PRE_RESUME_REJECT');
        },
      });
    } catch (err) {
      preResumeRolledBack = err?.rolledBack === true && err?.verified === true;
      preResumeReason = err?.message ?? null;
    }

    let assignRolledBack = false;
    let assignReply = null;
    try {
      await rec.broker.launchContainedQuery({
        scopeId: 'c7-assign-failure',
        profile: 'test_power_status_v2_exact',
        role: 'phase3-fixture',
        generation: 'stageb-p3',
        simulateAssignFailure: true,
        deadlineAt,
      });
    } catch (err) {
      assignReply = err?.brokerReply ?? null;
      assignRolledBack = Boolean(
        assignReply?.ok === false &&
          assignReply?.rolledBack === true &&
          assignReply?.verified === true &&
          assignReply?.rootExited === true &&
          Array.isArray(assignReply?.remainingPids) &&
          assignReply.remainingPids.length === 0 &&
          assignReply?.reason === 'ASSIGN_TO_JOB_FAILED_ROLLED_BACK',
      );
    }

    const passed = Boolean(preResumeRolledBack && assignRolledBack && rec.broker.activeJobIds.size === 0);
    return {
      passed,
      observedReason: passed ? 'PRE_RESUME_AND_ASSIGN_ROLLBACK_VERIFIED' : 'ROLLBACK_VERIFICATION_FAILED',
      evidence: { preResumeRolledBack, preResumeReason, assignRolledBack, assignReply },
    };
  });

  // Check 8: Grandchild termination + no-breakaway containment (2 launches, 0 rejected RPCs)
  const check8 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[7], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c8-containment',
    });

    const gcRun = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c8-grandchild',
      profile: 'test_spawn_grandchild_and_exit_root',
      deadlineAt,
      now,
      timeOrigin,
      terminateBeforeVerify: true,
    });
    const gcMatched = /GRANDCHILD_PID=\d+/.test(gcRun.stdout);

    const brRun = await runContainedJobAndVerify({
      broker: rec.broker,
      scopeId: 'c8-breakaway',
      profile: 'test_breakaway_attempt',
      deadlineAt,
      now,
      timeOrigin,
      terminateBeforeVerify: true,
    });
    const breakawayDenied = /BREAKAWAY_OK=0/.test(brRun.stdout);

    const passed = Boolean(
      gcMatched &&
        gcRun.terminateReply?.ok === true &&
        gcRun.exitVerified === true &&
        breakawayDenied &&
        brRun.terminateReply?.ok === true &&
        brRun.exitVerified === true,
    );
    return {
      passed,
      observedReason: passed ? 'GRANDCHILD_AND_NO_BREAKAWAY_VERIFIED' : 'CONTAINMENT_CHECK_FAILED',
      evidence: {
        gcMatched,
        gcExitVerified: gcRun.exitVerified,
        breakawayDenied,
        brExitVerified: brRun.exitVerified,
      },
    };
  });

  // Check 9: Near-cutoff multi-job clamping with 2 concurrent slow jobs (2 launches, 0 rejected RPCs)
  const check9 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[8], async ({ tracker, deadlineAt }) => {
    const rec = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c9-multijob-cutoff',
    });

    const h1 = await rec.broker.launchContainedQuery({
      scopeId: 'c9-slow-1',
      profile: 'test_slow_exit_for_cutoff',
      role: 'phase3-fixture',
      generation: 'stageb-p3',
      deadlineAt,
    });
    const h2 = await rec.broker.launchContainedQuery({
      scopeId: 'c9-slow-2',
      profile: 'test_slow_exit_for_cutoff',
      role: 'phase3-fixture',
      generation: 'stageb-p3',
      deadlineAt,
    });

    const cutoffEpochMs = timeOrigin + Math.min(now() + 4500, finiteR2(deadlineAt) ? deadlineAt : now() + 4500);
    const cutoffReply = await rec.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: cutoffEpochMs });
    const cutoffRepeat = await rec.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: cutoffEpochMs + 60000 });

    const [t1, t2] = await Promise.all([
      h1.terminateOwnedTree({ cleanupDeadlineEpochMs: cutoffEpochMs }),
      h2.terminateOwnedTree({ cleanupDeadlineEpochMs: cutoffEpochMs }),
    ]);
    const [v1, v2] = await Promise.all([
      h1.verifyExited({ cleanupDeadlineEpochMs: cutoffEpochMs }),
      h2.verifyExited({ cleanupDeadlineEpochMs: cutoffEpochMs }),
    ]);
    const ok1 = isVerifiedExitProofR2(v1, { now, cleanupDeadlineEpochMs: cutoffEpochMs, timeOrigin });
    const ok2 = isVerifiedExitProofR2(v2, { now, cleanupDeadlineEpochMs: cutoffEpochMs, timeOrigin });

    const passed = Boolean(
      cutoffReply?.ok === true &&
        cutoffRepeat?.alreadyLocked === true &&
        t1?.ok === true &&
        t2?.ok === true &&
        ok1 &&
        ok2 &&
        rec.broker.activeJobIds.size === 0,
    );
    return {
      passed,
      observedReason: passed ? 'MULTIJOB_CLEANUP_CUTOFF_CLAMPING_VERIFIED' : 'MULTIJOB_CUTOFF_FAILED',
      evidence: { cutoffReply, cutoffRepeat, ok1, ok2 },
    };
  });

  // Check 10: 4096B control framing fault + stdin EOF emergency cleanup (2 launches, 0 rejected RPCs)
  const check10 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[9], async ({ tracker, deadlineAt }) => {
    // 10a: Broker A - launch 1 slow job, test client >4096B guard + raw broker >4096B fatal exit
    const recA = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c10a-4096b-framing',
    });
    await recA.broker.launchContainedQuery({
      scopeId: 'c10a-slow',
      profile: 'test_slow_exit_for_cutoff',
      role: 'phase3-fixture',
      generation: 'stageb-p3',
      deadlineAt,
    });

    let clientOversizeRejected = false;
    try {
      await recA.broker.sendRpc({ type: 'noop', pad: 'x'.repeat(MAX_CONTROL_LINE_BYTES_V3 + 64) }, { deadlineAt });
    } catch (err) {
      clientOversizeRejected = err?.message === 'TIMING_R2_CONTROL_LINE_TOO_LARGE';
    }

    // Write raw >4096B frame to exercise broker immediate byte-4097 rejection + EmergencyCleanupAllJobs.
    recA.broker.child.stdin.write('A'.repeat(MAX_CONTROL_LINE_BYTES_V3 + 16) + '\n');
    const exitA = await waitForBrokerExitBounded({ broker: recA.broker, deadlineAt, now, setTimer, clearTimer });
    const framingFatalOk = Boolean(
      clientOversizeRejected &&
        exitA.exited === true &&
        !exitA.timedOut &&
        recA.broker.protocolFault?.reason === 'CONTROL_LINE_TOO_LARGE',
    );
    if (framingFatalOk) {
      recA.emergencyExitVerified = true;
    }

    // 10b: Broker B - launch 1 slow job, close stdin for EOF, verify EmergencyCleanupAllJobs + clean exit 0
    const recB = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c10b-stdin-eof',
    });
    await recB.broker.launchContainedQuery({
      scopeId: 'c10b-slow',
      profile: 'test_slow_exit_for_cutoff',
      role: 'phase3-fixture',
      generation: 'stageb-p3',
      deadlineAt,
    });
    recB.broker.destroyStdinForEof();
    const exitB = await waitForBrokerExitBounded({ broker: recB.broker, deadlineAt, now, setTimer, clearTimer });
    const eofCleanupOk = Boolean(exitB.exited === true && !exitB.timedOut && exitB.exitCode === 0);
    if (eofCleanupOk) {
      recB.emergencyExitVerified = true;
    }

    const passed = framingFatalOk && eofCleanupOk;
    return {
      passed,
      observedReason: passed ? 'FRAMING_4096B_AND_STDIN_EOF_VERIFIED' : 'FRAMING_OR_EOF_CLEANUP_FAILED',
      evidence: {
        clientOversizeRejected,
        framingFatalReason: recA.broker.protocolFault?.reason ?? null,
        exitA,
        exitB,
      },
    };
  });

  return [check1, check2, check3, check4, check5, check6, check7, check8, check9, check10];
}
