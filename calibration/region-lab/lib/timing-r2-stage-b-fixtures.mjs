import { performance } from 'node:perf_hooks';
import { ensureR2, finiteR2, parsePowerStatusOutputV2, resourceGateR2 } from './timing-r2-core.mjs';
import { isCleanupCutoffExpiredR2, isVerifiedExitProofR2 } from './timing-r2-host-sampler.mjs';
import { MAX_CONTROL_LINE_BYTES_V3 } from './timing-r2-win32-broker-client-v3.mjs';

export const PHASE3_TOTAL_EXPECTED_CHILD_LAUNCHES_R2 = 13;
export const PHASE3_TOTAL_EXPECTED_PRE_LAUNCH_REJECTED_RPCS_R2 = 6;

const CLEANUP_ONLY_RPC_TYPES = new Set(['terminate', 'verify', 'shutdown', 'set-cleanup-cutoff']);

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

function waitForBrokerExitBounded({ broker, deadlineAt, now, setTimer, clearTimer, onAbortSubscribe = null }) {
  if (broker.exited) {
    return Promise.resolve({
      exited: true,
      exitCode: broker.exitCode,
      exitSignal: broker.exitSignal,
      timedOut: false,
      aborted: false,
    });
  }
  const remMs = Math.max(1, Math.ceil(Math.min(5000, Math.max(0, deadlineAt - now()))));
  return new Promise((resolve) => {
    let settled = false;
    let unsubAbort = () => {};
    const finish = (val) => {
      if (settled) return;
      settled = true;
      clearTimer(t);
      unsubAbort();
      resolve(val);
    };
    const t = setTimer(() => {
      finish({
        exited: broker.exited,
        exitCode: broker.exitCode,
        exitSignal: broker.exitSignal,
        timedOut: !broker.exited,
        aborted: false,
      });
    }, remMs);
    if (typeof onAbortSubscribe === 'function') {
      unsubAbort = onAbortSubscribe(() => {
        finish({
          exited: broker.exited,
          exitCode: broker.exitCode,
          exitSignal: broker.exitSignal,
          timedOut: false,
          aborted: true,
        });
      });
    }
    Promise.resolve(broker.exitPromise).then(
      () =>
        finish({
          exited: broker.exited,
          exitCode: broker.exitCode,
          exitSignal: broker.exitSignal,
          timedOut: false,
          aborted: false,
        }),
      () =>
        finish({
          exited: broker.exited,
          exitCode: broker.exitCode,
          exitSignal: broker.exitSignal,
          timedOut: !broker.exited,
          aborted: false,
        }),
    );
  });
}

function makeAbortError(op) {
  const err = new Error(`TIMING_R2_CHECK_ABORTED:${op}`);
  err.checkAborted = true;
  return err;
}

function resolveCutoffAt(sharedCleanupDeadlineAt) {
  if (typeof sharedCleanupDeadlineAt === 'function') {
    const v = sharedCleanupDeadlineAt();
    return finiteR2(v) ? v : null;
  }
  return finiteR2(sharedCleanupDeadlineAt) ? sharedCleanupDeadlineAt : null;
}

