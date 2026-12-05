import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { authorizationR2, ensureR2, finiteR2, hashR2 } from './timing-r2-core.mjs';
import { fileHash } from './timing-r1-native-v3.mjs';
import {
  OwnedHostSamplerR2,
  STAGE_B_PHASE1_TICK_OFFSETS_MS,
  checkSubPhaseMonotonicityR2,
} from './timing-r2-host-sampler.mjs';
import {
  BROKER_V3_SOURCE_SHA,
  POWER_HELPER_SOURCE_SHA,
  Win32JobBrokerClientV3,
} from './timing-r2-win32-broker-client-v3.mjs';

const SHA64 = /^[a-f0-9]{64}$/;
export const PINNED_CSC_SHA256 = '46809206887326d2d24db1eff1f3064de972c3451abe766b49111450a5e08e00';
export const STAGE_B_PHASE2_TICK_OFFSETS_MS = Object.freeze(
  Array.from({ length: 15 }, (_, i) => i * 1000),
);

function nearestRank(sorted, p) {
  if (!sorted.length) return null;
  return sorted[Math.ceil(p * sorted.length) - 1];
}

/**
 * Small-sample summary helper (explicitly omits p99 for n<=30 because nearest-rank p99 === max).
 */
export function summarizeStageBSamplesR2(durationsMs) {
  ensureR2(Array.isArray(durationsMs) && durationsMs.every(finiteR2), 'STAGE_B_DURATION_ARRAY');
  if (!durationsMs.length) {
    return {
      count: 0,
      minMs: null,
      p50NearestRankMs: null,
      p90NearestRankMs: null,
      p95NearestRankMs: null,
      maxMs: null,
      exceedances: { gt250ms: 0, gt400ms: 0, gt500ms: 0, gt800ms: 0 },
      smallSampleP99Omitted: true,
    };
  }
  const sorted = [...durationsMs].sort((a, b) => a - b);
  return {
    count: sorted.length,
    minMs: sorted[0],
    p50NearestRankMs: nearestRank(sorted, 0.5),
    p90NearestRankMs: nearestRank(sorted, 0.9),
    p95NearestRankMs: nearestRank(sorted, 0.95),
    maxMs: sorted.at(-1),
    exceedances: {
      gt250ms: sorted.filter((x) => x > 250).length,
      gt400ms: sorted.filter((x) => x > 400).length,
      gt500ms: sorted.filter((x) => x > 500).length,
      gt800ms: sorted.filter((x) => x > 800).length,
    },
    smallSampleP99Omitted: true,
  };
}

export function compareThresholdR2(value, operator, limit) {
  ensureR2(finiteR2(value) && finiteR2(limit), 'THRESHOLD_FINITE');
  if (operator === '<=') return value <= limit;
  if (operator === '<') return value < limit;
  ensureR2(false, 'UNSUPPORTED_COMPARATOR_' + operator);
}

/**
 * Pure executable Stage B decision & margin evaluator with explicit comparators.
 * Distinguishes HOST_GATE_BLOCKED, FAILED_NO_GO, MARGIN_INSUFFICIENT_FOR_STAGE_C_STOP_AND_REPROPOSE,
 * and STAGE_B_NATIVE_VALIDATION_PASSED_SUFFICIENT_MARGIN.
 */
