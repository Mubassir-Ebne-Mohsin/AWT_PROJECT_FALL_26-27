import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorizationR2, ensureR2 } from './timing-r2-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import {
  MAX_CONTROL_LINE_BYTES_V3,
  MAX_HELLO_RTT_MS_V3,
  verifyFrozenStageBBinariesR2,
} from './timing-r2-win32-broker-client-v3.mjs';
import {
  Win32JobBrokerClientV4,
  createBrokerV4EmergencyExitVerifierR2,
} from './timing-r2-win32-broker-client-v4.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export const POWER_HELPER_V2_SOURCE_SHA = 'abb69c3207d23fbf020279722b44f921d4d630034bb7c6ea3f95efccf67c5cc5';
export const BROKER_V5_SOURCE_SHA = '4dff4f556704288fa35c03b356efa6395592f5343d2d0dc918486fb1debaf43d';
export const DEFAULT_POWER_HELPER_V2_EXE = path.resolve(here, '../native/timing-r2-win32-power-status-v2.exe');
export const DEFAULT_POWER_HELPER_V2_SRC = path.resolve(here, '../native/timing-r2-win32-power-status-v2.cs');
export const DEFAULT_BROKER_V5_EXE = path.resolve(here, '../native/timing-r2-win32-job-broker-v5.exe');
export const DEFAULT_BROKER_V5_SRC = path.resolve(here, '../native/timing-r2-win32-job-broker-v5.cs');
export const MAX_CONTROL_LINE_BYTES_V5 = MAX_CONTROL_LINE_BYTES_V3;

export function verifyFrozenStageBBinariesV5R2({
  brokerBinaryPath = DEFAULT_BROKER_V5_EXE,
  brokerSourcePath = DEFAULT_BROKER_V5_SRC,
  helperBinaryPath = DEFAULT_POWER_HELPER_V2_EXE,
  helperSourcePath = DEFAULT_POWER_HELPER_V2_SRC,
  expectedBrokerBinarySha256,
  expectedHelperBinarySha256,
  expectedBrokerSourceSha256 = BROKER_V5_SOURCE_SHA,
  expectedHelperSourceSha256 = POWER_HELPER_V2_SOURCE_SHA,
  hashFn = fileHash,
  existsFn = fs.existsSync,
} = {}) {
  return verifyFrozenStageBBinariesR2({
    brokerBinaryPath,
    brokerSourcePath,
    helperBinaryPath,
    helperSourcePath,
    expectedBrokerBinarySha256,
    expectedHelperBinarySha256,
    expectedBrokerSourceSha256,
    expectedHelperSourceSha256,
    hashFn,
    existsFn,
  });
}

function normalizeProcessImages(rawImages) {
  if (!Array.isArray(rawImages)) return [];
  const out = [];
  for (const item of rawImages.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const pid = Number.isSafeInteger(item.pid) && item.pid > 0 ? item.pid : null;
    const image = typeof item.image === 'string' && item.image.length > 0 ? item.image.slice(0, 128) : null;
    const win32Error =
      Number.isSafeInteger(item.win32Error) && item.win32Error > 0 ? item.win32Error : null;
    out.push({ pid, image, win32Error });
  }
  return out;
}

function normalizeWin32Error(val) {
  return Number.isSafeInteger(val) && val > 0 ? val : null;
}

/**
 * Versioned Stage B V8 parent-owned Win32 Job Object broker V5 transport client.
 * Preserves accepted Broker V3/V4 clients untouched and adds:
 * - Exact protocolVersion===6, brokerVersion===5, emergencyCleanupProofSupported===true,
 *   helperDetachedNoConsoleLaunch===true, remainingProcessImageTelemetrySupported===true hello check
 * - Frozen V5 broker & /target:winexe V2 helper binary/source SHA verification
 * - Read-only verifyJob telemetry surfacing remainingProcessImages and win32Error (never coercing missing to 0)
 *   without weakening any exit proof, termination rule, or immutable emergency cutoff check.
 */
export class Win32JobBrokerClientV5 extends Win32JobBrokerClientV4 {
  constructor(opts = {}) {
    const syntheticTransport = opts.syntheticTransport === true;
    const brokerBinaryPath = opts.brokerBinaryPath ?? DEFAULT_BROKER_V5_EXE;
    const brokerSourcePath = opts.brokerSourcePath ?? DEFAULT_BROKER_V5_SRC;
    const helperBinaryPath = opts.helperBinaryPath ?? DEFAULT_POWER_HELPER_V2_EXE;
    const helperSourcePath = opts.helperSourcePath ?? DEFAULT_POWER_HELPER_V2_SRC;

    if (syntheticTransport) {
      super({
        ...opts,
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        syntheticTransport: true,
      });
    } else {
      authorizationR2(opts.receipt, { stage: 'stageB' });
      // Verify the actual frozen helper binary on disk against pinnedDiskHelperBinarySha256
      // (defaulting to expectedHelperBinarySha256). Phase 3 Check 2 intentionally passes a mismatched
      // CLI --helper-sha256 argument while still validating disk binary integrity against buildResult.
      const diskHelperSha = opts.pinnedDiskHelperBinarySha256 ?? opts.expectedHelperBinarySha256;
      const v5Prov = verifyFrozenStageBBinariesV5R2({
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        expectedBrokerBinarySha256: opts.expectedBrokerBinarySha256,
        expectedHelperBinarySha256: diskHelperSha,
        hashFn: opts.hashFn ?? fileHash,
        existsFn: opts.existsFn ?? fs.existsSync,
      });
      super({
        ...opts,
        brokerBinaryPath,
        brokerSourcePath,
        helperBinaryPath,
        helperSourcePath,
        syntheticTransport: true,
        transportFactory: () => {
          throw new Error('TIMING_R2_UNREACHABLE_SYNTHETIC_FACTORY');
        },
      });
      this.syntheticTransport = false;
      this.transportFactory = null;
      this.provenance = v5Prov;
    }

    this._enteringVerifySlot = null;
    this.verifyDiagnostics = [];
  }