function createCheckTrackerR2({
  checkId,
  createBrokerClient,
  verifyOwnedEmergencyExit = null,
  receipt,
  helperBinarySha256,
  now,
  timeOrigin,
  setTimer,
  clearTimer,
  externalAbortSignal = null,
  sharedCleanupDeadlineAt = null,
}) {
  const counts = {
    actualChildLaunches: 0,
    actualPreLaunchRejectedRpcs: 0,
  };
  const trackedBrokers = [];
  const abortListeners = new Set();
  const lateUnresolvedIds = new Set();
  const lateQuarantineReasons = new Set();
  let lateAnonymousDebt = 0;
  let inFlightOperations = 0;
  let lastAbortCleanupProof = null;
  const pendingQuarantines = new Set();

  // Monotonic per-run abort state (once aborted=true, NEVER resets; original cutoff is write-once immutable).
  const abortState = {
    aborted: false,
    abortedAt: null,
    reason: null,
    originalCleanupDeadlineAt: null,
    originalCleanupDeadlineEpochMs: null,
  };

  const lockOriginalCutoff = ({ cleanupDeadlineAt = null, cleanupDeadlineEpochMs = null } = {}) => {
    if (abortState.originalCleanupDeadlineEpochMs !== null) {
      return {
        cleanupDeadlineAt: abortState.originalCleanupDeadlineAt,
        cleanupDeadlineEpochMs: abortState.originalCleanupDeadlineEpochMs,
      };
    }
    const at = now();
    const extAt = resolveCutoffAt(sharedCleanupDeadlineAt);
    const candidateAt = finiteR2(cleanupDeadlineAt)
      ? Math.min(at + 5000, cleanupDeadlineAt)
      : finiteR2(cleanupDeadlineEpochMs)
        ? Math.min(at + 5000, cleanupDeadlineEpochMs - timeOrigin)
        : finiteR2(extAt)
          ? Math.min(at + 5000, extAt)
          : at + 5000;
    const candidateEpoch = finiteR2(cleanupDeadlineEpochMs)
      ? Math.min(timeOrigin + candidateAt, cleanupDeadlineEpochMs)
      : timeOrigin + candidateAt;
    abortState.originalCleanupDeadlineAt = candidateAt;
    abortState.originalCleanupDeadlineEpochMs = candidateEpoch;
    return {
      cleanupDeadlineAt: candidateAt,
      cleanupDeadlineEpochMs: candidateEpoch,
    };
  };

  const markAborted = ({ reason = 'CHECK_ABORTED', cleanupDeadlineAt = null, cleanupDeadlineEpochMs = null } = {}) => {
    const cutoff = lockOriginalCutoff({ cleanupDeadlineAt, cleanupDeadlineEpochMs });
    if (abortState.aborted) return cutoff;
    abortState.aborted = true;
    abortState.abortedAt = now();
    abortState.reason = reason;
    for (const fn of [...abortListeners]) {
      try {
        fn({ reason, ...cutoff });
      } catch {
        // isolate abort listener errors
      }
    }
    abortListeners.clear();
    return cutoff;
  };

  let detachExternalAbort = null;
  if (externalAbortSignal) {
    const onExternalAbort = () => {
      markAborted({
        reason: 'EXTERNAL_ABORT_SIGNAL',
        cleanupDeadlineAt: resolveCutoffAt(sharedCleanupDeadlineAt),
      });
    };
    if (externalAbortSignal.aborted) {
      onExternalAbort();
    } else if (typeof externalAbortSignal.addEventListener === 'function') {
      externalAbortSignal.addEventListener('abort', onExternalAbort, { once: true });
      detachExternalAbort = () => externalAbortSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const isAborted = () => abortState.aborted || Boolean(externalAbortSignal?.aborted);

  const assertNotAborted = (op) => {
    if (isAborted()) {
      markAborted({ reason: `ABORTED_BEFORE_${op}` });
      throw makeAbortError(op);
    }
  };

  const onAbortSubscribe = (fn) => {
    if (typeof fn !== 'function') return () => {};
    if (isAborted()) {
      try {
        fn({
          reason: abortState.reason,
          cleanupDeadlineAt: abortState.originalCleanupDeadlineAt,
          cleanupDeadlineEpochMs: abortState.originalCleanupDeadlineEpochMs,
        });
      } catch {
        // ignore listener error
      }
      return () => {};
    }
    abortListeners.add(fn);
    return () => abortListeners.delete(fn);
  };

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

  const trackQuarantine = (promise) => {
    pendingQuarantines.add(promise);
    promise.finally(() => pendingQuarantines.delete(promise));
    return promise;
  };

  /**
   * Quarantines a handle that resolved AFTER abort, strictly under the ORIGINAL immutable cutoff.
   * Never renews or extends the cleanup window; retains explicit debt if expired or unverified.
   */
  const quarantineLateHandle = (record, handle, label = 'LATE_HANDLE_AFTER_ABORT') =>
    trackQuarantine(
      (async () => {
        const cutoff = lockOriginalCutoff();
        const containerId = typeof handle?.containerId === 'string' && handle.containerId.length > 0 ? handle.containerId : null;
        if (containerId) {
          record.launchedHandles.set(containerId, {
            containerId,
            pid: handle.pid,
            identityToken: handle.identityToken,
            lateAfterAbort: true,
          });
        }
        const expired = isCleanupCutoffExpiredR2({
          now,
          deadlineAt: cutoff.cleanupDeadlineAt,
          cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
          timeOrigin,
        });
        if (expired) {
          if (containerId) lateUnresolvedIds.add(containerId);
          else lateAnonymousDebt += 1;
          lateQuarantineReasons.add(`${label}_CUTOFF_EXPIRED`);
          return { cleanupComplete: false, containerId, reason: `${label}_CUTOFF_EXPIRED` };
        }
        let verified = false;
        try {
          if (typeof handle?.terminateOwnedTree === 'function') {
            await handle.terminateOwnedTree({
              deadlineAt: cutoff.cleanupDeadlineAt,
              cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
            });
          }
          if (typeof handle?.verifyExited === 'function') {
            const proof = await handle.verifyExited({
              deadlineAt: cutoff.cleanupDeadlineAt,
              cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
            });
            verified = isVerifiedExitProofR2(proof, {
              now,
              deadlineAt: cutoff.cleanupDeadlineAt,
              cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
              timeOrigin,
            });
          }
        } catch {
          verified = false;
        }
        if (!record.closedCleanly) {
          await shutdownRecord(record, { cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs });
        }
        const stillActive =
          containerId && record.broker.activeJobIds instanceof Set && record.broker.activeJobIds.has(containerId);
        if (!verified || stillActive || !record.closedCleanly) {
          if (containerId) lateUnresolvedIds.add(containerId);
          else lateAnonymousDebt += 1;
          lateQuarantineReasons.add(`${label}_UNVERIFIED`);
          return { cleanupComplete: false, containerId, reason: `${label}_UNVERIFIED` };
        }
        return { cleanupComplete: true, containerId, reason: null };
      })(),
    );

  const quarantineLateBroker = (record, label = 'LATE_BROKER_AFTER_ABORT') =>
    trackQuarantine(
      (async () => {
        const cutoff = lockOriginalCutoff();
        const expired = isCleanupCutoffExpiredR2({
          now,
          deadlineAt: cutoff.cleanupDeadlineAt,
          cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
          timeOrigin,
        });
        if (expired) {
          const ids = record.broker.activeJobIds instanceof Set ? [...record.broker.activeJobIds] : [];
          for (const id of ids) lateUnresolvedIds.add(id);
          if (ids.length === 0) lateAnonymousDebt += 1;
          lateQuarantineReasons.add(`${label}_CUTOFF_EXPIRED`);
          return;
        }
        await shutdownRecord(record, { cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs });
        if (!record.closedCleanly) {
          const ids = Array.isArray(record.shutdownProof?.unresolvedIds) ? record.shutdownProof.unresolvedIds : [];
          for (const id of ids) lateUnresolvedIds.add(id);
          if (ids.length === 0) lateAnonymousDebt += 1;
          lateQuarantineReasons.add(record.shutdownProof?.reason ?? `${label}_SHUTDOWN_FAILED`);
        }
      })(),
    );

  /**
   * Verifies independently observed owned-tree exit for emergency broker exits (Check 10).
   * Strictly requires isVerifiedExitProofR2(...) + exact handle identity match (containerId, pid,
   * identityToken) + broker.exited === true within the cutoff. NEVER manufactures empty debt from
   * broker exit or a cleared native dictionary alone.
   */
  const verifyEmergencyOwnedTreeExit = async ({
    record,
    handle,
    trigger,
    deadlineAt,
    cleanupDeadlineEpochMs = null,
    expectedJobIds = null,
  }) => {
    assertNotAborted('VERIFY_EMERGENCY_EXIT');
    record.emergencyPathUsed = true;
    const containerId = typeof handle?.containerId === 'string' && handle.containerId.length > 0 ? handle.containerId : null;
    if (containerId) {
      record.launchedHandles.set(containerId, {
        containerId,
        pid: handle?.pid ?? null,
        identityToken: handle?.identityToken ?? null,
        emergencyPath: true,
      });
    }

    if (typeof verifyOwnedEmergencyExit !== 'function') {
      record.emergencyProofFailureReason = 'EMERGENCY_CLEANUP_OWNED_TREE_PROOF_UNAVAILABLE';
      return {
        ok: false,
        verified: false,
        containerId,
        reason: 'EMERGENCY_CLEANUP_OWNED_TREE_PROOF_UNAVAILABLE',
        proof: null,
      };
    }

    const effCutoffEpoch = finiteR2(cleanupDeadlineEpochMs)
      ? cleanupDeadlineEpochMs
      : timeOrigin + (finiteR2(deadlineAt) ? Math.min(now() + 5000, deadlineAt) : now() + 5000);
    const effDeadlineAt = finiteR2(deadlineAt) ? Math.min(deadlineAt, effCutoffEpoch - timeOrigin) : effCutoffEpoch - timeOrigin;

    if (
      isCleanupCutoffExpiredR2({
        now,
        deadlineAt: effDeadlineAt,
        cleanupDeadlineEpochMs: effCutoffEpoch,
        timeOrigin,
      })
    ) {
      record.emergencyProofFailureReason = 'CLEANUP_ALREADY_EXPIRED';
      return { ok: false, verified: false, containerId, reason: 'CLEANUP_ALREADY_EXPIRED', proof: null };
    }

    const expectedIdsList = Array.isArray(expectedJobIds)
      ? expectedJobIds
      : [...new Set([...record.launchedHandles.keys(), ...(record.broker.activeJobIds instanceof Set ? [...record.broker.activeJobIds] : [])])];

    let proof = null;
    let verifierTimedOut = false;
    let verifierError = null;
    const remMs = Math.max(1, Math.ceil(Math.min(5000, Math.max(0, effDeadlineAt - now()))));
    try {
      proof = await new Promise((resolve, reject) => {
        let settled = false;
        let unsubAbort = () => {};
        const finish = (fn, val) => {
          if (settled) return;
          settled = true;
          clearTimer(t);
          unsubAbort();
          fn(val);
        };
        const t = setTimer(() => {
          verifierTimedOut = true;
          finish(resolve, null);
        }, remMs);
        unsubAbort = onAbortSubscribe(() => finish(reject, makeAbortError('VERIFY_EMERGENCY_EXIT')));
        Promise.resolve()
          .then(() =>
            verifyOwnedEmergencyExit({
              handle,
              broker: record.broker,
              mode: record.mode,
              trigger,
              expectedJobIds: expectedIdsList,
              deadlineAt: effDeadlineAt,
              cleanupDeadlineEpochMs: effCutoffEpoch,
            }),
          )
          .then(
            (v) => finish(resolve, v),
            (e) => finish(reject, e),
          );
      });
    } catch (err) {
      if (err?.checkAborted) throw err;
      verifierError = err?.message ?? 'EMERGENCY_VERIFIER_THREW';
    }

    assertNotAborted('POST_VERIFY_EMERGENCY_EXIT');

    if (verifierTimedOut || verifierError || !proof || typeof proof !== 'object') {
      const reason = verifierTimedOut
        ? 'EMERGENCY_CLEANUP_VERIFIER_TIMEOUT'
        : verifierError ?? 'EMERGENCY_CLEANUP_OWNED_TREE_PROOF_UNAVAILABLE';
      record.emergencyProofFailureReason = reason;
      return { ok: false, verified: false, containerId, reason, proof: null };
    }

    const identityMatches = Boolean(
      containerId !== null &&
        proof.containerId === containerId &&
        Number.isSafeInteger(handle?.pid) &&
        handle.pid > 0 &&
        proof.pid === handle.pid &&
        typeof handle?.identityToken === 'string' &&
        handle.identityToken.length > 0 &&
        proof.identityToken === handle.identityToken,
    );

    const proofValid = Boolean(
      record.broker.exited === true &&
        identityMatches &&
        isVerifiedExitProofR2(proof, {
          now,
          deadlineAt: effDeadlineAt,
          cleanupDeadlineEpochMs: effCutoffEpoch,
          timeOrigin,
        }),
    );

    if (!proofValid) {
      const reason = !record.broker.exited
        ? 'BROKER_NOT_EXITED'
        : !identityMatches
          ? 'EMERGENCY_CLEANUP_PROOF_IDENTITY_MISMATCH'
          : proof.reason ?? 'EMERGENCY_CLEANUP_OWNED_TREE_PROOF_INVALID';
      record.emergencyProofFailureReason = reason;
      return { ok: false, verified: false, containerId, reason, proof };
    }

    record.verifiedEmergencyExitIds.add(containerId);
    return { ok: true, verified: true, containerId, reason: null, proof };
  };

  const openBroker = async ({
    mode,
    sessionId,
    expectedHelperBinarySha256 = helperBinarySha256,
  }) => {
    // Fence 1: NEVER create a new broker after abort.
    assertNotAborted('OPEN_BROKER');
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
      emergencyPathUsed: false,
      emergencyProofFailureReason: null,
      verifiedEmergencyExitIds: new Set(),
      launchedHandles: new Map(),
      closedCleanly: false,
    };
    trackedBrokers.push(record);

    // Non-invasive transport-level RPC accounting + abort fencing on the actual broker instance.
    let sendRpcObservedInLaunch = false;
    if (typeof broker.sendRpc === 'function') {
      const origSendRpc = broker.sendRpc.bind(broker);
      broker.sendRpc = async (payload, opts) => {
        const rpcType = payload?.type ?? 'unknown';
        if (!CLEANUP_ONLY_RPC_TYPES.has(rpcType)) {
          assertNotAborted(`SEND_RPC_${rpcType}`);
        }
        if (rpcType === 'launch') {
          sendRpcObservedInLaunch = true;
          inFlightOperations += 1;
          let reply;
          try {
            reply = await origSendRpc(payload, opts);
          } finally {
            inFlightOperations = Math.max(0, inFlightOperations - 1);
          }
          classifyLaunchReply(reply);
          if (isAborted()) {
            if (reply?.ok === true && typeof reply.jobId === 'string' && reply.jobId.length > 0) {
              await quarantineLateHandle(
                record,
                {
                  containerId: reply.jobId,
                  pid: reply.pid,
                  identityToken: reply.identityToken,
                  terminateOwnedTree: (o) => broker.terminateJob?.(reply.jobId, o),
                  verifyExited: (o) => broker.verifyJob?.(reply.jobId, o),
                },
                'LATE_LAUNCH_RPC_AFTER_ABORT',
              );
            }
            throw makeAbortError('POST_LAUNCH_RPC');
          }
          return reply;
        }
        return origSendRpc(payload, opts);
      };
    }

    if (typeof broker.launchContainedQuery === 'function') {
      const origLaunch = broker.launchContainedQuery.bind(broker);
      broker.launchContainedQuery = async (opts = {}) => {
        assertNotAborted('LAUNCH_CONTAINED_QUERY');
        sendRpcObservedInLaunch = false;
        const origPreResume = opts.onPreResume;
        const fencedOpts = {
          ...opts,
          onPreResume: async (info) => {
            assertNotAborted('PRE_RESUME');
            if (typeof origPreResume === 'function') {
              return origPreResume(info);
            }
          },
        };
        inFlightOperations += 1;
        let handle;
        try {
          handle = await origLaunch(fencedOpts);
        } catch (err) {
          if (!sendRpcObservedInLaunch && err?.brokerReply) {
            classifyLaunchReply(err.brokerReply);
          }
          throw err;
        } finally {
          inFlightOperations = Math.max(0, inFlightOperations - 1);
        }

        if (!sendRpcObservedInLaunch) {
          counts.actualChildLaunches += 1;
        }
        if (typeof handle?.containerId === 'string' && handle.containerId.length > 0) {
          record.launchedHandles.set(handle.containerId, {
            containerId: handle.containerId,
            pid: handle.pid ?? null,
            identityToken: handle.identityToken ?? null,
          });
        }
        if (isAborted()) {
          await quarantineLateHandle(record, handle, 'LATE_LAUNCH_AFTER_ABORT');
          throw makeAbortError('LATE_LAUNCH_QUARANTINED');
        }
        return handle;
      };
    }

    assertNotAborted('START_BROKER');
    broker.start();
    inFlightOperations += 1;
    try {
      await broker.hello(sessionId);
    } finally {
      inFlightOperations = Math.max(0, inFlightOperations - 1);
    }
    if (isAborted()) {
      await quarantineLateBroker(record, 'LATE_HELLO_AFTER_ABORT');
      throw makeAbortError('POST_HELLO');
    }
    return record;
  };

  const finalizeCheckCleanup = async ({ cleanupDeadlineEpochMs }) => {
    if (trackedBrokers.length === 0 && lateUnresolvedIds.size === 0 && lateAnonymousDebt === 0 && inFlightOperations === 0) {
      return {
        cleanupComplete: true,
        noOwnedResources: true,
        unresolvedContainers: 0,
        unresolvedIds: [],
        reason: null,
      };
    }
    const unresolvedIds = new Set(lateUnresolvedIds);
    let anonymousUnresolved = lateAnonymousDebt;
    const reasons = [...lateQuarantineReasons];

    for (const rec of trackedBrokers) {
      if (rec.emergencyPathUsed) {
        // NEVER manufacture cleanupComplete:true from broker exit alone!
        // Require BOTH broker.exited === true AND authoritative verified owned-tree exit proof for
        // EVERY job in broker.activeJobIds AND every launched handle tracked on this broker.
        if (!rec.broker.exited && !rec.closedCleanly) {
          await shutdownRecord(rec, { cleanupDeadlineEpochMs });
        }
        const activeIds = rec.broker.activeJobIds instanceof Set ? [...rec.broker.activeJobIds] : [];
        const trackedIds = [...rec.launchedHandles.keys()];
        const allKnownIds = [...new Set([...activeIds, ...trackedIds])];
        const unverifiedIds = allKnownIds.filter((id) => !rec.verifiedEmergencyExitIds.has(id));
        const emergencyClean = Boolean(
          rec.broker.exited === true &&
            unverifiedIds.length === 0 &&
            rec.emergencyProofFailureReason === null &&
            (allKnownIds.length === 0 || rec.verifiedEmergencyExitIds.size >= allKnownIds.length),
        );
        if (emergencyClean) {
          rec.closedCleanly = true;
          rec.shutdownProof = {
            cleanupComplete: true,
            exited: true,
            exitCode: rec.broker.exitCode ?? null,
            unresolvedIds: [],
            unresolvedContainers: 0,
            reason: null,
            verifiedEmergencyExitIds: [...rec.verifiedEmergencyExitIds],
          };
          continue;
        }
        rec.closedCleanly = false;
        for (const id of unverifiedIds) {
          unresolvedIds.add(unresolvedIds.has(id) ? `${rec.sessionId}:${id}` : id);
        }
        if (unverifiedIds.length === 0) anonymousUnresolved += 1;
        reasons.push(
          rec.emergencyProofFailureReason ??
            (!rec.broker.exited ? 'BROKER_NOT_EXITED' : 'EMERGENCY_CLEANUP_OWNED_TREE_PROOF_UNAVAILABLE'),
        );
        continue;
      }

      if (!rec.closedCleanly) {
        await shutdownRecord(rec, { cleanupDeadlineEpochMs });
      }
      if (!rec.closedCleanly) {
        const sp = rec.shutdownProof;
        const spIds = Array.isArray(sp?.unresolvedIds) ? sp.unresolvedIds : [];
        const activeIds = rec.broker.activeJobIds instanceof Set ? [...rec.broker.activeJobIds] : [];
        const combinedIds = [...new Set([...spIds, ...activeIds])];
        for (const id of combinedIds) unresolvedIds.add(id);
        if (combinedIds.length === 0) anonymousUnresolved += Math.max(1, sp?.unresolvedContainers ?? 1);
        reasons.push(sp?.reason ?? `BROKER_CLEANUP_INCOMPLETE_${rec.sessionId}`);
      }
    }

    if (inFlightOperations > 0) {
      anonymousUnresolved += inFlightOperations;
      reasons.push(`INFLIGHT_OPERATION_PENDING_AT_CLEANUP:${inFlightOperations}`);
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

  const makeCleanupEpoch = (deadlineAt) => {
    if (abortState.originalCleanupDeadlineEpochMs !== null) {
      return abortState.originalCleanupDeadlineEpochMs;
    }
    return timeOrigin + (finiteR2(deadlineAt) ? Math.min(now() + 5000, deadlineAt) : now() + 5000);
  };

  const buildMergedAbortProof = async () => {
    if (pendingQuarantines.size > 0) {
      await Promise.allSettled([...pendingQuarantines]);
    }
    if (lastAbortCleanupProof === null) {
      const cutoff = lockOriginalCutoff();
      lastAbortCleanupProof = await finalizeCheckCleanup({
        cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
      });
    }
    const base = lastAbortCleanupProof;
    const unresolvedIds = new Set([...(Array.isArray(base?.unresolvedIds) ? base.unresolvedIds : []), ...lateUnresolvedIds]);
    for (const rec of trackedBrokers) {
      if (!rec.closedCleanly && rec.broker.activeJobIds instanceof Set) {
        for (const id of rec.broker.activeJobIds) {
          if (!rec.verifiedEmergencyExitIds.has(id)) unresolvedIds.add(id);
        }
      }
    }
    const reasons = new Set([
      ...(typeof base?.reason === 'string' && base.reason.length > 0 ? base.reason.split(';') : []),
      ...lateQuarantineReasons,
    ]);
    const baseAnon =
      base && !base.cleanupComplete && (!base.unresolvedIds || base.unresolvedIds.length === 0)
        ? Math.max(1, base.unresolvedContainers ?? 1)
        : 0;
    const totalUnresolved = unresolvedIds.size + lateAnonymousDebt + baseAnon;
    const cleanupComplete = Boolean(base?.cleanupComplete === true && totalUnresolved === 0 && reasons.size === 0);
    return {
      cleanupComplete,
      noOwnedResources: Boolean(base?.noOwnedResources === true && trackedBrokers.length === 0 && totalUnresolved === 0),
      unresolvedContainers: totalUnresolved,
      unresolvedIds: [...unresolvedIds],
      reason: cleanupComplete ? null : [...reasons].join(';') || 'CHECK_ABORTED_CLEANUP_INCOMPLETE',
    };
  };

  const dispose = () => {
    if (detachExternalAbort) {
      detachExternalAbort();
      detachExternalAbort = null;
    }
    abortListeners.clear();
  };

  return {
    checkId,
    counts,
    trackedBrokers,
    abortState,
    isAborted,
    assertNotAborted,
    markAborted,
    onAbortSubscribe,
    openBroker,
    shutdownRecord,
    verifyEmergencyOwnedTreeExit,
    finalizeCheckCleanup,
    makeCleanupEpoch,
    buildMergedAbortProof,
    dispose,
    onAbort: async (ctx = {}) => {
      const cutoff = markAborted({
        reason: ctx?.reason ?? 'CHECK_ABORTED',
        cleanupDeadlineAt: ctx?.cleanupDeadlineAt ?? null,
        cleanupDeadlineEpochMs: ctx?.cleanupDeadlineEpochMs ?? null,
      });
      const proof = await finalizeCheckCleanup({
        cleanupDeadlineEpochMs: cutoff.cleanupDeadlineEpochMs,
      });
      lastAbortCleanupProof = proof;
      return proof;
    },
  };
}

async function runContainedJobAndVerify({
  tracker,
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
  tracker.assertNotAborted('RUN_CONTAINED_JOB');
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
  tracker.assertNotAborted('POST_LAUNCH_CONTAINED_JOB');

  let completion = null;
  if (waitForCompletion) {
    completion = await handle.completion;
    tracker.assertNotAborted('POST_COMPLETION');
  }

  let terminateReply = null;
  if (terminateBeforeVerify) {
    terminateReply = await handle.terminateOwnedTree({ deadlineAt });
    tracker.assertNotAborted('POST_TERMINATE');
  }

  const verifyProof = await handle.verifyExited({ deadlineAt });
  tracker.assertNotAborted('POST_VERIFY_EXITED');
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
 * Enforces:
 * - Zero hardcoded invocation counts (observed directly from broker transport RPCs).
 * - Emergency broker exits (Check 10) require verified bounded owned-tree exit proofs via
 *   verifyOwnedEmergencyExit (validated with isVerifiedExitProofR2 + handle identity); otherwise
 *   fail closed and preserve every unverified job ID in unresolvedIds.
 * - Monotonic per-run abort fencing across broker creation, child launches, non-cleanup RPCs,
 *   and post-await continuations; late handles are quarantined strictly under the original
 *   immutable cutoff and late continuations never open new brokers or return passed:true.
 */
export function buildStageBPhase3NativeChecksR2({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  verifyOwnedEmergencyExit = null,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
} = {}) {
  ensureR2(typeof createBrokerClient === 'function', 'PHASE3_BROKER_FACTORY_REQUIRED');
  ensureR2(typeof helperBinarySha256 === 'string' && /^[a-f0-9]{64}$/.test(helperBinarySha256), 'PHASE3_HELPER_SHA_REQUIRED');

  const buildCheck = (spec, executor) => {
    let activeTracker = null;
    let preStartAborted = false;
    let preStartAbortCtx = null;

    return {
      ...spec,
      run: async ({ deadlineAt, abortSignal = null, sharedCleanupDeadlineAt = null } = {}) => {
        const tracker = createCheckTrackerR2({
          checkId: spec.id,
          createBrokerClient,
          verifyOwnedEmergencyExit,
          receipt,
          helperBinarySha256,
          now,
          timeOrigin,
          setTimer,
          clearTimer,
          externalAbortSignal: abortSignal,
          sharedCleanupDeadlineAt,
        });
        activeTracker = tracker;
        if (preStartAborted) {
          tracker.markAborted(preStartAbortCtx ?? { reason: 'ABORTED_BEFORE_RUN' });
        }

        try {
          tracker.assertNotAborted('CHECK_START');
          let result;
          try {
            result = await executor({ tracker, deadlineAt });
          } catch (err) {
            if (tracker.isAborted() || err?.checkAborted) {
              const abortProof = await tracker.buildMergedAbortProof();
              return {
                passed: false,
                abortedAfterStart: true,
                observedReason: tracker.abortState.reason ?? err?.message ?? 'CHECK_ABORTED',
                actualChildLaunches: tracker.counts.actualChildLaunches,
                actualPreLaunchRejectedRpcs: tracker.counts.actualPreLaunchRejectedRpcs,
                unresolvedContainers: abortProof.unresolvedContainers,
                unresolvedIds: abortProof.unresolvedIds,
                cleanupComplete: abortProof.cleanupComplete,
                cleanupProof: abortProof,
                evidence: {
                  aborted: true,
                  lateContinuationBlocked: true,
                  error: err?.message ?? String(err),
                  cleanup: abortProof,
                },
              };
            }
            const cleanup = await tracker.finalizeCheckCleanup({
              cleanupDeadlineEpochMs: tracker.makeCleanupEpoch(deadlineAt),
            });
            return {
              passed: false,
              observedReason: err?.message ?? 'CHECK_EXECUTION_ERROR',
              actualChildLaunches: tracker.counts.actualChildLaunches,
              actualPreLaunchRejectedRpcs: tracker.counts.actualPreLaunchRejectedRpcs,
              unresolvedContainers: cleanup.unresolvedContainers,
              unresolvedIds: cleanup.unresolvedIds,
              cleanupComplete: cleanup.cleanupComplete,
              evidence: {
                error: err?.message ?? String(err),
                cleanup,
              },
            };
          }

          // Fence 5: NEVER relabel late completion after abort as passed:true or renew cleanup cutoff!
          if (tracker.isAborted()) {
            const abortProof = await tracker.buildMergedAbortProof();
            return {
              passed: false,
              abortedAfterStart: true,
              observedReason: tracker.abortState.reason ?? 'CHECK_ABORTED',
              actualChildLaunches: tracker.counts.actualChildLaunches,
              actualPreLaunchRejectedRpcs: tracker.counts.actualPreLaunchRejectedRpcs,
              unresolvedContainers: abortProof.unresolvedContainers,
              unresolvedIds: abortProof.unresolvedIds,
              cleanupComplete: abortProof.cleanupComplete,
              cleanupProof: abortProof,
              evidence: {
                aborted: true,
                lateContinuationBlocked: true,
                cleanup: abortProof,
              },
            };
          }

          const cleanup = await tracker.finalizeCheckCleanup({
            cleanupDeadlineEpochMs: tracker.makeCleanupEpoch(deadlineAt),
          });
          if (tracker.isAborted()) {
            const abortProof = await tracker.buildMergedAbortProof();
            return {
              passed: false,
              abortedAfterStart: true,
              observedReason: tracker.abortState.reason ?? 'CHECK_ABORTED',
              actualChildLaunches: tracker.counts.actualChildLaunches,
              actualPreLaunchRejectedRpcs: tracker.counts.actualPreLaunchRejectedRpcs,
              unresolvedContainers: abortProof.unresolvedContainers,
              unresolvedIds: abortProof.unresolvedIds,
              cleanupComplete: abortProof.cleanupComplete,
              cleanupProof: abortProof,
              evidence: {
                aborted: true,
                lateContinuationBlocked: true,
                cleanup: abortProof,
              },
            };
          }

          const passed = Boolean(
            result.passed === true &&
              cleanup.cleanupComplete === true &&
              cleanup.unresolvedContainers === 0 &&
              cleanup.unresolvedIds.length === 0,
          );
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
            unresolvedIds: cleanup.unresolvedIds,
            cleanupComplete: cleanup.cleanupComplete,
            evidence: {
              ...(result.evidence ?? {}),
              cleanup,
            },
          };
        } finally {
          tracker.dispose();
        }
      },
      onAbort: async (ctx = {}) => {
        if (!activeTracker) {
          preStartAborted = true;
          preStartAbortCtx = ctx;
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
      tracker.assertNotAborted('C1_PROBE');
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
      tracker,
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
      tracker,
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
      tracker,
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
      tracker,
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
      tracker,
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
      if (err?.checkAborted || tracker.isAborted()) throw err;
      preResumeRolledBack = err?.rolledBack === true && err?.verified === true;
      preResumeReason = err?.message ?? null;
    }

    tracker.assertNotAborted('C7_SECOND_LAUNCH');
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
      if (err?.checkAborted || tracker.isAborted()) throw err;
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
      tracker,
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
      tracker,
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
    tracker.assertNotAborted('C9_SET_CUTOFF');

    const cutoffEpochMs = timeOrigin + Math.min(now() + 4500, finiteR2(deadlineAt) ? deadlineAt : now() + 4500);
    const cutoffReply = await rec.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: cutoffEpochMs });
    const cutoffRepeat = await rec.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: cutoffEpochMs + 60000 });
    tracker.assertNotAborted('C9_TERMINATE_VERIFY');

    const [t1, t2] = await Promise.all([
      h1.terminateOwnedTree({ cleanupDeadlineEpochMs: cutoffEpochMs }),
      h2.terminateOwnedTree({ cleanupDeadlineEpochMs: cutoffEpochMs }),
    ]);
    const [v1, v2] = await Promise.all([
      h1.verifyExited({ cleanupDeadlineEpochMs: cutoffEpochMs }),
      h2.verifyExited({ cleanupDeadlineEpochMs: cutoffEpochMs }),
    ]);
    tracker.assertNotAborted('C9_EVAL');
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
  // Binds & requires affirmative broker acknowledgment of set-cleanup-cutoff BEFORE destroying the control
  // channel, and requires verified owned-tree exit proof for BOTH emergency exits.
  const check10 = buildCheck(PHASE3_ORDERED_CHECK_SPECS_R2[9], async ({ tracker, deadlineAt }) => {
    const bindCutoffBeforeEmergency = async (rec, stageLabel) => {
      tracker.assertNotAborted(`${stageLabel}_BIND_CUTOFF`);
      const emergencyCutoffEpochMs = tracker.makeCleanupEpoch(deadlineAt);
      if (typeof rec.broker.setCleanupCutoff !== 'function') {
        return { ok: false, emergencyCutoffEpochMs, ack: null, reason: 'EMERGENCY_CUTOFF_BIND_UNSUPPORTED' };
      }
      let ack;
      try {
        ack = await rec.broker.setCleanupCutoff({ cleanupDeadlineEpochMs: emergencyCutoffEpochMs });
      } catch (err) {
        if (err?.checkAborted || tracker.isAborted()) throw err;
        return { ok: false, emergencyCutoffEpochMs, ack: null, reason: err?.message ?? 'EMERGENCY_CUTOFF_BIND_THREW' };
      }
      tracker.assertNotAborted(`${stageLabel}_POST_BIND_CUTOFF`);
      const ackValid = Boolean(
        ack &&
          ack.ok === true &&
          ack.expiredBeforeReceipt !== true &&
          (ack.alreadyLocked === true
            ? ack.cutoffAcknowledged !== false
            : ack.cutoffAcknowledged !== false && ack.cutoffBoundByParent !== false),
      );
      if (!ackValid) {
        return {
          ok: false,
          emergencyCutoffEpochMs,
          ack,
          reason: ack?.reason ?? 'EMERGENCY_CUTOFF_BIND_REJECTED',
        };
      }
      return { ok: true, emergencyCutoffEpochMs, ack, reason: null };
    };

    // 10a: Broker A - launch 1 slow job, test client >4096B guard, bind cutoff, then send raw >4096B frame
    const recA = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c10a-4096b-framing',
    });
    const handleA = await recA.broker.launchContainedQuery({
      scopeId: 'c10a-slow',
      profile: 'test_slow_exit_for_cutoff',
      role: 'phase3-fixture',
      generation: 'stageb-p3',
      deadlineAt,
    });
    tracker.assertNotAborted('C10A_POST_LAUNCH');

    let clientOversizeRejected = false;
    try {
      await recA.broker.sendRpc({ type: 'noop', pad: 'x'.repeat(MAX_CONTROL_LINE_BYTES_V3 + 64) }, { deadlineAt });
    } catch (err) {
      if (err?.checkAborted || tracker.isAborted()) throw err;
      clientOversizeRejected = err?.message === 'TIMING_R2_CONTROL_LINE_TOO_LARGE';
    }

    const bindA = await bindCutoffBeforeEmergency(recA, 'C10A');
    if (!bindA.ok) {
      return {
        passed: false,
        observedReason: `EMERGENCY_CUTOFF_BIND_FAILED:${bindA.reason}`,
        evidence: { clientOversizeRejected, bindA },
      };
    }

    // Write raw >4096B frame ONLY AFTER broker acknowledged the mapped cutoff.
    recA.emergencyPathUsed = true;
    recA.broker.child.stdin.write('A'.repeat(MAX_CONTROL_LINE_BYTES_V3 + 16) + '\n');
    const exitA = await waitForBrokerExitBounded({
      broker: recA.broker,
      deadlineAt: Math.min(deadlineAt, bindA.emergencyCutoffEpochMs - timeOrigin),
      now,
      setTimer,
      clearTimer,
      onAbortSubscribe: tracker.onAbortSubscribe,
    });
    tracker.assertNotAborted('C10A_POST_EXIT');

    const verifyA = await tracker.verifyEmergencyOwnedTreeExit({
      record: recA,
      handle: handleA,
      trigger: 'CONTROL_LINE_TOO_LARGE',
      deadlineAt: Math.min(deadlineAt, bindA.emergencyCutoffEpochMs - timeOrigin),
      cleanupDeadlineEpochMs: bindA.emergencyCutoffEpochMs,
    });
    const framingFatalOk = Boolean(
      clientOversizeRejected &&
        exitA.exited === true &&
        !exitA.timedOut &&
        recA.broker.protocolFault?.reason === 'CONTROL_LINE_TOO_LARGE' &&
        verifyA.verified === true,
    );

    // 10b: Broker B - launch 1 slow job, bind cutoff, then close stdin for EOF & verify owned-tree exit proof
    tracker.assertNotAborted('C10B_OPEN_BROKER');
    const recB = await tracker.openBroker({
      mode: 'controlled-self-test-v2',
      sessionId: 'stageb-p3-c10b-stdin-eof',
    });
    const handleB = await recB.broker.launchContainedQuery({
      scopeId: 'c10b-slow',
      profile: 'test_slow_exit_for_cutoff',
      role: 'phase3-fixture',
      generation: 'stageb-p3',
      deadlineAt,
    });

    const bindB = await bindCutoffBeforeEmergency(recB, 'C10B');
    if (!bindB.ok) {
      return {
        passed: false,
        observedReason: `EMERGENCY_CUTOFF_BIND_FAILED:${bindB.reason}`,
        evidence: { clientOversizeRejected, bindA, exitA, emergencyExitProofA: verifyA, bindB },
      };
    }

    recB.emergencyPathUsed = true;
    recB.broker.destroyStdinForEof();
    const exitB = await waitForBrokerExitBounded({
      broker: recB.broker,
      deadlineAt: Math.min(deadlineAt, bindB.emergencyCutoffEpochMs - timeOrigin),
      now,
      setTimer,
      clearTimer,
      onAbortSubscribe: tracker.onAbortSubscribe,
    });
    tracker.assertNotAborted('C10B_POST_EXIT');

    const verifyB = await tracker.verifyEmergencyOwnedTreeExit({
      record: recB,
      handle: handleB,
      trigger: 'STDIN_EOF',
      deadlineAt: Math.min(deadlineAt, bindB.emergencyCutoffEpochMs - timeOrigin),
      cleanupDeadlineEpochMs: bindB.emergencyCutoffEpochMs,
    });
    const eofCleanupOk = Boolean(
      exitB.exited === true && !exitB.timedOut && exitB.exitCode === 0 && verifyB.verified === true,
    );

    const passed = framingFatalOk && eofCleanupOk;
    const failureReason = !verifyA.verified
      ? verifyA.reason
      : !verifyB.verified
        ? verifyB.reason
        : 'FRAMING_OR_EOF_CLEANUP_FAILED';
    return {
      passed,
      observedReason: passed ? 'FRAMING_4096B_AND_STDIN_EOF_VERIFIED' : failureReason,
      evidence: {
        clientOversizeRejected,
        framingFatalReason: recA.broker.protocolFault?.reason ?? null,
        bindA: bindA.ack,
        exitA,
        emergencyExitProofA: verifyA,
        bindB: bindB.ack,
        exitB,
        emergencyExitProofB: verifyB,
      },
    };
  });

  return [check1, check2, check3, check4, check5, check6, check7, check8, check9, check10];
}