export function evaluateStageBMarginR2({ phase1, phase2, phase3, criteria }) {
  ensureR2(criteria && typeof criteria === 'object', 'MARGIN_CRITERIA_REQUIRED');
  if (phase1?.hostGateBlocked || phase2?.hostGateBlocked || phase3?.hostGateBlocked) {
    return {
      classification: 'HOST_GATE_BLOCKED',
      passed: false,
      reasons: ['host_gate_blocked'],
      checks: {},
    };
  }

  const operationalReasons = [];
  const totalOverlaps = (phase1?.overlaps ?? 0) + (phase2?.overlaps ?? 0);
  const totalOperationalFailures =
    (phase1?.operationalFailures ?? 0) + (phase2?.operationalFailures ?? 0) + (phase3?.operationalAbort ? 1 : 0);
  const totalUnresolved =
    (phase1?.unresolvedContainers ?? 0) +
    (phase2?.unresolvedContainers ?? 0) +
    (phase3?.unresolvedContainers ?? 0);

  if (totalOverlaps > 0) operationalReasons.push(`overlaps=${totalOverlaps}`);
  if (totalOperationalFailures > 0) operationalReasons.push(`operationalFailures=${totalOperationalFailures}`);
  if (totalUnresolved > 0) operationalReasons.push(`unresolvedContainers=${totalUnresolved}`);
  if (
    !phase3 ||
    phase3.passedCount !== criteria.requiredPhase3PassCount ||
    phase3.totalCount !== criteria.requiredPhase3TotalCount
  ) {
    operationalReasons.push(`phase3=${phase3?.passedCount ?? 0}/${phase3?.totalCount ?? 0}`);
  }
  if (!phase1 || phase1.completedCount !== 30) {
    operationalReasons.push(`phase1Completed=${phase1?.completedCount ?? 0}/30`);
  }
  if (!phase2 || phase2.completedCount !== 30) {
    operationalReasons.push(`phase2Completed=${phase2?.completedCount ?? 0}/30`);
  }
  if (operationalReasons.length > 0) {
    return {
      classification: 'FAILED_NO_GO',
      passed: false,
      reasons: operationalReasons,
      checks: {},
    };
  }

  const coldMs = phase1.sessionFirstSample0?.completeLifecycleMs;
  const warmMaxMs = phase1.sessionSubsequentWarmStats?.maxMs;
  const warmP95Ms = phase1.sessionSubsequentWarmStats?.p95NearestRankMs;
  const dualMaxMs = phase2.combinedStats?.maxMs;

  const checks = {
    phase1SessionFirstSample0: {
      actualMs: coldMs,
      operator: criteria.phase1SessionFirstSample0.operator,
      limitMs: criteria.phase1SessionFirstSample0.limitMs,
      passed: compareThresholdR2(
        coldMs,
        criteria.phase1SessionFirstSample0.operator,
        criteria.phase1SessionFirstSample0.limitMs,
      ),
    },
    phase1SessionSubsequentWarmMax: {
      actualMs: warmMaxMs,
      operator: criteria.phase1SessionSubsequentWarmMax.operator,
      limitMs: criteria.phase1SessionSubsequentWarmMax.limitMs,
      passed: compareThresholdR2(
        warmMaxMs,
        criteria.phase1SessionSubsequentWarmMax.operator,
        criteria.phase1SessionSubsequentWarmMax.limitMs,
      ),
    },
    phase1SessionSubsequentWarmP95: {
      actualMs: warmP95Ms,
      operator: criteria.phase1SessionSubsequentWarmP95.operator,
      limitMs: criteria.phase1SessionSubsequentWarmP95.limitMs,
      passed: compareThresholdR2(
        warmP95Ms,
        criteria.phase1SessionSubsequentWarmP95.operator,
        criteria.phase1SessionSubsequentWarmP95.limitMs,
      ),
    },
    phase2DualSamplerMax: {
      actualMs: dualMaxMs,
      operator: criteria.phase2DualSamplerMax.operator,
      limitMs: criteria.phase2DualSamplerMax.limitMs,
      passed: compareThresholdR2(
        dualMaxMs,
        criteria.phase2DualSamplerMax.operator,
        criteria.phase2DualSamplerMax.limitMs,
      ),
    },
  };

  const marginReasons = Object.entries(checks)
    .filter(([, c]) => !c.passed)
    .map(([k, c]) => `${k}:${c.actualMs}${c.operator}${c.limitMs}`);

  if (marginReasons.length > 0) {
    return {
      classification: criteria.failMarginClassification,
      passed: false,
      reasons: marginReasons,
      checks,
    };
  }

  return {
    classification: criteria.passClassification,
    passed: true,
    reasons: [],
    checks,
  };
}

/**
 * One-build & freeze wrapper for Stage B. Enforces exact Stage B authorization, pinned csc.exe
 * SHA-256, forbidden /deterministic flag, absent target binaries before build, pinned .cs source
 * hashes, zero warnings/stderr, exclusive build provenance writes, and preserved frozen V1/V2 binaries.
 */
