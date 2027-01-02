// Stage 5C R1.3 offline-slot orchestrator core (SOURCE-ONLY, INACTIVE).
// Built directly over frozen R1.4 primitives without editing frozen R1.4, Stage 5C R1/R1.1/R1.2, or impersonating dry-run mode.
// Wires parent-verified pre-transpiled V2 bundle + post-slot 155-file verifyBaseline() and records
// GAP-5C-1..GAP-5C-4 CLOSED_QUALIFIED by Stage 5C Qual Probe R2 (6bb765f6...).
// Keeps runner strictly INACTIVE pending explicit owner activation of offline-1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ADMITTED_MARKER_MAX_BYTES,
  AUTHORITATIVE_COMMIT_POINT,
  CONFIRMATORY_LIMITS,
  FAILURE_EVIDENCE_RESERVE_BYTES,
  FINALIZATION_CONFLICT_FORMAT,
  OPTION_C_SCHEMA_BOUNDS,
  REGISTERED_DIAGNOSTIC_SEEDS,
  REGISTERED_PRIMARY_SEEDS,
  TRANSCRIPT_FORMAT,
  adaptConfirmatoryProducerOutcome,
  check,
  freeze,
  hash,
  validateConfirmatoryOfflineRecordEnvelope,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/contract.mjs';
