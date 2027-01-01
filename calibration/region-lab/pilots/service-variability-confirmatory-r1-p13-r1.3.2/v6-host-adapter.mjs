import { check, freeze, validateHandshake, cleanupProofSchema } from '../service-variability-r3-eng/eng-contract.mjs';

export const QUALIFIED_V6_DLL_SHA256 = 'dc936f9380819f0596fdeda6b623e98dce80e39054e4d141599f21b0a5e3a77a';
export const QUALIFIED_V6_PACKET_SHA256 = '78821455f3786ed9d38cfc70d68173c8de692de4aa9172dbcae198b0a5e17886';
export const PINNED_NODE_SHA256 = '58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f';
export const PINNED_POWER_HELPER_SHA256 = '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91';

export const EXPECTED_V6_JOB_LIMITS = freeze({
  flags: 0x2308,
  jobCommitBytes: 268435456,
  processCommitBytes: 268435456,
  activeProcessLimit: 2,
});

export function validateV6LimitReadback(lim) {
  check(lim && typeof lim === 'object', 'JOB_LIMIT_READBACK_MISSING');
  check(lim.flags === EXPECTED_V6_JOB_LIMITS.flags, 'JOB_LIMIT_READBACK_MISMATCH:FLAGS');
  check(lim.jobCommitBytes === EXPECTED_V6_JOB_LIMITS.jobCommitBytes, 'JOB_LIMIT_READBACK_MISMATCH:JOB_COMMIT');
  check(lim.processCommitBytes === EXPECTED_V6_JOB_LIMITS.processCommitBytes, 'JOB_LIMIT_READBACK_MISMATCH:PROC_COMMIT');
  check(lim.activeProcessLimit === EXPECTED_V6_JOB_LIMITS.activeProcessLimit, 'JOB_LIMIT_READBACK_MISMATCH:ACTIVE_LIMIT');
  return true;
}

export function parseWorkerNdjson(text) {
  check(typeof text === 'string' && text.length > 0, 'WORKER_STDOUT_EMPTY');
  let handshakeAck = null;
  let capture = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const obj = JSON.parse(line);
    if (obj?.type === 'handshake_ack') {
      check(handshakeAck === null, 'DUPLICATE_HANDSHAKE_ACK');
      handshakeAck = obj;
    } else if (obj?.type === 'capture') {
      check(capture === null, 'DUPLICATE_CAPTURE');
      capture = obj;
    }
  }
  check(handshakeAck !== null, 'HANDSHAKE_MISSING');
  check(capture !== null, 'CAPTURE_MISSING');
  return { handshakeAck, capture };
}

/**
 * Executes one engineering case under the qualified V6 Win32 Job contract
 * (file-based stdout/stderr, NUL stdin, 4-var explicit env, atomic suspended
 * assignment, limit readback, bounded cleanup with zero surviving PIDs).
 * Offline tests inject a fake hostLauncher; zero real processes spawn here.
 */
export async function runV6ContainedCase({
  plan,
  hostLauncher,
  clock,
  timeouts,
  onPhaseChange = async () => {},
  physicalEvidenceToken = null,
}) {
  check(typeof hostLauncher === 'function', 'HOST_LAUNCHER_REQUIRED');
  check(clock && typeof clock.nowNs === 'function', 'CLOCK_REQUIRED');
  const budget = timeouts?.cleanupMs;
  check(Number.isSafeInteger(budget) && budget > 0 && budget <= 30000, 'CLEANUP_BUDGET_INVALID');
  const parentOriginNs = clock.nowNs();
  const handshakeStartParentNs = clock.nowNs();

  await onPhaseChange('handshake');
  const launchSpec = {
    caseId: plan.caseId,
    plan,
    handshake: {
      parentOriginNs: parentOriginNs.toString(),
      handshakeStartParentNs: handshakeStartParentNs.toString(),
    },
    ...(physicalEvidenceToken ? { physicalEvidenceToken } : {}),
    expectedDllSha256: QUALIFIED_V6_DLL_SHA256,
    expectedNodeSha256: PINNED_NODE_SHA256,
    expectedJobLimits: EXPECTED_V6_JOB_LIMITS,
    timeouts,
  };

  await onPhaseChange('running');
  const launchResult = await hostLauncher(launchSpec);

  check(launchResult && typeof launchResult === 'object', 'HOST_RESULT_MISSING');
  const handshakeEndParentNs = launchResult.handshakeEndParentNs !== undefined
    ? BigInt(launchResult.handshakeEndParentNs)
    : handshakeStartParentNs + 1_000_000n;
  validateV6LimitReadback(launchResult.limitsReadback);
  check(launchResult.timedOut === false, 'CASE_WALL_TIMEOUT');
  check(launchResult.terminationError === 0, 'TERMINATION_ERROR');
  check(launchResult.exitCode === 0, 'WORKER_EXIT_NONZERO:' + launchResult.exitCode);

  const cleanupProof = cleanupProofSchema.parse(launchResult.cleanupProof);
  check(Number.isFinite(cleanupProof.cleanupDurationMs) && cleanupProof.cleanupDurationMs >= 0 &&
    cleanupProof.cleanupDurationMs <= budget, 'CLEANUP_DURATION_INVALID');
  check(cleanupProof.exitCode === 0 && cleanupProof.signal === null, 'CLEANUP_EXIT_INVALID');
  if (!cleanupProof.rootExited || cleanupProof.activeProcesses > 0 || !cleanupProof.jobEmptyVerified || !cleanupProof.tempRemoved) {
    throw new Error(cleanupProof.activeProcesses > 0 ? 'DESCENDANT_LEAK' : 'INCOMPLETE_CLEANUP');
  }

  const { handshakeAck, capture } = parseWorkerNdjson(launchResult.stdoutText);
  const childOriginNs = BigInt(handshakeAck.childOriginNs);
  const childHandshakeNs = BigInt(handshakeAck.childHandshakeNs);
  const rttNs = Number(handshakeEndParentNs - handshakeStartParentNs);
  const midpointNs = handshakeStartParentNs + (handshakeEndParentNs - handshakeStartParentNs) / 2n;
  const clockOffsetNs = childHandshakeNs - midpointNs;

  const handshake = validateHandshake({
    parentOriginNs: parentOriginNs.toString(),
    childOriginNs: childOriginNs.toString(),
    handshakeStartParentNs: handshakeStartParentNs.toString(),
    handshakeEndParentNs: handshakeEndParentNs.toString(),
    childHandshakeNs: childHandshakeNs.toString(),
    rttNs,
    clockOffsetNs: clockOffsetNs.toString(),
  });

  return {
    handshake,
    capture,
    cleanupProof,
    limitsReadback: launchResult.limitsReadback,
  };
}