export function buildStageBBinariesR2({
  packet,
  packetSha256,
  receipt,
  root,
  spawnCompiler = (exe, args, opts) => spawnSync(exe, args, opts),
  hashFn = (fullPath) => fileHash(fullPath),
  existsFn = (fullPath) => fs.existsSync(fullPath),
  writeExclusiveFn = (fullPath, text) => {
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, text, { flag: 'wx' });
  },
  nowIso = () => new Date().toISOString(),
} = {}) {
  authorizationR2(receipt, { stage: 'stageB' });
  ensureR2(
    typeof packetSha256 === 'string' && SHA64.test(packetSha256) && receipt.stageBPacketSha256 === packetSha256,
    'STAGE_B_PACKET_RECEIPT_MISMATCH',
  );

  const spec = packet.buildAndFreezeSpec;
  const compiler = spec.compiler;
  ensureR2(compiler.sha256 === PINNED_CSC_SHA256, 'COMPILER_PIN_MISMATCH');
  ensureR2(existsFn(compiler.executable), 'COMPILER_MISSING');
  ensureR2(hashFn(compiler.executable) === PINNED_CSC_SHA256, 'COMPILER_SHA256_MISMATCH');
  ensureR2(compiler.requiredFlags.includes('/warnaserror+'), 'COMPILER_WARNASERROR_REQUIRED');
  ensureR2(!compiler.requiredFlags.includes('/deterministic'), 'COMPILER_DETERMINISTIC_FORBIDDEN');

  const priorBinaries = packet.parentsAndAcceptedStageAProvenance.preservedPriorFrozenBinaries;
  const verifyPriorFrozen = () => {
    for (const ref of Object.values(priorBinaries)) {
      const full = path.resolve(root, ref.file);
      ensureR2(existsFn(full) && hashFn(full) === ref.sha256, 'PRIOR_FROZEN_BINARY_DRIFT');
    }
  };
  verifyPriorFrozen();

  const buildWatchdogMs = spec.oneBuildFreezePolicy.perTargetBuildWatchdogMs ?? 30000;
  const built = {};

  for (const target of spec.orderedBuildTargets) {
    ensureR2(!target.exactCommandArgs.includes('/deterministic'), 'TARGET_DETERMINISTIC_FORBIDDEN');
    ensureR2(target.exactCommandArgs.includes('/warnaserror+'), 'TARGET_WARNASERROR_REQUIRED');
    const srcFull = path.resolve(root, target.sourceFile);
    const outFull = path.resolve(root, target.outputBinaryFile);
    const provFull = path.resolve(root, target.exclusiveProvenanceFile);

    ensureR2(existsFn(srcFull), 'BUILD_SOURCE_MISSING_' + target.id);
    ensureR2(hashFn(srcFull) === target.sourceSha256, 'BUILD_SOURCE_SHA_MISMATCH_' + target.id);
    ensureR2(!existsFn(outFull), 'BUILD_TARGET_ALREADY_EXISTS_' + target.id);
    ensureR2(!existsFn(provFull), 'BUILD_PROVENANCE_ALREADY_EXISTS_' + target.id);

    const res = spawnCompiler(compiler.executable, target.exactCommandArgs, {
      cwd: root,
      encoding: 'utf8',
      timeout: buildWatchdogMs,
      windowsHide: true,
    });
    const stdout = res.stdout ?? '';
    const stderr = res.stderr ?? '';
    ensureR2(res.status === 0 && !res.error, 'BUILD_FAILED_' + target.id);
    ensureR2(stdout.length === 0 && stderr.length === 0, 'BUILD_OUTPUT_NOT_EMPTY_' + target.id);
    ensureR2(existsFn(outFull), 'BUILD_OUTPUT_BINARY_MISSING_' + target.id);
    ensureR2(hashFn(srcFull) === target.sourceSha256, 'BUILD_SOURCE_DRIFT_AFTER_COMPILE_' + target.id);

    const binarySha256 = hashFn(outFull);
    const provenance = {
      kind: `timing-r2-stage-b-${target.id}-provenance`,
      builtAt: nowIso(),
      stageBPacketSha256: packetSha256,
      compiler: { executable: compiler.executable, version: compiler.version, sha256: compiler.sha256 },
      commandArgs: target.exactCommandArgs,
      source: { file: target.sourceFile, sha256: target.sourceSha256 },
      frozenBinary: {
        file: target.outputBinaryFile,
        sha256: binarySha256,
        deterministicBinaryRebuilds: false,
        reproducibleSourceAndCommandProvenance: true,
      },
      buildOutput: { exitCode: res.status, stdout, stderr },
    };
    writeExclusiveFn(provFull, `${JSON.stringify(provenance, null, 2)}\n`);
    built[target.id] = { binaryFile: target.outputBinaryFile, binarySha256, provenanceFile: target.exclusiveProvenanceFile };
  }

  verifyPriorFrozen();
  return {
    helperBinarySha256: built.build_power_status_helper.binarySha256,
    brokerV3BinarySha256: built.build_job_broker_v3.binarySha256,
    targets: built,
  };
}

