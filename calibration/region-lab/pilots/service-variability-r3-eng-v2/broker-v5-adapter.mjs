import { check, freeze } from '../service-variability-r3-eng/eng-contract.mjs';

// Concrete injectable client speaking the frozen Win32 Job Broker v5 wire protocol
// (calibration/region-lab/native/timing-r2-win32-job-broker-v5.cs:898-928, protocolVersion=6, brokerVersion=5).
// Strictly limited to --mode=power-status-v2 (launching pinned timing-r2-win32-power-status-v2.exe).
// Does NOT launch arbitrary node.exe workers or load/compile native binaries in offline mode.
export const BROKER_V5_PROTOCOL_VERSION = 6;
export const BROKER_V5_VERSION = 5;
export const BROKER_V5_MAX_LINE_BYTES = 4096;
export const BROKER_V5_MAX_HELLO_RTT_MS = 1000;
export const FROZEN_BROKER_V5_EXE_SHA256 = '4f472660be7d958311c9505dba64322efe50c424c6a35c58813ab9ea1599bf83';
export const FROZEN_POWER_V2_EXE_SHA256 = '78a85817432785bdae54f6277623d4af5a306d271ce5d04c59c23832997b3a91';
export const FROZEN_BROKER_V5_SRC_SHA256 = '4dff4f556704288fa35c03b356efa6395592f5343d2d0dc918486fb1debaf43d';
export const FROZEN_POWER_V2_SRC_SHA256 = 'abb69c3207d23fbf020279722b44f921d4d630034bb7c6ea3f95efccf67c5cc5';

const SHA64 = /^[a-f0-9]{64}$/;

export function brokerV5CliArgs({ mode = 'power-status-v2', helperSha256 = FROZEN_POWER_V2_EXE_SHA256 } = {}) {
  check(mode === 'power-status-v2' || mode === 'controlled-self-test-v2', 'BROKER_V5_UNSUPPORTED_MODE');
  check(typeof helperSha256 === 'string' && SHA64.test(helperSha256), 'BROKER_V5_HELPER_SHA_INVALID');
  return freeze([`--mode=${mode}`, `--helper-sha256=${helperSha256}`]);
}

function validateLineLength(text) {
  const bytes = Buffer.byteLength(text, 'utf8');
  check(bytes <= BROKER_V5_MAX_LINE_BYTES, 'BROKER_V5_CONTROL_LINE_TOO_LARGE');
  return bytes;
}