  async hello(sessionId) {
    ensureR2(typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 80, 'INVALID_SESSION_ID');
    const helloSentParentMs = this.now();
    const reply = await this.sendRpc({ type: 'hello', sessionId }, { capMs: MAX_HELLO_RTT_MS_V3 });
    const helloRecvParentMs = this.now();
    const rtt = helloRecvParentMs - helloSentParentMs;
    ensureR2(
      reply &&
        reply.ok === true &&
        reply.type === 'hello-ack' &&
        reply.protocolVersion === 6 &&
        reply.brokerVersion === 5 &&
        reply.emergencyCleanupProofSupported === true &&
        reply.helperDetachedNoConsoleLaunch === true &&
        reply.remainingProcessImageTelemetrySupported === true &&
        reply.mode === this.mode &&
        reply.pinnedHelperSha256 === this.expectedHelperBinarySha256 &&
        reply.sessionId === sessionId &&
        Number.isSafeInteger(reply.brokerHelloTick) &&
        Number.isSafeInteger(reply.brokerTickFrequency) &&
        reply.brokerTickFrequency > 0 &&
        rtt >= 0 &&
        rtt <= MAX_HELLO_RTT_MS_V3,
      'BROKER_HELLO_INVALID',
    );
    this.helloAnchor = {
      sessionId,
      brokerPid: reply.brokerPid,
      brokerHelloTick: reply.brokerHelloTick,
      brokerTickFrequency: reply.brokerTickFrequency,
      helloSentParentMs,
      helloRecvParentMs,
      rttMs: rtt,
      protocolVersion: 6,
      brokerVersion: 5,
      emergencyCleanupProofSupported: true,
      helperDetachedNoConsoleLaunch: true,
      remainingProcessImageTelemetrySupported: true,
    };
    return this.helloAnchor;
  }

  async sendRpc(payload, opts = {}) {
    let claimedSlot = null;
    if (
      payload?.type === 'verify' &&
      typeof payload.jobId === 'string' &&
      this._enteringVerifySlot &&
      this._enteringVerifySlot.jobId === payload.jobId
    ) {
      claimedSlot = this._enteringVerifySlot.slot;
      this._enteringVerifySlot = null;
    }
    const reply = await super.sendRpc(payload, opts);
    if (claimedSlot) {
      claimedSlot.telemetry = {
        remainingProcessImages: normalizeProcessImages(reply?.remainingProcessImages),
        remainingProcessImagesTruncated: reply?.remainingProcessImagesTruncated === true,
        win32Error: normalizeWin32Error(reply?.win32Error),
      };
      claimedSlot.populated = true;
    }
    return reply;
  }

  async verifyJob(jobId, opts = {}) {
    const slot = { populated: false, telemetry: null };
    const token = { jobId, slot };
    this._enteringVerifySlot = token;
    let proof;
    try {
      proof = await super.verifyJob(jobId, opts);
    } finally {
      if (this._enteringVerifySlot === token) {
        this._enteringVerifySlot = null;
      }
    }
    const telemetry = slot.populated ? slot.telemetry : null;
    const remainingProcessImages = telemetry ? telemetry.remainingProcessImages : [];
    const remainingProcessImagesTruncated = telemetry ? telemetry.remainingProcessImagesTruncated : false;
    const win32Error = telemetry ? telemetry.win32Error : null;
    const enriched = {
      ...proof,
      remainingProcessImages,
      remainingProcessImagesTruncated,
      win32Error,
    };
    if ((!enriched.exited || remainingProcessImages.length > 0 || win32Error !== null) && this.verifyDiagnostics.length < 64) {
      this.verifyDiagnostics.push({
        jobId,
        verifiedAt: enriched.verifiedAt,
        exited: enriched.exited,
        verified: enriched.verified,
        rootExited: enriched.rootExited,
        assignedCount: enriched.assignedCount,
        remainingPids: Array.isArray(enriched.remainingPids) ? [...enriched.remainingPids] : null,
        remainingProcessImages,
        remainingProcessImagesTruncated,
        win32Error,
        reason: enriched.reason,
      });
    }
    return enriched;
  }
}

export function createBrokerV5EmergencyExitVerifierR2() {
  return createBrokerV4EmergencyExitVerifierR2();
}