function defaultReadMemory() {
  return {
    availableMiB: os.freemem() / 1048576,
    logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
  };
}

function makeSamplerBridge(brokerClient, { role, generation }) {
  let seq = 0;
  return (spec, onChunk, launchOpts) =>
    brokerClient.launchContainedQuery({
      scopeId: `${generation}-q${++seq}`,
      profile: spec.profile,
      role,
      generation,
      onChunk,
      deadlineAt: launchOpts?.deadlineAt ?? null,
      cleanupDeadlineEpochMs: launchOpts?.cleanupDeadlineEpochMs ?? null,
    });
}

function toSampleRecord(sample, index, label) {
  const completeLifecycleMs =
    finiteR2(sample.callStart) && finiteR2(sample.callEnd) ? sample.callEnd - sample.callStart : null;
  return {
    sampleIndex: index,
    invocationClass: label,
    plannedTickOffsetMs: sample.tickOffsetMs,
    clockDomain: sample.clockDomain,
    callStart: sample.callStart,
    memoryCapturedAt: sample.memoryCapturedAt,
    queryLaunchRequestedAt: sample.queryLaunchRequestedAt,
    brokerResumeAckAt: sample.brokerResumeAckAt,
    queryCompletedAt: sample.queryCompletedAt,
    cleanupCompletedAt: sample.cleanupCompletedAt,
    callEnd: sample.callEnd,
    completeLifecycleMs,
    launchToResumeAckMs:
      finiteR2(sample.queryLaunchRequestedAt) && finiteR2(sample.brokerResumeAckAt)
        ? sample.brokerResumeAckAt - sample.queryLaunchRequestedAt
        : null,
    resumeAckToCompleteMs:
      finiteR2(sample.brokerResumeAckAt) && finiteR2(sample.queryCompletedAt)
        ? sample.queryCompletedAt - sample.brokerResumeAckAt
        : null,
    completeToCleanupMs:
      finiteR2(sample.queryCompletedAt) && finiteR2(sample.cleanupCompletedAt)
        ? sample.cleanupCompletedAt - sample.queryCompletedAt
        : null,
    monotonicSubPhases: checkSubPhaseMonotonicityR2(sample),
    availableMiB: sample.availableMiB,
    logicalCpus: sample.logicalCpus,
    acPower: sample.acPower,
    valid: sample.valid,
    cleanupComplete: sample.cleanupComplete,
    reasons: sample.reasons,
  };
}

/**
 * Phase 1: Real helper sequential cadence (30 samples on 1000ms ticks 0..29000ms) in 1 broker V3 session.
 * Uses opt-in Stage B schedule on OwnedHostSamplerR2 without weakening Stage C's 0..14000ms contract.
 */
