/**
 * M3 cleanup-evidence validator (V3, additive).
 * Wraps validateTimingCellV3CleanupV2 (preserving 100% of frozen V1 & V2 checks)
 * and independently reconciles raw.highResPacer cleanup, exitCode===0,
 * globalTimerResUnchanged===true, cutoff agreement, and binary identity.
 * Never mutates raw records and only ADDS rejection reasons.
 */
import { validateTimingCellV3CleanupV2 } from './timing-r2-m3-cleanup-proof-v2.mjs';

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const emptyArray = (v) => Array.isArray(v) && v.length === 0;
const EPS = 1e-6;

/** Returns unique human-readable rejection reasons for raw.highResPacer; empty only when every proof affirms clean pacer lifecycle. Never throws. */
export function pacerProofReasonsV3(plan, raw, { expectedPacerBinarySha256 = null } = {}) {
  try {
    return pacerProofReasonsUnsafeV3(plan, raw, { expectedPacerBinarySha256 });
  } catch {
    return ['pacer proof: malformed evidence'];
  }
}

function pacerProofReasonsUnsafeV3(_plan, raw, { expectedPacerBinarySha256 = null } = {}) {
  const reasons = [];
  const fail = (r) => {
    if (!reasons.includes(r)) reasons.push(r);
  };
  if (!isObj(raw)) return ['pacer proof: raw missing'];
  const physical = raw.kind === 'physical-timing-feasibility-r2';
  const synthetic = raw.kind === 'synthetic-timing-feasibility-r2';
  if (!physical && !synthetic) {
    fail('pacer proof: raw kind');
    return reasons;
  }

  const p = raw.highResPacer;
  if (!isObj(p)) {
    fail('pacer cleanup proof missing');
    return reasons;
  }

  if (p.mode !== 'high-res-waitable-timer-pipe-v1') fail('pacer mode invalid');
  if (p.started !== true) fail('pacer did not start');
  if (p.closed !== true) fail('pacer not closed');
  if (p.exited !== true || p.exitCode !== 0 || p.signal !== null) fail('pacer did not exit cleanly');
  if (p.timedOut !== false) fail('pacer close timed out');
  if (p.cleanupComplete !== true) fail('pacer cleanup incomplete');
  if (!emptyArray(p.faults)) fail('pacer faults');
  if (p.pendingCount !== 0) fail('pacer pending timers remain');

  if (
    !Number.isSafeInteger(p.beforeCurRes100ns) ||
    p.beforeCurRes100ns <= 0 ||
    !Number.isSafeInteger(p.afterCurRes100ns) ||
    p.afterCurRes100ns !== p.beforeCurRes100ns ||
    p.globalTimerResUnchanged !== true
  ) {
    fail('pacer global timer resolution not proven unchanged');
  }

  if (!Number.isSafeInteger(p.armedCount) || p.armedCount <= 0) fail('pacer armed count invalid');
  if (!Number.isSafeInteger(p.firedCount) || p.firedCount <= 0) fail('pacer fired count invalid');
  if (!Number.isSafeInteger(p.cancelledCount) || p.cancelledCount < 0) fail('pacer cancelled count invalid');
  if (!Number.isSafeInteger(p.helperFiredCount) || p.helperFiredCount < p.firedCount) fail('pacer helper fired count disagreement');
  if (!Number.isSafeInteger(p.helperCancelledCount) || p.helperCancelledCount < 0) fail('pacer helper cancelled count invalid');
  if (!Number.isSafeInteger(p.pendingBeforeClose) || p.pendingBeforeClose < 0) fail('pacer pending-before-close invalid');
  if (!Number.isSafeInteger(p.helperActiveRemaining) || p.helperActiveRemaining < 0) fail('pacer helper active count invalid');
  if (p.helperActiveRemaining !== 0) fail('pacer helper active timers remain');

  const cutoff = raw.cleanup?.cleanupDeadlineEpochMs;
  if (!finite(cutoff) || !finite(p.cutoffEpoch) || Math.abs(p.cutoffEpoch - cutoff) > EPS) {
    fail('pacer cutoff mismatch');
  }

  if (physical) {
    if (!Number.isSafeInteger(p.pid) || p.pid <= 0) fail('pacer pid missing');
    if (typeof p.binarySha256 !== 'string' || !/^[a-f0-9]{64}$/.test(p.binarySha256)) {
      fail('pacer binary sha256 missing');
    } else if (expectedPacerBinarySha256 && p.binarySha256 !== expectedPacerBinarySha256) {
      fail('pacer binary sha256 mismatch');
    }
  } else if (expectedPacerBinarySha256 && p.binarySha256 !== expectedPacerBinarySha256) {
    fail('pacer binary sha256 mismatch');
  }

  return reasons;
}

/** V2 whole-cell verdict plus independent V3 high-res pacer cleanup/exit/unchanged-resolution proof reconciliation. */
export function validateTimingCellV3CleanupV3(plan, raw, options = {}) {
  const base = validateTimingCellV3CleanupV2(plan, raw, options);
  const extra = pacerProofReasonsV3(plan, raw, {
    expectedPacerBinarySha256: options.expectedPacerBinarySha256 ?? null,
  });
  if (extra.length === 0) {
    return { ...base, cleanupProofV3: { valid: true, reasons: [] } };
  }
  const lifecycleReasons = [...new Set([...base.lifecycleReasons, ...extra])];
  return {
    ...base,
    lifecycleValid: false,
    lifecycleReasons,
    operationalValid: false,
    timingPass: false,
    reasons: [...new Set([...base.reasons, ...extra])],
    cleanupProofV3: { valid: false, reasons: extra },
  };
}