import {
  isWatchdogPortLiveQualified,
  makeSlotClock,
  observeWindowsBrokerRole,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/parent-watchdog.mjs';
import { buildConfirmatoryOfflinePlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/planner.mjs';
import { buildAblationFits } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/pooled-fit.mjs';
import {
  createSyntheticTestObserver,
  validateOfflinePlanBeforeAttempt,
  verifyConfirmatoryReceipt,
  verifyContinuationApproval,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/runner.mjs';
import {
  serializeCompactCanonical,
  verifyAndAdmitRemainingStudyStorage,
} from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/storage-store.mjs';
import { buildChildLaunchSpec } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.4/windows-v6-broker-port.mjs';

export const STAGE5C_OFFLINE_SLOT_IDS = freeze(['offline-1', 'offline-2']);

export const STAGE5C_PRIOR_BATCH_BY_SLOT = freeze({
  'offline-1': 'heldout-3',
  'offline-2': 'offline-1',
});

const REQUIRED_OFFLINE_FIT_KEYS = freeze([
  'fit-1x-seg1|C',
  'fit-2x-seg1-2|C',
  'fit-4x-pooled|C',
  'fit-1x-seg1|V',
  'fit-2x-seg1-2|V',
  'fit-4x-pooled|V',
]);

const POOLED_FIT_KEYS = new Set(['fit-4x-pooled|C', 'fit-4x-pooled|V']);
const ALLOWED_ABLATION_FIT_KEYS = new Set([
  'fit-1x-seg1|C',
  'fit-2x-seg1-2|C',
  'fit-1x-seg1|V',
  'fit-2x-seg1-2|V',
]);
const HEX64_RE = /^[a-f0-9]{64}$/;

export const STAGE5C_QUALIFICATION_TRACE = freeze({
  'parent-watchdog.mjs:214-216': freeze({
    guard: 'LIVE_WIN32_BROKER_UNQUALIFIED',
    behavior: 'Checks isWatchdogPortLiveQualified(port) when allowSyntheticForTestOnly !== true.',
    coveredBy: 'Stage 2B Attempt #3 (2213ed99..., v6-broker-qual-result.json 1f623a32..., W-Q1..W-Q25 25/25) + Stage 3 (9f2e3005..., stage3-smoke-result.json 1dd22c67..., E-Q1..E-Q3) + Stage 4 createLiveQualifiedWindowsV6BrokerPort.',
    scope: 'SINGLE_ROLE_DISPOSABLE_V6_BROKER',
  }),
  'runner.mjs:2114-2118': freeze({
    guard: 'LIVE_WIN32_BROKER_UNQUALIFIED',
    behavior: 'runWindowsSupervisedOfflineSlot unconditionally calls check(false, LIVE_WIN32_BROKER_UNQUALIFIED) when isDryRunForTestOnly !== true and hardcodes allowSyntheticForTestOnly: true on line 2129.',
    coveredBy: 'NONE_IN_FROZEN_R1_4 (frozen R1.4 intentionally left unedited; Stage 5C R1.1 bypasses dry-run impersonation by calling observeWindowsBrokerRole({ allowSyntheticForTestOnly: false }) directly on live path, still hard-blocked by open GAP-5C-1..GAP-5C-4).',
    scope: 'FROZEN_R1_4_WRAPPER_GUARD',
  }),
  'runner.mjs:1717': freeze({
    guard: 'R12_LIVE_OFFLINE_DISABLED',
    behavior: 'offlineSteps unconditionally checks isDryRunForTestOnly === true before consuming attempt.',
    coveredBy: 'NONE_IN_FROZEN_R1_4 (frozen R1.4 intentionally left unedited; Stage 5C R1.1 implements isolated offline-slot orchestrator directly over frozen R1.4 contract/planner/store/watchdog/port primitives, still hard-blocked by open GAP-5C-1..GAP-5C-4).',
    scope: 'FROZEN_R1_4_OFFLINE_SLOT_GUARD',
  }),
});

export const STAGE5C_QUALIFICATION_GAPS = freeze([
  freeze({
    id: 'GAP-5C-1',
    severity: 'INFO',
    status: 'CLOSED_QUALIFIED',
    summary: 'rho=0.80 PeakJobCommitBytes verified well below 192 MiB ceiling inside V6WatchdogBroker.exe (--max-old-space-size=128).',
    evidence: 'Stage 5C Qual Probe R2 (s5c_q2_my9ykrck_21760aff, stage5c-qual-r2-result.json 6bb765f6...): maxPeakJobCommitBytes=55,554,048 B (52.98 MiB <= 192 MiB, +139.02 MiB headroom) using zero-TypeScript pre-transpiled worker R2.',
  }),
  freeze({
    id: 'GAP-5C-2',
    severity: 'INFO',
    status: 'CLOSED_QUALIFIED',
    summary: 'stage5-offline-worker-r2.mjs live smoke passed across all 8 roles incl. 2 distinct ablation tiers and emits top-level profileFitHash/rateAnchorFitHash.',
    evidence: 'Stage 5C Qual Probe R2 (6bb765f6...): 8/8 clean roles via createLiveQualifiedWindowsV6BrokerPort + stage5-offline-worker-r2.mjs (bf2a6058...), maxCompactBytes=906 B <= 1,074 B, distinct ablation hashes verified, 0-kill clean broker exit.',
  }),
  freeze({
    id: 'GAP-5C-3',
    severity: 'INFO',
    status: 'CLOSED_QUALIFIED',
    summary: '252-role 2-slot wall-time budget verified inside 420 s conservative / 450 s hard 2-slot window.',
    evidence: 'Stage 5C Qual Probe R2 (6bb765f6...): meanRoleMs=1,096.87 ms, weightedProjected252WallMs=276,412.08 ms (276.41 s <= 420 s / 450 s), worstCase252WallMs=294.53 s, 205 roles/slot, 2 slots needed.',
  }),
  freeze({
    id: 'GAP-5C-4',
    severity: 'INFO',
    status: 'CLOSED_QUALIFIED',
    summary: 'Live during-slot host RAM/AC/gap monitoring verified across multi-role broker execution.',
    evidence: 'Stage 5C Qual Probe R2 (6bb765f6...): 27 samples, minFreeMiB=3,406.34 MiB >= 1,536 MiB, maxGapMs=548.12 ms <= 1,000 ms, AC Online, monitorError=null.',
  }),
  freeze({
    id: 'GAP-5C-5',
    severity: 'INFO',
    status: 'CLOSED_IN_R1_1',
    summary: 'Pin-bridge worker thread leak / CLI hang on offline slots resolved.',
    evidence: 'Offline slots never call acquireReadPin (matching frozen r1.4/runner.mjs:1644-1647). R1.1 removes the unused hasVerifiedNonDeletablePinProvider requirement and stops instantiating createLiveQualifiedWindowsPinBridge in runStage5cOfflineSlot.',
  }),
  freeze({
    id: 'GAP-5C-6',
    severity: 'INFO',
    status: 'CLOSED_IN_R1_2',
    summary: 'Synchronous between-role host sampling redesigned as async periodic during-slot monitor with plain-text power parsing & clean stop/kill.',
    evidence: 'R1.1 introduced duringHostMonitor ({ start, drainSamples, stop }) + validateDuringHostSampleBatch; R1.2 replaces JSON.parse with plain-text parsePowerHelperStdout, adds execFile stop/kill + stopped guard, and enforces sampleCount >= 1 at final check.',
  }),
]);

function safeErrMsg(err, fallback = 'UNKNOWN_ERROR') {
  try {
    if (err == null) return fallback;
    if (typeof err === 'string') return err.length > 0 ? err : fallback;
    if (typeof err === 'object' && typeof err.message === 'string' && err.message.length > 0) return err.message;
    const s = String(err);
    return s.length > 0 ? s : fallback;
  } catch {
    return fallback;
  }
}

function setsEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

function hashRecordSubset(recordsMap) {
  return hash(
    [...recordsMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => ({
        roleKey: k,
        status: v.status,
        recordHash: v.recordHash,
        slotId: v.slotId,
        invocationId: v.invocationId ?? null,
        fitHash: v.fitHash ?? null,
        inputHash: v.inputHash ?? null,
        errorCode: v.errorCode ?? null,
      }))
  );
}

/**
 * Extracts and validates the predecessor post-ack elapsed time from either
 * `observedPostAckMs` or `observedPostAckElapsedMs` (the canonical summary field).
 */
export function extractRequiredPriorObservedPostAckMs(priorBatchEvidence) {
  check(priorBatchEvidence != null && typeof priorBatchEvidence === 'object', 'PRIOR_BATCH_EVIDENCE_MISSING');
  const hasMs = priorBatchEvidence.observedPostAckMs !== undefined && priorBatchEvidence.observedPostAckMs !== null;
  const hasElapsed =
    priorBatchEvidence.observedPostAckElapsedMs !== undefined && priorBatchEvidence.observedPostAckElapsedMs !== null;
  if (hasMs && hasElapsed) {
    check(
      typeof priorBatchEvidence.observedPostAckMs === 'number' &&
        typeof priorBatchEvidence.observedPostAckElapsedMs === 'number' &&
        Number.isFinite(priorBatchEvidence.observedPostAckMs) &&
        Number.isFinite(priorBatchEvidence.observedPostAckElapsedMs) &&
        Math.abs(priorBatchEvidence.observedPostAckMs - priorBatchEvidence.observedPostAckElapsedMs) <= 1e-9,
      'PRIOR_OBSERVED_POST_ACK_MS_CONFLICT'
    );
  }
  const raw = hasMs ? priorBatchEvidence.observedPostAckMs : (hasElapsed ? priorBatchEvidence.observedPostAckElapsedMs : null);
  check(
    typeof raw === 'number' &&
      Number.isFinite(raw) &&
      raw >= 0 &&
      raw <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
    `PRIOR_OBSERVED_POST_ACK_MS_MISSING_OR_INVALID:${String(raw)}`
  );
  return raw;
}

/**
 * Ensures a broker port created by brokerPortFactory() is positively verified exited
 * if an abrupt throw occurs before observeWindowsBrokerRole() returns verified termination.
 * Design R10 policy: skip kill if confirmed exited (strictly === false); otherwise request
 * kill once and independently re-check isBrokerAlive() === false.
 */
async function ensureBrokerTerminatedAfterAbruptThrow(port) {
  let aliveBefore = undefined;
  try {
    const fn = port?.isBrokerAlive;
    if (typeof fn === 'function') aliveBefore = fn.call(port);
  } catch {
    aliveBefore = undefined;
  }
  if (aliveBefore === false) {
    return freeze({ brokerTerminationVerified: true, killRequested: false });
  }
  let killRequested = false;
  try {
    const killFn = port?.killBroker;
    if (typeof killFn === 'function') {
      killRequested = true;
      await killFn.call(port);
    }
  } catch {
    // Re-check liveness independently below.
  }
  let aliveAfter = undefined;
  try {
    const fn = port?.isBrokerAlive;
    if (typeof fn === 'function') aliveAfter = fn.call(port);
  } catch {
    aliveAfter = undefined;
  }
  return freeze({ brokerTerminationVerified: aliveAfter === false, killRequested });
}

export function buildExpectedOfflineRolesMap() {
  const panel15Seeds = [...REGISTERED_PRIMARY_SEEDS, ...REGISTERED_DIAGNOSTIC_SEEDS];
  const expected = new Map();
  for (const family of ['C', 'V']) {
    for (const rho of ['0.20', '0.50', '0.80']) {
      for (const candidate of ['M', 'D']) {
        for (const seed of panel15Seeds) {
          const isPrimarySeed = REGISTERED_PRIMARY_SEEDS.includes(seed);
          const roleKey = `fit-4x-pooled|${family}|${rho}|${candidate}|${seed}`;
          expected.set(roleKey, {
            fitTier: 'fit-4x-pooled',
            family,
            rho,
            candidate,
            seed,
            isPrimaryConfirmatory: isPrimarySeed,
            isIn15SeedPanel: true,
            isAblationExtra: false,
            diagnosticOnly: !isPrimarySeed,
            roleKey,
          });
        }
      }
    }
  }
  for (const fitTier of ['fit-1x-seg1', 'fit-2x-seg1-2']) {
    for (const family of ['C', 'V']) {
      for (const rho of ['0.20', '0.50', '0.80']) {
        for (const candidate of ['M', 'D']) {
          for (const seed of REGISTERED_PRIMARY_SEEDS) {
            const roleKey = `${fitTier}|${family}|${rho}|${candidate}|${seed}`;
            expected.set(roleKey, {
              fitTier,
              family,
              rho,
              candidate,
              seed,
              isPrimaryConfirmatory: false,
              isIn15SeedPanel: false,
              isAblationExtra: true,
              diagnosticOnly: true,
              roleKey,
            });
          }
        }
      }
    }
  }
  check(expected.size === 252, 'EXPECTED_OFFLINE_ROLES_BUILD_INVALID');
  return expected;
}

function validateLockedPooledFit(fit, expectedFamily) {
  check(fit && typeof fit === 'object' && !Array.isArray(fit), `LOCKED_FIT_INVALID:${expectedFamily}`);
  check(fit.family === expectedFamily, `LOCKED_FIT_FAMILY_MISMATCH:${expectedFamily}:${fit.family}`);
  check(fit.fitTier === 'fit-4x-pooled', `LOCKED_FIT_TIER_MISMATCH:${expectedFamily}:${fit.fitTier}`);
  check(fit.isPrimaryFit === true && fit.lockedBeforeHeldout === true, `LOCKED_FIT_PRIMARY_FLAG_INVALID:${expectedFamily}`);
  const { fitHash, ...body } = fit;
  check(typeof fitHash === 'string' && HEX64_RE.test(fitHash), `LOCKED_FIT_HASH_MISSING:${expectedFamily}`);
  check(hash(body) === fitHash, `LOCKED_FIT_HASH_MISMATCH:${expectedFamily}`);
  return fitHash;
}

function buildExpectedFitHashMap({ lockedFitC, lockedFitV, ablationFitHashes }) {
  const map = {};
  if (lockedFitC != null) map['fit-4x-pooled|C'] = validateLockedPooledFit(lockedFitC, 'C');
  if (lockedFitV != null) map['fit-4x-pooled|V'] = validateLockedPooledFit(lockedFitV, 'V');
  if (ablationFitHashes != null) {
    check(typeof ablationFitHashes === 'object' && !Array.isArray(ablationFitHashes), 'ABLATION_FIT_HASHES_INVALID');
    for (const [k, v] of Object.entries(ablationFitHashes)) {
      if (POOLED_FIT_KEYS.has(k)) throw new Error(`ABLATION_POOLED_KEY_OVERRIDE_FORBIDDEN:${k}`);
      if (!ALLOWED_ABLATION_FIT_KEYS.has(k)) throw new Error(`ABLATION_FIT_KEY_UNKNOWN:${k}`);
      check(typeof v === 'string' && HEX64_RE.test(v), `ABLATION_FIT_HASH_INVALID:${k}`);
      map[k] = v;
    }
  }
  return Object.keys(map).length > 0 ? map : null;
}

function validateHostPreflight(host) {
  check(host && typeof host === 'object', 'HOST_STATUS_MISSING');
  check(
    typeof host.availableMiB === 'number' &&
      Number.isFinite(host.availableMiB) &&
      host.availableMiB >= CONFIRMATORY_LIMITS.minAvailableBeforeMiB,
    `PRELAUNCH_RAM_BELOW_2048:${host.availableMiB}`
  );
  check(
    Number.isSafeInteger(host.logicalCpus) && host.logicalCpus >= CONFIRMATORY_LIMITS.minLogicalCpus,
    `LOW_LOGICAL_CPUS:${host.logicalCpus}`
  );
  check(host.acStatus === 'Online', `AC_POWER_NOT_ONLINE:${host.acStatus}`);
}

/**
 * Validates a batch of periodic during-slot host samples and checks for monitor stall
 * against `referenceEndMs` (when provided).
 */
export function validateDuringHostSampleBatch(samples, state, { referenceEndMs = null, requireAtLeastOneSample = false } = {}) {
  check(Array.isArray(samples), 'DURING_HOST_SAMPLES_INVALID');
  check(state && typeof state === 'object', 'DURING_HOST_MONITOR_STATE_INVALID');
  for (const sample of samples) {
    check(sample && typeof sample === 'object', 'DURING_HOST_SAMPLE_MISSING');
    check(
      typeof sample.tMs === 'number' && Number.isFinite(sample.tMs) && sample.tMs >= 0,
      `DURING_HOST_TIME_INVALID:${sample.tMs}`
    );
    const prevMs = state.lastSampleMs !== null ? state.lastSampleMs : state.startMs;
    const gap = sample.tMs - prevMs;
    check(gap >= 0, `DURING_HOST_TIME_REGRESSION:${gap}`);
    check(gap <= CONFIRMATORY_LIMITS.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:${gap}`);
    check(
      typeof sample.freeMiB === 'number' &&
        Number.isFinite(sample.freeMiB) &&
        sample.freeMiB >= CONFIRMATORY_LIMITS.minAvailableDuringMiB,
      `DURING_RAM_BELOW_1536:${sample.freeMiB}`
    );
    check(sample.acStatus === 'Online', `DURING_AC_POWER_NOT_ONLINE:${sample.acStatus}`);
    state.lastSampleMs = sample.tMs;
    state.sampleCount += 1;
    if (state.minFreeMiB === null || sample.freeMiB < state.minFreeMiB) {
      state.minFreeMiB = sample.freeMiB;
    }
    if (gap > state.maxGapMs) {
      state.maxGapMs = gap;
    }
  }
  if (referenceEndMs !== null) {
    check(
      typeof referenceEndMs === 'number' && Number.isFinite(referenceEndMs) && referenceEndMs >= 0,
      `DURING_HOST_REFERENCE_TIME_INVALID:${referenceEndMs}`
    );
    const prevMs = state.lastSampleMs !== null ? state.lastSampleMs : state.startMs;
    const stallGap = referenceEndMs - prevMs;
    check(stallGap >= 0, `DURING_HOST_TIME_REGRESSION:REF:${stallGap}`);
    check(stallGap <= CONFIRMATORY_LIMITS.monitorMaxGapMs, `MONITOR_GAP_EXCEEDED:STALLED:${stallGap}`);
    if (stallGap > state.maxGapMs) {
      state.maxGapMs = stallGap;
    }
  }
  if (requireAtLeastOneSample) {
    check(state.sampleCount >= 1, 'DURING_HOST_NO_SAMPLES_COLLECTED');
  }
  return state;
}

/**
 * Strictly validates one stdout frame emitted by stage5-offline-worker.mjs.
 * Requires `frame.record`, `frame.withinRecordCap === true`, valid bounded `frame.compactBytes`,
 * exact `recordHash`, `packetSha256`, `slotId`, `invocationId`, `fitHash`, `status`, `errorCode`,
 * `inputHash`, and exact `frame.metrics` === `frame.record.metrics` parity (and null metrics on ERROR).
 */
export function validateWorkerOutcomeFrame(frame, {
  entry,
  packetSha256,
  slotId,
  invocationId,
  expectedProfileFitHash,
  expectedRateAnchorFitHash,
}) {
  check(frame && typeof frame === 'object' && !Array.isArray(frame), 'WORKER_FRAME_INVALID');
  check(frame.roleKey === entry.roleKey, `WORKER_FRAME_ROLE_MISMATCH:${String(frame.roleKey)}`);
  check(frame.status === 'SUCCESS' || frame.status === 'ERROR', `WORKER_FRAME_STATUS_INVALID:${String(frame.status)}`);
  check(frame.withinRecordCap === true, `WORKER_FRAME_RECORD_CAP_FLAG_INVALID:${entry.roleKey}`);
  check(
    Number.isSafeInteger(frame.compactBytes) &&
      frame.compactBytes > 0 &&
      frame.compactBytes <= OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes,
    `WORKER_FRAME_COMPACT_BYTES_INVALID:${entry.roleKey}:${String(frame.compactBytes)}`
  );
  if (frame.profileFitHash !== undefined) {
    check(frame.profileFitHash === expectedProfileFitHash, `WORKER_FRAME_PROFILE_FIT_MISMATCH:${entry.roleKey}`);
  }
  if (frame.rateAnchorFitHash !== undefined) {
    check(frame.rateAnchorFitHash === expectedRateAnchorFitHash, `WORKER_FRAME_ANCHOR_FIT_MISMATCH:${entry.roleKey}`);
  }

  check(
    frame.record != null && typeof frame.record === 'object' && !Array.isArray(frame.record),
    `WORKER_FRAME_RECORD_MISSING:${entry.roleKey}`
  );
  const rec = frame.record;
  validateConfirmatoryOfflineRecordEnvelope(rec, {
    requireRecordHash: true,
    expectedRoleKey: entry.roleKey,
    label: entry.roleKey,
  });
  const { recordHash, ...recBody } = rec;
  check(hash(recBody) === recordHash, `WORKER_FRAME_RECORD_HASH_MISMATCH:${entry.roleKey}`);
  check(rec.packetSha256 === packetSha256, `WORKER_FRAME_RECORD_PACKET_MISMATCH:${entry.roleKey}`);
  check(rec.slotId === slotId, `WORKER_FRAME_RECORD_SLOT_MISMATCH:${entry.roleKey}`);
  check(rec.invocationId === invocationId, `WORKER_FRAME_RECORD_INVOCATION_MISMATCH:${entry.roleKey}`);
  check(rec.fitHash === expectedProfileFitHash, `WORKER_FRAME_RECORD_FIT_MISMATCH:${entry.roleKey}`);
  check(rec.status === frame.status, `WORKER_FRAME_RECORD_STATUS_MISMATCH:${entry.roleKey}`);
  check(rec.errorCode === (frame.errorCode ?? null), `WORKER_FRAME_RECORD_ERROR_MISMATCH:${entry.roleKey}`);
  check(rec.inputHash === (frame.inputHash ?? null), `WORKER_FRAME_RECORD_INPUT_HASH_MISMATCH:${entry.roleKey}`);
  const actualCompactBytes = serializeCompactCanonical(rec).length;
  check(
    frame.compactBytes === actualCompactBytes,
    `WORKER_FRAME_COMPACT_BYTES_MISMATCH:${entry.roleKey}:claimed=${frame.compactBytes}:actual=${actualCompactBytes}`
  );

  if (frame.status === 'SUCCESS') {
    check(
      frame.metrics != null && typeof frame.metrics === 'object' && !Array.isArray(frame.metrics),
      `WORKER_FRAME_METRICS_MISSING:${entry.roleKey}`
    );
    check(
      rec.metrics != null && typeof rec.metrics === 'object' && !Array.isArray(rec.metrics),
      `WORKER_FRAME_RECORD_METRICS_MISSING:${entry.roleKey}`
    );
    check(
      hash(frame.metrics) === hash(rec.metrics),
      `WORKER_FRAME_RECORD_METRICS_MISMATCH:${entry.roleKey}`
    );
    return freeze({
      status: 'SUCCESS',
      inputHash: frame.inputHash,
      metrics: frame.metrics,
      profileFitHash: expectedProfileFitHash,
      rateAnchorFitHash: expectedRateAnchorFitHash,
    });
  }

  check(
    (frame.metrics === null || frame.metrics === undefined) && rec.metrics === null,
    `WORKER_FRAME_ERROR_METRICS_FORBIDDEN:${entry.roleKey}`
  );
  return freeze({
    status: 'ERROR',
    errorCode: frame.errorCode,
  });
}

function verifyPredecessorOnDisk(
  store,
  expectedFromBatch,
  priorBatchEvidence,
  { expectedPacketSha256, expectedObservedPostAckMs, isDryRunForTestOnly, allowedActiveLockInvocationId }
) {
  return store.verifyAuthoritativeUnitCompletion(expectedFromBatch, {
    expectedPacketSha256,
    expectedAttemptSha256: priorBatchEvidence.attemptSha256,
    expectedTranscriptSha256: priorBatchEvidence.transcriptSha256,
    expectedFinalizationSha256: priorBatchEvidence.finalizationSha256,
    expectedObserverAckSha256: priorBatchEvidence.observerAckSha256,
    expectedContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
    expectedObservedPostAckMs,
    isDryRunForTestOnly,
    requiredOnDisk: true,
    allowedActiveLockInvocationId,
  });
}

function isDeterministicValidationError(msg) {
  if (
    msg.startsWith('PREDECESSOR_OBSERVER_ACK_DISK_HASH_MISMATCH') ||
    msg.startsWith('PREDECESSOR_OBSERVER_ACK_TIMING_MISMATCH') ||
    msg.includes('_MISSING_ON_DISK') ||
    msg.includes('_INCOMPLETE_ON_DISK')
  ) {
    return false;
  }
  return (
    msg.startsWith('PREDECESSOR_OBSERVER_ACK_') ||
    msg.startsWith('PREDECESSOR_CONTINUATION_GRANT_') ||
    msg.startsWith('PREDECESSOR_FINALIZATION_') ||
    msg.startsWith('PREDECESSOR_ATTEMPT_') ||
    msg.startsWith('PREDECESSOR_TRANSCRIPT_') ||
    msg.startsWith('SYNTHETIC_OBSERVER_ACK_FORBIDDEN_IN_LIVE_MODE') ||
    msg.startsWith('SYNTHETIC_CONTINUATION_GRANT_FORBIDDEN_IN_LIVE_MODE') ||
    msg.startsWith('STUDY_BYTE_CAP_EXCEEDED')
  );
}

function finalizeSlotInvocation({
  store,
  slotId,
  invocationId,
  packetSha256,
  attemptRecord,
  transcriptPayload,
  fatalError,
  clock,
  postAckStartMs,
}) {
  let effectiveError = fatalError;
  let tx = null;
  let transcriptWriteElapsedMs = null;
  let finalizationWriteElapsedMs = 0;

  try {
    tx = store.writeProcessTranscript(
      slotId,
      invocationId,
      {
        ...transcriptPayload,
        format: TRANSCRIPT_FORMAT,
        transcriptAuthority: 'WORKER_PROVISIONAL',
        eligibleForContinuation: false,
        workerOutcome: effectiveError ? 'FAILED' : 'WORKER_CLEAN_PENDING_FINALIZATION',
        status: effectiveError ? 'FAILED' : 'PROVISIONAL_PENDING_FINALIZATION',
        attemptSha256: attemptRecord.sha256,
        error: effectiveError,
      },
      { attemptConsumedByThisInvocation: true }
    );
  } catch (txErr) {
    const msg = `TRANSCRIPT_WRITE_FAILED:${safeErrMsg(txErr)}`;
    effectiveError = effectiveError ? `${effectiveError};${msg}` : msg;
  }

  const afterTxMs = clock.nowMs();
  transcriptWriteElapsedMs = afterTxMs - postAckStartMs;
  if (transcriptWriteElapsedMs < 0) {
    const msg = `FINALIZATION_CLOCK_REGRESSION:${transcriptWriteElapsedMs}`;
    effectiveError = effectiveError ? `${effectiveError};${msg}` : msg;
  } else if (!effectiveError && transcriptWriteElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {
    effectiveError = `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${transcriptWriteElapsedMs}`;
  }

  if (effectiveError != null || tx == null) {
    try {
      store.writeFinalizationRecord(slotId, invocationId, {
        authority: 'WORKER_PROVISIONAL_FINALIZER',
        status: 'FAILED',
        eligibleForContinuation: false,
        packetSha256,
        attemptSha256: attemptRecord.sha256,
        transcriptSha256: tx?.sha256 ?? null,
        transcriptWriteElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
        failureReason: effectiveError,
      });
    } catch {
      // Absence of observer-ack/continuation-grant remains fail-closed.
    }
    return freeze({
      status: 'FAILED',
      eligibleForContinuation: false,
      transcriptSha256: tx?.sha256 ?? null,
      finalizationSha256: null,
      transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: 0,
      postAckElapsedMs: clock.nowMs() - postAckStartMs,
      error: effectiveError,
    });
  }

  const finalizationWriteStartMs = clock.nowMs();
  let fin = null;
  try {
    store.verifyStudyIntegrity();
    fin = store.writeFinalizationRecord(
      slotId,
      invocationId,
      {
        authority: 'WORKER_PROVISIONAL_FINALIZER',
        status: 'PROVISIONAL_AWAITING_OBSERVER',
        eligibleForContinuation: false,
        packetSha256,
        attemptSha256: attemptRecord.sha256,
        transcriptSha256: tx.sha256,
        transcriptWriteElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
        failureReason: null,
      },
      {
        preCommitDeadlineCheck: () => {
          const now = clock.nowMs();
          const elapsed = now - postAckStartMs;
          check(now >= finalizationWriteStartMs && elapsed >= 0, `FINALIZATION_CLOCK_REGRESSION:${elapsed}`);
          check(elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs, `POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`);
        },
      }
    );
  } catch (finErr) {
    effectiveError = safeErrMsg(finErr);
    try {
      store.writeFinalizationRecord(slotId, invocationId, {
        authority: 'WORKER_PROVISIONAL_FINALIZER',
        status: 'FAILED',
        eligibleForContinuation: false,
        packetSha256,
        attemptSha256: attemptRecord.sha256,
        transcriptSha256: tx.sha256,
        transcriptWriteElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
        failureReason: effectiveError,
      });
    } catch {
      // Absence of observer-ack/continuation-grant remains fail-closed.
    }
    return freeze({
      status: 'FAILED',
      eligibleForContinuation: false,
      transcriptSha256: tx.sha256,
      finalizationSha256: null,
      transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: clock.nowMs() - finalizationWriteStartMs,
      postAckElapsedMs: clock.nowMs() - postAckStartMs,
      error: effectiveError,
    });
  }

  const afterRenameMs = clock.nowMs();
  finalizationWriteElapsedMs = afterRenameMs - finalizationWriteStartMs;
  const totalPostAckElapsedMs = afterRenameMs - postAckStartMs;
  if (afterRenameMs < finalizationWriteStartMs || totalPostAckElapsedMs > CONFIRMATORY_LIMITS.supervisorAckAllowanceMs) {
    effectiveError = afterRenameMs < finalizationWriteStartMs
      ? `FINALIZATION_CLOCK_REGRESSION:${afterRenameMs - finalizationWriteStartMs}`
      : `FINALIZATION_RENAME_WALL_ALLOWANCE_EXCEEDED:${totalPostAckElapsedMs}`;
    try {
      store.writeFinalizationConflict(slotId, invocationId, {
        format: FINALIZATION_CONFLICT_FORMAT,
        status: 'REVOKED_OVER_BUDGET',
        packetSha256,
        revokedFinalizationSha256: fin.sha256,
        totalPostAckElapsedMs,
        maxAckAllowanceMs: CONFIRMATORY_LIMITS.supervisorAckAllowanceMs,
      });
    } catch {
      // Absent grant remains fail-closed.
    }
    return freeze({
      status: 'FAILED',
      eligibleForContinuation: false,
      transcriptSha256: tx.sha256,
      finalizationSha256: null,
      transcriptWriteElapsedMs,
      finalizationWriteElapsedMs,
      postAckElapsedMs: totalPostAckElapsedMs,
      error: effectiveError,
    });
  }

  return freeze({
    status: 'PROVISIONAL_COMPLETED',
    eligibleForContinuation: false,
    transcriptSha256: tx.sha256,
    finalizationSha256: fin.sha256,
    transcriptWriteElapsedMs,
    finalizationWriteElapsedMs,
    postAckElapsedMs: totalPostAckElapsedMs,
    error: null,
  });
}

function reconcileObserverCompletion({
  store,
  slotId,
  invocationId,
  packetSha256,
  attemptSha256,
  finalized,
  activeObserver,
  clock,
  postAckStartMs,
  isDryRunForTestOnly,
  onUnreconcilableFailure,
}) {
  let obsRes = null;
  let obsErr = null;
  try {
    obsRes = activeObserver({
      store,
      unitId: slotId,
      invocationId,
      packetSha256,
      attemptSha256,
      transcriptSha256: finalized.transcriptSha256,
      finalizationSha256: finalized.finalizationSha256,
      workerResult: finalized,
      postAckStartMs,
    });
  } catch (err) {
    obsErr = err;
  }

  let verifiedObs = null;
  let recErr = null;
  try {
    verifiedObs = store.verifyObserverAckForGrant(slotId, {
      expectedPacketSha256: packetSha256,
      expectedAttemptSha256: attemptSha256,
      expectedTranscriptSha256: finalized.transcriptSha256,
      expectedFinalizationSha256: finalized.finalizationSha256,
      expectedInvocationId: invocationId,
      isDryRunForTestOnly,
      requiredOnDisk: true,
      allowedActiveLockInvocationId: invocationId,
    });
    store.verifyStudyIntegrity();
  } catch (err) {
    recErr = err;
  }

  const writeVerifiedConflict = typeof store.writeAndVerifyFinalizationConflict === 'function'
    ? store.writeAndVerifyFinalizationConflict
    : store.writeFinalizationConflict;

  function failWithConflict(recMsg, obsMsg) {
    const isAckMissingErr = recMsg.startsWith('PREDECESSOR_OBSERVER_ACK_MISSING_ON_DISK');
    const isValidationFailure = !isAckMissingErr && isDeterministicValidationError(recMsg);
    let ackRemoved = false;
    let removeErrMsg = null;
    try {
      const remRes = store.removeUnverifiedObserverAck(slotId);
      ackRemoved = remRes?.existedBefore === true && remRes?.removed === true;
    } catch (remErr) {
      ackRemoved = false;
      removeErrMsg = safeErrMsg(remErr);
    }
    const conflictStatus = ackRemoved
      ? 'REVOKED_ACK_REMOVED_DEFENSE_IN_DEPTH'
      : isAckMissingErr && obsErr != null
        ? 'REVOKED_OBSERVER_PUBLICATION_FAILED_OR_UNVERIFIED'
        : isValidationFailure
          ? 'REVOKED_INVALID_RECONCILIATION'
          : 'REVOKED_RECONCILIATION_FAILURE';
    try {
      const conflictWritten = writeVerifiedConflict(slotId, invocationId, {
        format: FINALIZATION_CONFLICT_FORMAT,
        status: conflictStatus,
        packetSha256,
        reconciliationError: recMsg,
        observerError: obsMsg,
        ackRemoved,
        removeError: removeErrMsg,
      });
      return freeze({
        status: 'FAILED',
        eligibleForContinuation: false,
        observerAckSha256: null,
        continuationGrantSha256: null,
        observedPostAckElapsedMs: null,
        error: isValidationFailure ? `OBSERVER_ACK_FAILED:${recMsg}` : `OBSERVER_ACK_RECONCILIATION_FAILED:${recMsg}`,
        postPublishDiagnostic: obsMsg,
        observerReconciliation: freeze({
          outcome: ackRemoved ? 'RECONCILIATION_FAILED_ACK_REMOVED' : 'RECONCILIATION_FAILED_CONFLICT_RECORDED',
          durableDecision: 'FAILED_CONFLICT_RECORDED',
          conflictRecorded: true,
          conflictSha256: conflictWritten?.sha256 ?? null,
          authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
          publicationFailed: true,
        }),
      });
    } catch (conflictErr) {
      onUnreconcilableFailure();
      throw new Error(`UNRECONCILABLE_OBSERVER_ACK_STORAGE_FAILURE:${slotId}:${recMsg}:${safeErrMsg(conflictErr)}`);
    }
  }

  if (verifiedObs == null || recErr != null) {
    return failWithConflict(safeErrMsg(recErr), obsErr != null ? safeErrMsg(obsErr) : null);
  }

  let grantWritten = null;
  let grantErr = null;
  try {
    grantWritten = store.writeContinuationGrant(
      slotId,
      invocationId,
      {
        packetSha256,
        attemptSha256,
        transcriptSha256: finalized.transcriptSha256,
        finalizationSha256: finalized.finalizationSha256,
        observerAckSha256: verifiedObs.observerAckSha256,
        observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
      },
      {
        isDryRunForTestOnly,
        allowedActiveLockInvocationId: invocationId,
        preCommitDeadlineCheck: () => {
          const elapsed = clock.assertOpen() - postAckStartMs;
          check(elapsed >= 0 && elapsed >= verifiedObs.observedPostAckElapsedMs, `CONTINUATION_GRANT_CLOCK_REGRESSION:${elapsed}`);
          check(elapsed <= CONFIRMATORY_LIMITS.supervisorAckAllowanceMs, `CONTINUATION_GRANT_POST_ACK_WALL_ALLOWANCE_EXCEEDED:${elapsed}`);
        },
      }
    );
  } catch (err) {
    grantErr = err;
  }

  if (grantErr != null) {
    try {
      const reconciledGrant = store.verifyAuthoritativeUnitCompletion(slotId, {
        expectedPacketSha256: packetSha256,
        expectedAttemptSha256: attemptSha256,
        expectedTranscriptSha256: finalized.transcriptSha256,
        expectedFinalizationSha256: finalized.finalizationSha256,
        expectedObserverAckSha256: verifiedObs.observerAckSha256,
        expectedInvocationId: invocationId,
        isDryRunForTestOnly,
        requiredOnDisk: true,
        allowedActiveLockInvocationId: invocationId,
      });
      return freeze({
        status: 'VERIFIED_COMPLETED',
        eligibleForContinuation: true,
        observerAckSha256: reconciledGrant.observerAckSha256,
        continuationGrantSha256: reconciledGrant.continuationGrantSha256,
        observedPostAckElapsedMs: reconciledGrant.observedPostAckElapsedMs,
        error: null,
        postPublishDiagnostic: `GRANT_POST_PUBLISH_ERROR:${safeErrMsg(grantErr)}`,
        observerReconciliation: freeze({
          outcome: 'RECONCILED_GRANT_PUBLISHED_AFTER_POST_PUBLISH_ERROR',
          authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
          publicationFailed: false,
          reconciledFromDisk: true,
        }),
      });
    } catch (verifyGrantErr) {
      const corr = store.corroborateContinuationGrantAbsence(slotId);
      if (corr.classification === 'UNANIMOUS_ABSENT') {
        return failWithConflict(`CONTINUATION_GRANT_PUBLISH_FAILED:${safeErrMsg(grantErr)}`, obsErr != null ? safeErrMsg(obsErr) : null);
      }
      onUnreconcilableFailure();
      throw new Error(`UNRECONCILABLE_CONTINUATION_GRANT_STORAGE_FAILURE:${slotId}:${safeErrMsg(grantErr)}:${safeErrMsg(verifyGrantErr)}`);
    }
  }

  const digestMatch = obsRes != null && obsRes.observerAckSha256 === verifiedObs.observerAckSha256;
  const timingMatch =
    obsRes != null &&
    typeof obsRes.observedPostAckElapsedMs === 'number' &&
    Math.abs(obsRes.observedPostAckElapsedMs - verifiedObs.observedPostAckElapsedMs) <= 1e-9;

  return freeze({
    status: 'VERIFIED_COMPLETED',
    eligibleForContinuation: true,
    observerAckSha256: verifiedObs.observerAckSha256,
    continuationGrantSha256: grantWritten.sha256,
    observedPostAckElapsedMs: verifiedObs.observedPostAckElapsedMs,
    error: null,
    postPublishDiagnostic: obsErr != null
      ? safeErrMsg(obsErr)
      : digestMatch && timingMatch
        ? null
        : 'OBSERVER_CALLBACK_RETURN_MISMATCH_DISK',
    observerReconciliation: freeze({
      outcome: obsErr != null
        ? 'RECONCILED_PUBLISHED_AFTER_POST_PUBLISH_ERROR'
        : digestMatch && timingMatch
          ? 'PUBLISHED_CLEAN'
          : 'RECONCILED_PUBLISHED_AFTER_CALLBACK_RETURN_MISMATCH',
      authoritativeCommitPoint: AUTHORITATIVE_COMMIT_POINT,
      publicationFailed: false,
      reconciledFromDisk: true,
    }),
  });
}

function deadlineFault(err) {
  return err?.message === 'OFFLINE_SLOT_DEADLINE' || err?.message === 'SLOT_CLOCK_INVALID';
}

function tryRemoveScratchDir(dirPath) {
  try {
    if (fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {
    // Best-effort cleanup of parent role-spec scratch directory.
  }
}

/**
 * Executes ONE offline prediction slot (`offline-1` or `offline-2`) over frozen R1.4 primitives.
 * Enforces exact registered 6x42 = 252 split, locked 6-fit disk binding, predecessor chain
 * (including exact observedPostAckElapsedMs and non-null planIdentityHash checks), Option C
 * storage bounds, periodic async during-slot host monitoring, 300 s slot / 45 s role / 30 s
 * cleanup / 75 s reserve deadlines, 192 MiB peak commit ceiling, abrupt-throw broker cleanup,
 * single-use attempt consumption, no auto-retry, and full disk reconciliation before
 * authoritative continuation-grant publication.
 */
export async function runStage5cOfflineSlotCore({
  slotId,
  design,
  offlinePlan,
  expectedOfflinePlan = null,
  lockedFitC = null,
  lockedFitV = null,
  ablationFitHashes = null,
  expectedPlanIdentityHash = null,
  retainedRoleKeys = null,
  packetSha256,
  receipt,
  continuationReceipt = null,
  priorBatchEvidence = null,
  store,
  hostProbe,
  duringHostMonitor = null,
  fitBindingProvider,
  brokerPortFactory,
  scheduler,
  nodeExePath,
  workerScriptPath,
  v2BundleInfo = null,
  verifyPostBaseline = null,
  scratchBaseDir = null,
  clock: sourceClock,
  invocationId,
  completionObserver = undefined,
  verifyAllHeldoutOnDisk = true,
  isDryRunForTestOnly = false,
}) {
  const clock = makeSlotClock(sourceClock);
  const startMs = clock.nowMs();
  let attemptStarted = false;
  let initialDiskScan = null;
  let expectedRolesMap = null;
  let diskFitHashes = null;
  let diskFitsByTierFamily = null;
  let planIdentityHash = null;
  let admissionHash = null;
  let priorOnDisk = null;
  let studyLock = null;
  let retainStudyLock = false;
  let activeScratchRoot = null;
  let hostPreflight = null;
  let monitorStarted = false;
  const monitorState = {
    startMs,
    lastSampleMs: null,
    sampleCount: 0,
    minFreeMiB: null,
    maxGapMs: 0,
  };

  try {
    try {
      // Acquire exclusive study ownership from preflight through terminal publication.
      studyLock = store.acquireStudyLock({ unitId: slotId, invocationId, packetSha256 });

      check(STAGE5C_OFFLINE_SLOT_IDS.includes(slotId), `OFFLINE_SLOT_ID_INVALID:${String(slotId)}`);
      verifyConfirmatoryReceipt(receipt, {
        expectedPacketSha256: packetSha256,
        expectedUnitOrBatch: slotId,
        isDryRunForTestOnly,
      });
      if (!isDryRunForTestOnly) {
        check(
          receipt?.authorizedOfflinePredictions === 252,
          `OFFLINE_PREDICTIONS_COUNT_INVALID:${String(receipt?.authorizedOfflinePredictions)}`
        );
        check(
          receipt?.optionCStoragePolicyApproved === true,
          'OPTION_C_STORAGE_POLICY_NOT_APPROVED'
        );
        check(typeof completionObserver === 'function', 'INDEPENDENT_OBSERVER_REQUIRED_IN_LIVE_MODE');
        check(completionObserver.isSyntheticTestOnly !== true, 'SYNTHETIC_OBSERVER_FORBIDDEN_IN_LIVE_MODE');
        check(
          duringHostMonitor != null &&
            typeof duringHostMonitor.start === 'function' &&
            typeof duringHostMonitor.drainSamples === 'function' &&
            typeof duringHostMonitor.stop === 'function',
          'DURING_HOST_MONITOR_REQUIRED_IN_LIVE_MODE'
        );
        check(
          v2BundleInfo != null &&
            typeof v2BundleInfo.bundlePath === 'string' &&
            v2BundleInfo.bundlePath.trim().length > 0 &&
            typeof v2BundleInfo.bundleSha256 === 'string' &&
            HEX64_RE.test(v2BundleInfo.bundleSha256),
          'V2_BUNDLE_INFO_REQUIRED_IN_LIVE_MODE'
        );
        check(
          typeof verifyPostBaseline === 'function',
          'POST_BASELINE_VERIFIER_REQUIRED_IN_LIVE_MODE'
        );
      }

      const expectedFromBatch = STAGE5C_PRIOR_BATCH_BY_SLOT[slotId];
      check(priorBatchEvidence != null && typeof priorBatchEvidence === 'object', 'PRIOR_BATCH_EVIDENCE_MISSING');
      check(
        priorBatchEvidence.batchId === expectedFromBatch,
        `PRIOR_BATCH_ID_MISMATCH:expected=${expectedFromBatch}:actual=${priorBatchEvidence.batchId}`
      );
      const expectedPriorObservedPostAckMs = extractRequiredPriorObservedPostAckMs(priorBatchEvidence);
      verifyContinuationApproval(continuationReceipt, {
        expectedPacketSha256: packetSha256,
        expectedFromBatch,
        expectedToBatch: slotId,
        expectedPriorAttemptSha256: priorBatchEvidence.attemptSha256,
        expectedPriorTranscriptSha256: priorBatchEvidence.transcriptSha256,
        expectedPriorFinalizationSha256: priorBatchEvidence.finalizationSha256,
        expectedPriorObserverAckSha256: priorBatchEvidence.observerAckSha256,
        expectedPriorContinuationGrantSha256: priorBatchEvidence.continuationGrantSha256,
        expectedPriorObservedPostAckMs,
        isDryRunForTestOnly,
      });
      priorOnDisk = verifyPredecessorOnDisk(store, expectedFromBatch, priorBatchEvidence, {
        expectedPacketSha256: packetSha256,
        expectedObservedPostAckMs: expectedPriorObservedPostAckMs,
        isDryRunForTestOnly,
        allowedActiveLockInvocationId: invocationId,
      });
      check(
        typeof priorOnDisk.observedPostAckElapsedMs === 'number' &&
          Number.isFinite(priorOnDisk.observedPostAckElapsedMs) &&
          Math.abs(continuationReceipt.priorObservedPostAckMs - priorOnDisk.observedPostAckElapsedMs) <= 1e-9,
        'CONTINUATION_OUTER_TIMING_DISK_MISMATCH'
      );

      hostPreflight = hostProbe();
      validateHostPreflight(hostPreflight);

      const canonicalOfflinePlan = expectedOfflinePlan ?? buildConfirmatoryOfflinePlan(design);
      validateOfflinePlanBeforeAttempt(offlinePlan, canonicalOfflinePlan);
      expectedRolesMap = buildExpectedOfflineRolesMap();

      // Reconstruct all 6 fits strictly from durable on-disk fit segments.
      const persistedFits = store.loadAndVerifyPersistedFitSegments({
        expectedPacketSha256: packetSha256,
        isDryRunForTestOnly,
        allowedActiveLockInvocationId: invocationId,
      });
      const ablC = buildAblationFits(persistedFits.fitSegmentsC, 'C');
      const ablV = buildAblationFits(persistedFits.fitSegmentsV, 'V');
      diskFitsByTierFamily = freeze({
        'fit-1x-seg1|C': ablC.fit1x,
        'fit-2x-seg1-2|C': ablC.fit2x,
        'fit-4x-pooled|C': ablC.fit4x,
        'fit-1x-seg1|V': ablV.fit1x,
        'fit-2x-seg1-2|V': ablV.fit2x,
        'fit-4x-pooled|V': ablV.fit4x,
      });
      diskFitHashes = freeze({
        'fit-1x-seg1|C': ablC.fit1x.fitHash,
        'fit-2x-seg1-2|C': ablC.fit2x.fitHash,
        'fit-4x-pooled|C': ablC.fit4x.fitHash,
        'fit-1x-seg1|V': ablV.fit1x.fitHash,
        'fit-2x-seg1-2|V': ablV.fit2x.fitHash,
        'fit-4x-pooled|V': ablV.fit4x.fitHash,
      });

      const callerFitHashes = buildExpectedFitHashMap({ lockedFitC, lockedFitV, ablationFitHashes });
      if (callerFitHashes != null) {
        for (const key of REQUIRED_OFFLINE_FIT_KEYS) {
          if (callerFitHashes[key] !== undefined) {
            check(callerFitHashes[key] === diskFitHashes[key], `PREFLIGHT_RUNNER_FIT_DISK_MISMATCH:${key}`);
          }
        }
      }

      check(typeof fitBindingProvider === 'function', 'ADAPTER_FIT_BINDING_REQUIRED');
      const adapterBinding = fitBindingProvider();
      check(
        adapterBinding != null &&
          typeof adapterBinding === 'object' &&
          adapterBinding.fitHashesByTierFamily != null &&
          typeof adapterBinding.fitHashesByTierFamily === 'object',
        'ADAPTER_FIT_BINDING_INVALID'
      );
      for (const key of REQUIRED_OFFLINE_FIT_KEYS) {
        const adapterHash = adapterBinding.fitHashesByTierFamily[key] ?? null;
        check(adapterHash != null, `PREFLIGHT_ADAPTER_FIT_MISSING:${key}`);
        check(adapterHash === diskFitHashes[key], `PREFLIGHT_ADAPTER_FIT_MISMATCH:${key}`);
      }

      check(typeof brokerPortFactory === 'function', 'BROKER_PORT_FACTORY_REQUIRED');
      check(scheduler != null && typeof scheduler.at === 'function', 'SCHEDULER_REQUIRED');
      check(typeof nodeExePath === 'string' && nodeExePath.length > 0, 'NODE_EXE_PATH_REQUIRED');
      check(typeof workerScriptPath === 'string' && workerScriptPath.length > 0, 'WORKER_SCRIPT_PATH_REQUIRED');

      const allowedSlotIds = slotId === 'offline-1' ? [] : ['offline-1'];
      initialDiskScan = store.scanAndVerifyPersistedOfflineStore({
        expectedRolesMap,
        expectedPacketSha256: packetSha256,
        expectedFitHashByTierFamily: diskFitHashes,
        allowedSlotIds,
      });

      if (slotId === 'offline-1') {
        check(
          initialDiskScan.persistedTotalCount === 0 && initialDiskScan.unresolvedInterruptedCount === 0,
          `FRESH_OFFLINE_1_HAS_UNSUPPORTED_RECORDS:${initialDiskScan.persistedTotalCount}:${initialDiskScan.unresolvedInterruptedCount}`
        );
      } else {
        const priorTx = priorOnDisk.transcript;
        const priorInvId = priorOnDisk.attempt.invocationId;
        for (const [rk, rec] of initialDiskScan.retainedByRoleKey.entries()) {
          check(rec.slotId === 'offline-1', `PRIOR_RECORD_WRONG_SLOT:${rk}:${rec.slotId}`);
          check(rec.invocationId === priorInvId, `PRIOR_RECORD_INVOCATION_MISMATCH:${rk}`);
        }
        check(
          typeof priorTx.storeRecordsHash === 'string' && HEX64_RE.test(priorTx.storeRecordsHash),
          'PRIOR_STORE_RECORDS_HASH_MISSING_OR_INVALID'
        );
        check(Array.isArray(priorTx.processedRoleKeys), 'PRIOR_PROCESSED_ROLE_KEYS_MISSING');
        const expectedPriorSet = new Set(priorTx.processedRoleKeys);
        check(
          setsEqual(expectedPriorSet, initialDiskScan.retainedRoleKeys),
          `PRIOR_TRANSCRIPT_ROLE_SET_MISMATCH:tx=${expectedPriorSet.size}:disk=${initialDiskScan.retainedRoleKeys.size}`
        );
        check(
          initialDiskScan.persistedTotalCount === priorTx.persistedTotalCount &&
            initialDiskScan.persistedSuccessCount === priorTx.persistedSuccessCount &&
            initialDiskScan.persistedErrorCount === priorTx.persistedErrorCount,
          'PRIOR_TRANSCRIPT_OUTCOME_COUNTS_MISMATCH'
        );
        check(
          priorTx.storeRecordsHash === initialDiskScan.storeRecordsHash,
          `PRIOR_STORE_RECORDS_HASH_MISMATCH:expected=${priorTx.storeRecordsHash}:actual=${initialDiskScan.storeRecordsHash}`
        );
      }

      if (retainedRoleKeys != null) {
        check(retainedRoleKeys instanceof Set, 'RETAINED_ROLE_KEYS_MUST_BE_SET');
        check(
          setsEqual(retainedRoleKeys, initialDiskScan.retainedRoleKeys),
          `RETAINED_ROLE_KEYS_MISMATCH_DISK:claimed=${retainedRoleKeys.size}:verified=${initialDiskScan.retainedRoleKeys.size}`
        );
      }

      const remainingOfflineSlots = slotId === 'offline-1' ? 2 : 1;
      const admission = verifyAndAdmitRemainingStudyStorage({
        store,
        design,
        lockedFitC: ablC.fit4x,
        lockedFitV: ablV.fit4x,
        remainingPhysicalBatchIds: [],
        remainingOfflineSlots,
        verifiedPersistedOfflineCount: initialDiskScan.persistedTotalCount,
        packetSha256,
        isDryRunForTestOnly,
        allowedActiveLockInvocationId: invocationId,
      });
      planIdentityHash = admission.planIdentityHash;
      admissionHash = admission.admissionHash;
      if (expectedPlanIdentityHash != null) {
        check(expectedPlanIdentityHash === planIdentityHash, 'ADMISSION_STALE_FIT_OR_PLAN_CHANGED:planIdentity');
      }
      if (slotId === 'offline-1') {
        const priorPlanId = priorOnDisk?.transcript?.planIdentityHash;
        check(typeof priorPlanId === 'string' && HEX64_RE.test(priorPlanId), 'PRIOR_PLAN_IDENTITY_HASH_MISSING:offline-1');
        check(priorPlanId === planIdentityHash, 'PRIOR_HELDOUT_PLAN_IDENTITY_MISMATCH:offline-1');
      }
      if (slotId === 'offline-2') {
        const priorPlanId = priorOnDisk?.transcript?.planIdentityHash;
        check(typeof priorPlanId === 'string' && HEX64_RE.test(priorPlanId), 'PRIOR_PLAN_IDENTITY_HASH_MISSING:offline-2');
        check(priorPlanId === planIdentityHash, 'PRIOR_OFFLINE_PLAN_IDENTITY_MISMATCH:offline-2');
      }
      if (slotId === 'offline-1' && verifyAllHeldoutOnDisk) {
        for (const ho of ['heldout-1', 'heldout-2', 'heldout-3']) {
          const v = store.verifyAuthoritativeUnitCompletion(ho, {
            expectedPacketSha256: packetSha256,
            isDryRunForTestOnly,
            requiredOnDisk: true,
            allowedActiveLockInvocationId: invocationId,
          });
          const hoPlanId = v?.transcript?.planIdentityHash;
          check(typeof hoPlanId === 'string' && HEX64_RE.test(hoPlanId), `HELDOUT_PLAN_IDENTITY_HASH_MISSING:${ho}`);
          check(hoPlanId === planIdentityHash, `HELDOUT_PLAN_IDENTITY_MISMATCH:${ho}`);
        }
      }
      check(
        admission.admitted,
        `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${slotId}:peak=${admission.projectedPeakBytes}:cap=${admission.capBytes}:shortfall=${admission.shortfallBytes}`
      );

      // Exact Option C remaining-offline-storage peak loop accounting for unresolved markers too.
      const remainingOfflineRecords = Math.max(
        0,
        252 - initialDiskScan.persistedTotalCount - initialDiskScan.unresolvedInterruptedCount
      );
      const OFF = OPTION_C_SCHEMA_BOUNDS.maxConfirmatoryOfflineRecordBytes;
      const META = OPTION_C_SCHEMA_BOUNDS.maxMetadataBytesPerInvocation;
      let running = typeof store.getEffectiveChargedBytes === 'function'
        ? store.getEffectiveChargedBytes()
        : store.getTotalBytesUsed();
      let peak = running;
      for (let i = 0; i < remainingOfflineRecords; i++) {
        const p = running + ADMITTED_MARKER_MAX_BYTES + OFF * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
        if (p > peak) peak = p;
        running += OFF;
      }
      const finalMarkerAllowance = remainingOfflineRecords > 0 ? ADMITTED_MARKER_MAX_BYTES : 0;
      for (let sl = 0; sl < remainingOfflineSlots; sl++) {
        const p = running + finalMarkerAllowance + META * 2 + FAILURE_EVIDENCE_RESERVE_BYTES;
        if (p > peak) peak = p;
        running += META;
      }
      check(
        peak <= CONFIRMATORY_LIMITS.maxCumulativeStudyBytes,
        `STORAGE_REMAINING_STUDY_CAP_EXCEEDED:${slotId}:peak=${peak}:cap=${CONFIRMATORY_LIMITS.maxCumulativeStudyBytes}:shortfall=${peak - CONFIRMATORY_LIMITS.maxCumulativeStudyBytes}`
      );

      if (clock.end - clock.assertOpen() < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {
        throw new Error('SLOT_PREFLIGHT_RESERVE_EXHAUSTED');
      }
    } catch (err) {
      let wallMs = null;
      try { wallMs = clock.nowMs() - startMs; } catch { wallMs = null; }
      const rejectTx = store.writeProcessTranscript(
        slotId,
        invocationId,
        {
          status: 'REJECTED_PREFLIGHT',
          packetSha256,
          error: safeErrMsg(err),
          wallMs,
        },
        { attemptConsumedByThisInvocation: false }
      );
      return freeze({
        status: 'REJECTED_PREFLIGHT',
        attemptConsumed: false,
        error: safeErrMsg(err),
        rejectedTranscriptSha256: rejectTx.sha256,
      });
    }

    // --- Atomic single-use attempt consumption ---
    const attempt = store.consumeUnitAttemptAtomic(slotId, {
      invocationId,
      packetSha256,
      receiptSha256: hash(receipt),
      startedAt: clock.isoNow(),
      executionMode: isDryRunForTestOnly ? 'SYNTHETIC_DRY_RUN' : 'AUTHORIZED_CONFIRMATORY',
      preCommitCheck: () => { clock.assertOpen(); },
    });
    attemptStarted = true;

    activeScratchRoot = scratchBaseDir
      ? path.win32.join(scratchBaseDir, `sf-s5c-${invocationId}`)
      : path.join(os.tmpdir(), `sf-s5c-${invocationId}`);

    const allEntries = offlinePlan.batches.flatMap(b => b.records);
    const seenThisRun = new Set();
    const processed = [];
    const processedRoleKeys = [];
    let skipped = 0;
    let unresolvedSkipped = 0;
    let stopReason = null;
    let fatalError = null;

    try {
      if (duringHostMonitor != null) {
        monitorState.startMs = clock.nowMs();
        duringHostMonitor.start({
          slotId,
          invocationId,
          startMs: monitorState.startMs,
          intervalMs: 450,
        });
        monitorStarted = true;
        validateDuringHostSampleBatch(duringHostMonitor.drainSamples(), monitorState, {
          referenceEndMs: clock.nowMs(),
        });
      }

      for (const entry of allEntries) {
        check(!seenThisRun.has(entry.roleKey), `DUPLICATE_DISPATCH:${entry.roleKey}`);
        seenThisRun.add(entry.roleKey);

        if (initialDiskScan.retainedRoleKeys.has(entry.roleKey)) {
          const retainedRec = initialDiskScan.retainedByRoleKey.get(entry.roleKey);
          check(
            retainedRec != null &&
              (retainedRec.status === 'SUCCESS' || retainedRec.status === 'ERROR') &&
              typeof retainedRec.recordHash === 'string' &&
              HEX64_RE.test(retainedRec.recordHash),
            `RETAINED_OUTCOME_UNVERIFIED:${entry.roleKey}`
          );
          skipped++;
          continue;
        }
        if (initialDiskScan.unresolvedInterruptedRoleKeys.has(entry.roleKey)) {
          unresolvedSkipped++;
          continue;
        }

        const remainingBeforeReserve = clock.end - clock.assertOpen();
        if (remainingBeforeReserve < CONFIRMATORY_LIMITS.reserveOfflineWallMs) {
          stopReason = 'INSUFFICIENT_TIME_RESERVE';
          break;
        }

        if (monitorStarted) {
          validateDuringHostSampleBatch(duringHostMonitor.drainSamples(), monitorState, {
            referenceEndMs: clock.nowMs(),
          });
        }

        store.reserveForOfflineUnit(entry.roleKey);
        store.writeAdmittedRoleMarker(entry.roleKey, { slotId, invocationId, packetSha256 });

        const fitKey = `${entry.fitTier}|${entry.family}`;
        const fitHash = diskFitHashes[fitKey];
        const pooledFitKey = `fit-4x-pooled|${entry.family}`;
        const pooledFitHash = diskFitHashes[pooledFitKey];
        const dispatchFitBinding = freeze({
          expectedProfileFitHash: fitHash,
          expectedRateAnchorFitHash: pooledFitHash,
        });

        check(
          clock.end - clock.assertOpen() >= CONFIRMATORY_LIMITS.reserveOfflineWallMs,
          'INSUFFICIENT_DISPATCH_RESERVE'
        );

        const roleKeyHash = hash({ roleKey: entry.roleKey }).slice(0, 16);
        const roleScratchDir = path.join(activeScratchRoot, roleKeyHash);
        const ownedDir = path.join(roleScratchDir, 'owned');
        const roleFilePath = path.join(ownedDir, 'role-spec.json');
        fs.mkdirSync(ownedDir, { recursive: true });

        let port = null;
        let observed = null;
        try {
          const roleSpec = {
            packetSha256,
            slotId,
            invocationId,
            entry,
            fitsByTierFamily: diskFitsByTierFamily,
            expectedProfileFitHash: fitHash,
            expectedRateAnchorFitHash: pooledFitHash,
            ...(v2BundleInfo != null
              ? { v2BundlePath: v2BundleInfo.bundlePath, v2BundleSha256: v2BundleInfo.bundleSha256 }
              : {}),
          };
          fs.writeFileSync(roleFilePath, JSON.stringify(roleSpec), 'utf8');
          const launchSpec = buildChildLaunchSpec({
            roleFilePath,
            ownedDirectory: ownedDir,
            nodeExePath,
            workerScriptPath,
          });
          port = await brokerPortFactory({
            roleKey: entry.roleKey,
            slotId,
            invocationId,
            fitHashesByTierFamily: diskFitHashes,
          });
          if (!isDryRunForTestOnly) {
            check(isWatchdogPortLiveQualified(port), 'LIVE_WIN32_BROKER_UNQUALIFIED');
          }
          observed = await observeWindowsBrokerRole({
            port,
            scheduler,
            clock,
            request: {
              token: `${invocationId}/${entry.roleKey}`,
              entry,
              dispatchFitBinding,
              launchSpec,
            },
            allowSyntheticForTestOnly: isDryRunForTestOnly,
          });
        } finally {
          tryRemoveScratchDir(roleScratchDir);
          if (port != null && observed == null) {
            const term = await ensureBrokerTerminatedAfterAbruptThrow(port);
            if (term.brokerTerminationVerified !== true) {
              retainStudyLock = true;
            }
          }
        }

        if (monitorStarted) {
          validateDuringHostSampleBatch(duringHostMonitor.drainSamples(), monitorState, {
            referenceEndMs: clock.nowMs(),
          });
        }

        if (!observed || observed.ok !== true) {
          if (
            !observed ||
            observed.clean !== true ||
            observed.studyLockRetained === true ||
            observed.brokerTerminationVerified !== true
          ) {
            retainStudyLock = true;
          }
          throw new Error(observed?.reason ?? 'OBSERVER_FAILED');
        }

        clock.assertOpen();
        const rawOutcome = validateWorkerOutcomeFrame(observed.result, {
          entry,
          packetSha256,
          slotId,
          invocationId,
          expectedProfileFitHash: fitHash,
          expectedRateAnchorFitHash: pooledFitHash,
        });
        const recordBody = adaptConfirmatoryProducerOutcome({
          entry,
          rawOutcome,
          packetSha256,
          slotId,
          invocationId,
          fitHash,
        });
        clock.assertOpen();
        const written = store.writeOfflineRecord(entry.roleKey, recordBody);
        clock.assertOpen();
        store.clearAdmittedRoleMarker(entry.roleKey, {
          expectedRecordHash: written.recordHash,
          expectedSha256: written.sha256,
        });
        clock.assertOpen();
        processed.push({
          roleKey: entry.roleKey,
          status: recordBody.status,
          sha256: written.sha256,
          recordHash: written.recordHash,
        });
        processedRoleKeys.push(entry.roleKey);
      }
      if (monitorStarted) {
        const finalSamples = duringHostMonitor.stop();
        monitorStarted = false;
        validateDuringHostSampleBatch(finalSamples, monitorState, {
          referenceEndMs: clock.nowMs(),
          requireAtLeastOneSample: true,
        });
      }
      if (typeof verifyPostBaseline === 'function') {
        const postBase = verifyPostBaseline();
        check(postBase?.verified === true, 'PARENT_POST_BASELINE_FAILED');
      }
      clock.assertOpen();
      store.verifyStudyIntegrity();
    } catch (err) {
      fatalError = safeErrMsg(err);
      stopReason = 'ERROR';
    } finally {
      if (monitorStarted) {
        try {
          duringHostMonitor.stop();
        } catch {
          // Best-effort monitor stop on error path.
        }
        monitorStarted = false;
      }
      if (activeScratchRoot != null) {
        tryRemoveScratchDir(activeScratchRoot);
      }
    }

    // Mandatory final disk reconciliation (never trusts loop exit or counters).
    let finalDiskScan = null;
    let retainedSubsetTampered = false;
    try {
      finalDiskScan = store.scanAndVerifyPersistedOfflineStore({
        expectedRolesMap,
        expectedPacketSha256: packetSha256,
        expectedFitHashByTierFamily: diskFitHashes,
        allowedSlotIds: slotId === 'offline-1' ? ['offline-1'] : ['offline-1', 'offline-2'],
      });
      const finalRetainedSubset = new Map();
      for (const [rk, origRec] of initialDiskScan.retainedByRoleKey.entries()) {
        const curRec = finalDiskScan.retainedByRoleKey.get(rk);
        if (
          curRec == null ||
          curRec.recordHash !== origRec.recordHash ||
          curRec.status !== origRec.status ||
          curRec.slotId !== origRec.slotId ||
          curRec.invocationId !== origRec.invocationId ||
          curRec.fitHash !== origRec.fitHash ||
          curRec.inputHash !== origRec.inputHash ||
          curRec.errorCode !== origRec.errorCode
        ) {
          retainedSubsetTampered = true;
          throw new Error(`RETAINED_SUBSET_MUTATED_MID_INVOCATION:${rk}`);
        }
        finalRetainedSubset.set(rk, curRec);
      }
      if (hashRecordSubset(finalRetainedSubset) !== initialDiskScan.storeRecordsHash) {
        retainedSubsetTampered = true;
        throw new Error('RETAINED_SUBSET_MUTATED_MID_INVOCATION:HASH');
      }
    } catch (scanErr) {
      if (safeErrMsg(scanErr).startsWith('RETAINED_SUBSET_MUTATED_MID_INVOCATION')) {
        retainedSubsetTampered = true;
      }
      fatalError = fatalError
        ? `${fatalError};FINAL_DISK_SCAN:${safeErrMsg(scanErr)}`
        : `FINAL_DISK_SCAN:${safeErrMsg(scanErr)}`;
      stopReason = 'ERROR';
    }

    const all252OutcomesRetained =
      !retainedSubsetTampered &&
      finalDiskScan != null &&
      finalDiskScan.persistedTotalCount === 252 &&
      finalDiskScan.unresolvedInterruptedCount === 0 &&
      finalDiskScan.missingRoleCount === 0;
    const all252Succeeded =
      all252OutcomesRetained &&
      finalDiskScan.persistedSuccessCount === 252 &&
      finalDiskScan.persistedErrorCount === 0;

    try { clock.assertOpen(); } catch (err) {
      fatalError = safeErrMsg(err);
      stopReason = 'ERROR';
    }

    let studyCompletionState;
    if (retainedSubsetTampered) studyCompletionState = 'INCOMPLETE_RETAINED_SUBSET_TAMPERED';
    else if (finalDiskScan == null) studyCompletionState = 'INCOMPLETE_FINAL_SCAN_FAILED';
    else if (finalDiskScan.unresolvedInterruptedCount > 0) studyCompletionState = 'INCOMPLETE_WITH_UNRESOLVED_INTERRUPTED';
    else if (all252Succeeded) studyCompletionState = 'ALL_252_OUTCOMES_RETAINED_ALL_SUCCESS';
    else if (all252OutcomesRetained) studyCompletionState = 'ALL_252_OUTCOMES_RETAINED_WITH_ERRORS';
    else studyCompletionState = 'PARTIAL_RETAINED';

    if (all252OutcomesRetained && stopReason == null) {
      stopReason = 'ALL_252_RECORDS_COMPLETE';
    } else if (stopReason == null) {
      stopReason = 'INCOMPLETE_STUDY';
    }

    const slotCleanPartialInvocation =
      !fatalError &&
      !all252OutcomesRetained &&
      finalDiskScan != null &&
      finalDiskScan.unresolvedInterruptedCount === 0;

    const postAckStart = clock.nowMs();
    const finalized = finalizeSlotInvocation({
      store,
      slotId,
      invocationId,
      packetSha256,
      attemptRecord: attempt,
      transcriptPayload: {
        packetSha256,
        planIdentityHash,
        admissionHash,
        stopReason,
        studyCompletionState,
        slotCleanPartialInvocation,
        all252OutcomesRetained,
        all252Succeeded,
        processedCount: processed.length,
        processedRoleKeys,
        skipped,
        unresolvedSkipped,
        persistedTotalCount: finalDiskScan?.persistedTotalCount ?? null,
        persistedSuccessCount: finalDiskScan?.persistedSuccessCount ?? null,
        persistedErrorCount: finalDiskScan?.persistedErrorCount ?? null,
        unresolvedInterruptedCount: finalDiskScan?.unresolvedInterruptedCount ?? null,
        storeRecordsHash: finalDiskScan?.storeRecordsHash ?? null,
        duringHostMonitorSummary: freeze({
          sampleCount: monitorState.sampleCount,
          minFreeMiB: monitorState.minFreeMiB,
          maxGapMs: monitorState.maxGapMs,
        }),
      },
      fatalError,
      clock,
      postAckStartMs: postAckStart,
    });

    let finalStatus = finalized.status;
    let eligibleForContinuation = false;
    let observerAckSha256 = null;
    let continuationGrantSha256 = null;
    let observedPostAckElapsedMs = null;
    let finalError = finalized.error;
    let postPublishDiagnostic = null;
    let observerReconciliation = null;

    if (finalized.status === 'PROVISIONAL_COMPLETED') {
      if (completionObserver === false) {
        finalStatus = 'AWAITING_OBSERVER_ACK';
      } else {
        clock.assertOpen();
        const activeObserver = completionObserver ?? createSyntheticTestObserver(clock);
        const rec = reconcileObserverCompletion({
          store,
          slotId,
          invocationId,
          packetSha256,
          attemptSha256: attempt.sha256,
          finalized,
          activeObserver,
          clock,
          postAckStartMs: postAckStart,
          isDryRunForTestOnly,
          onUnreconcilableFailure: () => { retainStudyLock = true; },
        });
        finalStatus = rec.status;
        eligibleForContinuation = rec.eligibleForContinuation;
        observerAckSha256 = rec.observerAckSha256;
        continuationGrantSha256 = rec.continuationGrantSha256;
        observedPostAckElapsedMs = rec.observedPostAckElapsedMs;
        finalError = rec.error;
        postPublishDiagnostic = rec.postPublishDiagnostic;
        observerReconciliation = rec.observerReconciliation;
      }
    }

    clock.assertOpen();
    return freeze({
      status: finalStatus,
      eligibleForContinuation,
      slotId,
      invocationId,
      attemptConsumed: true,
      attemptSha256: attempt.sha256,
      transcriptSha256: finalized.transcriptSha256,
      finalizationSha256: finalized.finalizationSha256,
      observerAckSha256,
      continuationGrantSha256,
      observedPostAckElapsedMs,
      postPublishDiagnostic,
      observerReconciliation,
      planIdentityHash,
      admissionHash,
      processedCount: processed.length,
      processedRoleKeys,
      skippedCount: skipped,
      unresolvedSkippedCount: unresolvedSkipped,
      persistedTotalCount: finalDiskScan?.persistedTotalCount ?? null,
      persistedSuccessCount: finalDiskScan?.persistedSuccessCount ?? null,
      persistedErrorCount: finalDiskScan?.persistedErrorCount ?? null,
      unresolvedInterruptedCount: finalDiskScan?.unresolvedInterruptedCount ?? null,
      missingRoleCount: finalDiskScan?.missingRoleCount ?? null,
      storeRecordsHash: finalDiskScan?.storeRecordsHash ?? null,
      all252OutcomesRetained,
      all252Succeeded,
      studyCompletionState,
      slotCleanPartialInvocation,
      duringHostMonitorSummary: freeze({
        sampleCount: monitorState.sampleCount,
        minFreeMiB: monitorState.minFreeMiB,
        maxGapMs: monitorState.maxGapMs,
      }),
      confirmatoryNumericalAccepted: false,
      releaseAccepted: false,
      productionCalibrated: false,
      stopReason,
      studyLockRetained: retainStudyLock,
      transcriptWriteElapsedMs: finalized.transcriptWriteElapsedMs,
      finalizationWriteElapsedMs: finalized.finalizationWriteElapsedMs,
      postAckElapsedMs: finalized.postAckElapsedMs,
      error: finalError,
    });
  } catch (err) {
    if (attemptStarted && deadlineFault(err)) {
      retainStudyLock = true;
      return freeze({
        status: 'FAILED',
        eligibleForContinuation: false,
        attemptConsumed: true,
        studyLockRetained: true,
        error: safeErrMsg(err),
        slotId,
        invocationId,
      });
    }
    throw err;
  } finally {
    if (monitorStarted) {
      try {
        duringHostMonitor.stop();
      } catch {
        // Ignore stop error in outer cleanup.
      }
      monitorStarted = false;
    }
    if (studyLock != null && !retainStudyLock) {
      studyLock.release();
    }
  }
}

export { reconcileObserverCompletion as reconcileObserverCompletionForTestOnly };