export async function runStageBPhase1SequentialR2({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  readMemory = defaultReadMemory,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  waitUntilTick = null,
  samplerKind = 'stageB',
  phaseWatchdogMs = 60000,
  maxRawBytes = 16777216,
} = {}) {
  const preMem = readMemory();
  if (!finiteR2(preMem?.availableMiB) || preMem.availableMiB < 2048 || !Number.isSafeInteger(preMem?.logicalCpus) || preMem.logicalCpus < 4) {
    return {
      phase: 1,
      id: 'phase1_real_helper_sequential_cadence',
      hostGateBlocked: true,
      preMemory: preMem,
      completedCount: 0,
      overlaps: 0,
      operationalFailures: 0,
      unresolvedContainers: 0,
      samples: [],
    };
  }

  const broker = createBrokerClient({ mode: 'power-status-v2', expectedHelperBinarySha256: helperBinarySha256 });
  const sampler = new OwnedHostSamplerR2({
    kind: samplerKind,
    receipt,
    helperBinarySha256,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    role: 'common',
    generation: 'stageb-p1-seq',
    stageBScheduleOffsetsMs: STAGE_B_PHASE1_TICK_OFFSETS_MS,
    dependencies: {
      synthetic: samplerKind === 'synthetic',
      readMemory,
      startOwnedQuery: makeSamplerBridge(broker, { role: 'common', generation: 'stageb-p1-seq' }),
    },
  });

  const samples = [];
  let overlaps = 0;
  let operationalFailures = 0;
  let abortedReason = null;
  let inFlightSnapshotOnAbort = null;
  const phaseStart = now();

  try {
    broker.start();
    await broker.hello('stageb-p1-session');
    const anchor = now();

    for (let i = 0; i < STAGE_B_PHASE1_TICK_OFFSETS_MS.length; i++) {
      const tickOffsetMs = STAGE_B_PHASE1_TICK_OFFSETS_MS[i];
      if (now() - phaseStart >= phaseWatchdogMs) {
        abortedReason = 'PHASE1_WATCHDOG_EXCEEDED';
        operationalFailures++;
        break;
      }
      if (i > 0 && typeof waitUntilTick === 'function') {
        await waitUntilTick(anchor + tickOffsetMs);
      }
      if (sampler.getInFlightSnapshot() !== null) {
        overlaps++;
        operationalFailures++;
        inFlightSnapshotOnAbort = sampler.getInFlightSnapshot();
        abortedReason = 'SAMPLER_OVERLAP';
        break;
      }
      const rawSample = await sampler.sample({ tickOffsetMs, preflight: i === 0 });
      const rec = toSampleRecord(rawSample, i, i === 0 ? 'session_first' : 'session_subsequent');
      samples.push(rec);

      if (!rawSample.valid || !rawSample.cleanupComplete) {
        if (rawSample.reasons.includes('memory') || rawSample.reasons.includes('cpu') || rawSample.reasons.includes('power')) {
          abortedReason = `HOST_OR_POWER_GATE_FAILED:${rawSample.reasons.join(',')}`;
        } else {
          abortedReason = `SAMPLE_INVALID:${rawSample.reasons.join(',')}`;
        }
        operationalFailures++;
        break;
      }
      if (Buffer.byteLength(JSON.stringify(samples), 'utf8') > maxRawBytes) {
        abortedReason = 'RAW_BYTE_BUDGET_EXCEEDED';
        operationalFailures++;
        break;
      }
    }
  } catch (error) {
    abortedReason ??= error.message;
    inFlightSnapshotOnAbort ??= sampler.getInFlightSnapshot();
    operationalFailures++;
  } finally {
    const cutoffEpoch = timeOrigin + now() + 5000;
    const closed = await sampler.close({ cleanupDeadlineEpochMs: cutoffEpoch });
    const brokerShutdown = await broker.shutdown({ cleanupDeadlineEpochMs: cutoffEpoch });
    const unresolvedContainers = closed.unresolvedScopeIds.length + brokerShutdown.unresolvedJobIds.length;
    if (!closed.cleanupComplete || !brokerShutdown.cleanupComplete || unresolvedContainers > 0) {
      operationalFailures++;
    }
    const warmDurations = samples.slice(1).map((s) => s.completeLifecycleMs).filter(finiteR2);
    const allDurations = samples.map((s) => s.completeLifecycleMs).filter(finiteR2);
    return {
      phase: 1,
      id: 'phase1_real_helper_sequential_cadence',
      brokerMode: '--mode=power-status-v2',
      fixturesUsed: false,
      hostGateBlocked: false,
      completedCount: samples.length,
      expectedCount: 30,
      overlaps,
      operationalFailures,
      abortedReason,
      inFlightSnapshotOnAbort,
      unresolvedContainers,
      sessionFirstSample0: samples[0] ?? null,
      sessionSubsequentWarmStats: summarizeStageBSamplesR2(warmDurations),
      combinedStats: summarizeStageBSamplesR2(allDurations),
      samplerClose: closed,
      brokerShutdown,
      samples,
    };
  }
}