export async function queryAcPowerViaBrokerV5({
  sessionId,
  jobId = 'power-check-1',
  expectedBrokerBinarySha256 = FROZEN_BROKER_V5_EXE_SHA256,
  expectedHelperBinarySha256 = FROZEN_POWER_V2_EXE_SHA256,
  cleanupCutoffMs = 10000,
  transportFactory,
  clock,
}) {
  check(typeof transportFactory === 'function', 'BROKER_V5_TRANSPORT_REQUIRED');
  check(clock && typeof clock.nowMs === 'function', 'BROKER_V5_CLOCK_REQUIRED');
  check(typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 80, 'BROKER_V5_SESSION_ID_INVALID');
  check(expectedBrokerBinarySha256 === FROZEN_BROKER_V5_EXE_SHA256, 'BROKER_V5_BINARY_SHA_MISMATCH');
  check(expectedHelperBinarySha256 === FROZEN_POWER_V2_EXE_SHA256, 'POWER_HELPER_V2_SHA_MISMATCH');

  const args = brokerV5CliArgs({ mode: 'power-status-v2', helperSha256: expectedHelperBinarySha256 });
  const transport = await transportFactory({ args, expectedBrokerBinarySha256, expectedHelperBinarySha256 });
  let reqId = 0;
  let brokerClosed = false;

  async function rpc(payload) {
    const line = JSON.stringify({ reqId: ++reqId, ...payload });
    validateLineLength(line);
    const reply = await transport.send(line);
    check(reply && typeof reply === 'object', 'BROKER_V5_MALFORMED_REPLY');
    validateLineLength(JSON.stringify(reply));
    return reply;
  }

  let acToken = null;
  let verifyProof = null;
  let brokerPid = null;
  let launched = false;
  let shutdownOk = false;

  try {
    // 1. Hello handshake with strict protocol/version/capability and RTT checks.
    const t0 = clock.nowMs();
    const hello = await rpc({ type: 'hello', sessionId });
    const t1 = clock.nowMs();
    const rttMs = t1 - t0;
    check(rttMs >= 0 && rttMs <= BROKER_V5_MAX_HELLO_RTT_MS, 'BROKER_V5_HELLO_RTT_EXCEEDED');
    check(
      hello.ok === true &&
        hello.type === 'hello-ack' &&
        hello.protocolVersion === BROKER_V5_PROTOCOL_VERSION &&
        hello.brokerVersion === BROKER_V5_VERSION &&
        hello.emergencyCleanupProofSupported === true &&
        hello.helperDetachedNoConsoleLaunch === true &&
        hello.remainingProcessImageTelemetrySupported === true &&
        hello.mode === 'power-status-v2' &&
        hello.pinnedHelperSha256 === expectedHelperBinarySha256 &&
        hello.sessionId === sessionId &&
        Number.isSafeInteger(hello.brokerHelloTick) &&
        Number.isSafeInteger(hello.brokerTickFrequency) &&
        hello.brokerTickFrequency > 0,
      'BROKER_V5_HELLO_INVALID',
    );
    brokerPid = hello.brokerPid ?? null;

    // 2. Write-once cleanup cutoff anchor.
    const cutoffReply = await rpc({ type: 'set-cleanup-cutoff', cutoffMs: cleanupCutoffMs });
    check(cutoffReply.ok === true, 'BROKER_V5_CUTOFF_REJECTED');

    // 3. Two-phase launch (suspended) -> explicit resume inside Job Object.
    const launchReply = await rpc({ type: 'launch', jobId, mode: 'power-status-v2' });
    check(launchReply.ok === true && launchReply.suspended === true, 'BROKER_V5_LAUNCH_FAILED');
    launched = true;

    const resumeReply = await rpc({ type: 'resume', jobId });
    check(resumeReply.ok === true, 'BROKER_V5_RESUME_FAILED');

    // 4. Collect power-status-v2 stdout token (strictly Online / Offline / Unknown).
    const helperOut = await transport.readHelperOutput(jobId);
    const trimmed = typeof helperOut?.stdout === 'string' ? helperOut.stdout.trim() : '';
    check(trimmed === 'Online' || trimmed === 'Offline' || trimmed === 'Unknown', 'POWER_HELPER_V2_INVALID_OUTPUT');
    acToken = trimmed;

    // 5. Affirmative Job-empty exit verification (never coerce missing fields to 0).
    const verify = await rpc({ type: 'verify', jobId });
    const remainingImages = Array.isArray(verify.remainingProcessImages) ? verify.remainingProcessImages.slice(0, 8) : [];
    const win32Error = Number.isSafeInteger(verify.win32Error) && verify.win32Error > 0 ? verify.win32Error : null;
    verifyProof = freeze({
      exited: verify.exited === true,
      verified: verify.verified === true,
      rootExited: verify.rootExited === true,
      assignedCount: Number.isSafeInteger(verify.assignedCount) ? verify.assignedCount : null,
      activeProcesses: Number.isSafeInteger(verify.activeProcesses) ? verify.activeProcesses : null,
      remainingPids: Array.isArray(verify.remainingPids) ? [...verify.remainingPids] : null,
      remainingProcessImages: remainingImages,
      win32Error,
    });
    check(
      verifyProof.exited &&
        verifyProof.verified &&
        verifyProof.rootExited &&
        verifyProof.activeProcesses === 0 &&
        (verifyProof.remainingPids === null || verifyProof.remainingPids.length === 0) &&
        remainingImages.length === 0,
      'BROKER_V5_JOB_NOT_EMPTY',
    );

    // 6. Clean broker shutdown.
    const shut = await rpc({ type: 'shutdown' });
    check(shut.ok === true, 'BROKER_V5_SHUTDOWN_FAILED');
    shutdownOk = true;
  } finally {
    if (launched && !shutdownOk && typeof transport.terminateAndClose === 'function') {
      try { await transport.terminateAndClose(jobId); } catch { /* retain primary error */ }
    }
    if (typeof transport.close === 'function') {
      try { await transport.close(); brokerClosed = true; } catch { /* preserve failure */ }
    }
  }

  check(acToken === 'Online', `PRELAUNCH_AC_REQUIRED:${acToken || 'MISSING'}`);
  return freeze({
    acOnline: true,
    acToken,
    brokerPid,
    protocolVersion: BROKER_V5_PROTOCOL_VERSION,
    brokerVersion: BROKER_V5_VERSION,
    brokerBinarySha256: expectedBrokerBinarySha256,
    helperBinarySha256: expectedHelperBinarySha256,
    verifyProof,
    brokerClosed,
    osContainmentScope: 'POWER_STATUS_V2_HELPER_ONLY',
  });
}