/**
 * Phase 2: Real helper dual-sampler concurrency (common + parent sharing 1 broker V3 across
 * 15 synchronized 1000ms ticks 0..14000ms = 30 total real samples).
 */
export async function runStageBPhase2DualSamplerR2({
  receipt,
  helperBinarySha256,
  createBrokerClient,
  readMemory = defaultReadMemory,
  now = () => performance.now(),
  timeOrigin = performance.timeOrigin,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  waitUntilTick = null,
  samplerKind = 'stageB',
  phaseWatchdogMs = 60000,
  maxRawBytes = 16777216,
} = {}) {
  const preMem = readMemory();
  if (!finiteR2(preMem?.availableMiB) || preMem.availableMiB < 2048 || !Number.isSafeInteger(preMem?.logicalCpus) || preMem.logicalCpus < 4) {
    return {
      phase: 2,
      id: 'phase2_real_helper_dual_sampler_concurrent',
      hostGateBlocked: true,
      preMemory: preMem,
      completedCount: 0,
      overlaps: 0,
      operationalFailures: 0,
      unresolvedContainers: 0,
      samples: [],
    };
  }

  const broker = createBrokerClient({ mode: 'power-status-v2', expectedHelperBinarySha256: helperBinarySha256 });
  const commonSampler = new OwnedHostSamplerR2({
    kind: samplerKind,
    receipt,
    helperBinarySha256,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    role: 'common',
    generation: 'stageb-p2-common',
    dependencies: {
      synthetic: samplerKind === 'synthetic',
      readMemory,
      startOwnedQuery: makeSamplerBridge(broker, { role: 'common', generation: 'stageb-p2-common' }),
    },
  });
  const parentSampler = new OwnedHostSamplerR2({
    kind: samplerKind,
    receipt,
    helperBinarySha256,
    now,
    timeOrigin,
    setTimer,
    clearTimer,
    role: 'parent',
    generation: 'stageb-p2-parent',
    dependencies: {
      synthetic: samplerKind === 'synthetic',
      readMemory,
      startOwnedQuery: makeSamplerBridge(broker, { role: 'parent', generation: 'stageb-p2-parent' }),
    },
  });

  const samples = [];
  let overlaps = 0;
  let operationalFailures = 0;
  let identityCollisions = 0;
  let abortedReason = null;
  const seenScopeIds = new Set();
  const phaseStart = now();

  try {
    broker.start();
    await broker.hello('stageb-p2-session');
    const anchor = now();

    for (let i = 0; i < STAGE_B_PHASE2_TICK_OFFSETS_MS.length; i++) {
      const tickOffsetMs = STAGE_B_PHASE2_TICK_OFFSETS_MS[i];
      if (now() - phaseStart >= phaseWatchdogMs) {
        abortedReason = 'PHASE2_WATCHDOG_EXCEEDED';
        operationalFailures++;
        break;
      }
      if (i > 0 && typeof waitUntilTick === 'function') {
        await waitUntilTick(anchor + tickOffsetMs);
      }
      if (commonSampler.getInFlightSnapshot() || parentSampler.getInFlightSnapshot()) {
        overlaps++;
        operationalFailures++;
        abortedReason = 'SAMPLER_OVERLAP';
        break;
      }

      const [cSample, pSample] = await Promise.all([
        commonSampler.sample({ tickOffsetMs, preflight: i === 0 }),
        parentSampler.sample({ tickOffsetMs, preflight: i === 0 }),
      ]);

      for (const s of [cSample, pSample]) {
        if (s.scopeId) {
          if (seenScopeIds.has(s.scopeId)) identityCollisions++;
          seenScopeIds.add(s.scopeId);
        }
        samples.push({ role: s.role, ...toSampleRecord(s, samples.length, i === 0 ? 'session_first' : 'session_subsequent') });
        if (!s.valid || !s.cleanupComplete) {
          abortedReason ??= `DUAL_SAMPLE_INVALID:${s.role}:${s.reasons.join(',')}`;
          operationalFailures++;
        }
      }
      if (identityCollisions > 0) {
        abortedReason = 'CROSS_SAMPLER_IDENTITY_COLLISION';
        operationalFailures++;
        break;
      }
      if (operationalFailures > 0) break;
      if (Buffer.byteLength(JSON.stringify(samples), 'utf8') > maxRawBytes) {
        abortedReason = 'RAW_BYTE_BUDGET_EXCEEDED';
        operationalFailures++;
        break;
      }
    }
  } catch (error) {
    abortedReason ??= error.message;
    operationalFailures++;
  } finally {
    const cutoffEpoch = timeOrigin + now() + 5000;
    const [closedCommon, closedParent] = await Promise.all([
      commonSampler.close({ cleanupDeadlineEpochMs: cutoffEpoch }),
      parentSampler.close({ cleanupDeadlineEpochMs: cutoffEpoch }),
    ]);
    const brokerShutdown = await broker.shutdown({ cleanupDeadlineEpochMs: cutoffEpoch });
    const unresolvedContainers =
      closedCommon.unresolvedScopeIds.length +
      closedParent.unresolvedScopeIds.length +
      brokerShutdown.unresolvedJobIds.length;
    if (!closedCommon.cleanupComplete || !closedParent.cleanupComplete || !brokerShutdown.cleanupComplete || unresolvedContainers > 0) {
      operationalFailures++;
    }
    const allDurations = samples.map((s) => s.completeLifecycleMs).filter(finiteR2);
    return {
      phase: 2,
      id: 'phase2_real_helper_dual_sampler_concurrent',
      brokerMode: '--mode=power-status-v2',
      fixturesUsed: false,
      hostGateBlocked: false,
      completedCount: samples.length,
      expectedCount: 30,
      overlaps,
      identityCollisions,
      operationalFailures,
      abortedReason,
      unresolvedContainers,
      combinedStats: summarizeStageBSamplesR2(allDurations),
      commonClose: closedCommon,
      parentClose: closedParent,
      brokerShutdown,
      samples,
    };
  }
}

/**
 * Phase 3: Controlled fixture & containment suite (10 ordered checks, strictly separated from
 * Phases 1-2). Expected fail-closed rejections count as check PASS; unexpected passes, timeouts,
 * or unresolved containers count as check FAIL / operational abort.
 */
export async function runStageBPhase3ControlledSuiteR2({
  checks,
  now = () => performance.now(),
  phaseWatchdogMs = 60000,
} = {}) {
  ensureR2(Array.isArray(checks) && checks.length === 10, 'PHASE3_TEN_ORDERED_CHECKS_REQUIRED');
  const results = [];
  let unresolvedContainers = 0;
  let operationalAbort = false;
  const start = now();

  for (const check of checks) {
    if (now() - start >= phaseWatchdogMs) {
      operationalAbort = true;
      results.push({ order: check.order, id: check.id, passed: false, reason: 'PHASE3_WATCHDOG_EXCEEDED' });
      break;
    }
    try {
      const outcome = await check.run();
      const unresolved = outcome?.unresolvedContainers ?? 0;
      unresolvedContainers += unresolved;
      const passed = Boolean(outcome?.passed === true && unresolved === 0);
      results.push({
        order: check.order,
        id: check.id,
        expectedFailClosedOutcome: Boolean(check.expectedFailClosedOutcome),
        expectedChildLaunches: check.expectedChildLaunches,
        actualChildLaunches: outcome?.actualChildLaunches ?? check.expectedChildLaunches,
        passed,
        observedReason: outcome?.observedReason ?? null,
        unresolvedContainers: unresolved,
      });
      if (!passed) operationalAbort = true;
    } catch (error) {
      operationalAbort = true;
      results.push({
        order: check.order,
        id: check.id,
        expectedFailClosedOutcome: Boolean(check.expectedFailClosedOutcome),
        passed: false,
        observedReason: error.message,
        unresolvedContainers: 0,
      });
    }
  }

  const passedCount = results.filter((r) => r.passed).length;
  return {
    phase: 3,
    id: 'phase3_controlled_fixtures_and_containment_suite',
    fixturesUsed: true,
    strictlySeparatedFromLatencyBenchmarks: true,
    totalCount: checks.length,
    passedCount,
    unresolvedContainers,
    operationalAbort,
    results,
  };
}

/**
 * Full Stage B orchestrator enforcing:
 * - Builds #1 & #2 first (with dedicated per-target 30s build watchdogs)
 * - 180,000ms total native validation wall-clock budget starting strictly AFTER builds freeze
 * - Phase 1 -> Phase 2 -> Phase 3 in exact order, stopping cleanly on host gate / failure
 * - R2 consumption ledger MUST remain absent throughout Stage B
 */
export async function runStageBValidationR2({
  packet,
  packetSha256,
  receipt,
  root,
  runBuild,
  runPhase1,
  runPhase2,
  runPhase3,
  now = () => performance.now(),
  existsFn = (p) => fs.existsSync(p),
  writeExclusiveFn = (p, text) => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text, { flag: 'wx' });
  },
} = {}) {
  authorizationR2(receipt, { stage: 'stageB' });
  const r2LedgerPath = path.resolve(
    root,
    'calibration/region-lab/timing-feasibility-runs/timing-feasibility-r2-attempt-consumed.json',
  );
  ensureR2(!existsFn(r2LedgerPath), 'STAGE_B_R2_LEDGER_MUST_BE_ABSENT');

  const buildResult = await runBuild();
  const nativeValidationStartMs = now();
  const totalBudgetMs = packet.hostGatesAndResourceBudgets.maxStageBWallClockBudgetMs;

  const phase1 = await runPhase1({ buildResult });
  let phase2 = null;
  let phase3 = null;
  let totalWatchdogExceeded = false;

  if (!phase1.hostGateBlocked && phase1.operationalFailures === 0) {
    if (now() - nativeValidationStartMs >= totalBudgetMs) {
      totalWatchdogExceeded = true;
    } else {
      phase2 = await runPhase2({ buildResult });
    }
  }

  if (!totalWatchdogExceeded && phase2 && !phase2.hostGateBlocked && phase2.operationalFailures === 0) {
    if (now() - nativeValidationStartMs >= totalBudgetMs) {
      totalWatchdogExceeded = true;
    } else {
      phase3 = await runPhase3({ buildResult });
    }
  }

  ensureR2(!existsFn(r2LedgerPath), 'STAGE_B_CREATED_R2_LEDGER_FORBIDDEN');

  const decision = totalWatchdogExceeded
    ? { classification: 'FAILED_NO_GO', passed: false, reasons: ['STAGE_B_TOTAL_WATCHDOG_EXCEEDED'], checks: {} }
    : evaluateStageBMarginR2({
        phase1,
        phase2,
        phase3,
        criteria: packet.decisionAndStoppingRules.numericalSufficientMarginCriterion,
      });

  const summary = {
    kind: 'timing-r2-stage-b-validation-summary',
    stageBPacketSha256: packetSha256,
    nativeValidationElapsedMs: now() - nativeValidationStartMs,
    nativeValidationBudgetStartsAfterBuildFreeze: true,
    totalBudgetMs,
    r2LedgerAbsentVerified: !existsFn(r2LedgerPath),
    buildResult,
    phase1,
    phase2,
    phase3,
    decision,
    stageCAuthorized: false,
    stage8Complete: false,
  };

  if (typeof writeExclusiveFn === 'function' && packet.hostGatesAndResourceBudgets.exclusiveSummaryFile) {
    const outFull = path.resolve(root, packet.hostGatesAndResourceBudgets.exclusiveSummaryFile);
    writeExclusiveFn(outFull, `${JSON.stringify(summary, null, 2)}\n`);
  }
  return summary;
}

export { BROKER_V3_SOURCE_SHA, POWER_HELPER_SOURCE_SHA, Win32JobBrokerClientV3 };
