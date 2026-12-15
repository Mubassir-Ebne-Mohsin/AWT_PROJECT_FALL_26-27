/**
 * Controlled-extension numerical & lifecycle acceptance evaluator (V23).
 * Uses projectFullReferenceLifecycleV23 (supporting bounded physical-clock boundary wakeups <= 100 ms
 * while preserving exact boundaryToleranceMs=0 for ideal-clock offline parity checks).
 * NEVER claims productionCalibrated: true.
 */
import {isDeepStrictEqual as equal} from 'node:util';
import {summarizeTrace, percentile} from '../stage9-qualification/analysis.mjs';
import {compareFullLifecycle} from '../stage9-qualification/lifecycle-projection-v3.mjs';
import {assertPrivateProfileV8} from '../stage9-qualification/windows-private-profile-v8.mjs';
import {projectFullReferenceLifecycleV23} from './lifecycle-projection.mjs';
import {acceptanceCellsV23, acceptanceRulesV23, acceptanceLimitsV23} from './contract.mjs';

const need = (v, code) => { if (!v) throw Error(code); };

export function assertAcceptanceResultBindingV23(r, profile) {
  assertPrivateProfileV8(profile);
  need(
    equal(r?.context, {runId: profile.runId, nonce: profile.nonce}) && r.profileSha256 === profile.profileSha256,
    'CASE_CANONICAL_PROFILE'
  );
}

function buildMappingViewFromSpec(spec) {
  const nodes = [
    {id: 'clients_us'},
    {id: 'clients_eu'},
    {id: 'primary'},
    {id: 'secondary'},
    {id: 'pool'},
    {id: 'database'},
  ];
  return {
    mappingSha256: spec.mappingSha256,
    plan: spec.plan,
    reference: spec.reference,
    draft: {
      profiles: [{component: 'connection_pool', properties: {idleEvictionMs: null}}],
    },
    input: {
      nodes,
      dnsFailover: spec.dnsContext?.dnsFailover ?? null,
    },
  };
}

function withinTolerance(observed, predicted, relative, absolute) {
  if (!Number.isFinite(observed) || !Number.isFinite(predicted)) return {pass: false, tolerance: null};
  const tol = Math.max(relative * Math.abs(predicted), absolute);
  return {pass: Math.abs(observed - predicted) <= tol + 1e-12, tolerance: tol};
}

function checkAggregateMetrics(def, spec, observed) {
  const r = acceptanceRulesV23.aggregate;
  const pred = spec.prediction.metrics;
  const checks = [];
  const failures = [];

  if (observed.measured !== spec.predictedSummary.offeredRequests) failures.push('OFFERED_ROOT_COUNT_MISMATCH');
  if (!observed.operationallyValid) failures.push('TRACE_OPERATIONALLY_INVALID:' + observed.issues.join(','));

  for (const [metric, rel, abs] of [
    ['throughputRps', r.throughputRelative, 0],
    ['errorRate', r.errorRelative, r.errorAbsolute],
  ]) {
    const obsVal = observed.metrics[metric];
    const predVal = pred[metric];
    const tol = obsVal === null ? null : Math.max(rel * Math.abs(obsVal), abs);
    const pass = observed.operationallyValid && obsVal !== null && predVal !== null && Math.abs(predVal - obsVal) <= tol + 1e-12;
    checks.push({metric, required: true, observed: obsVal, predicted: predVal, tolerance: tol, status: pass ? 'pass' : 'fail'});
    if (!pass) failures.push('AGGREGATE_FAIL:' + metric);
  }

  if (def.metricTier === 'FULL_WITH_PERCENTILES') {
    const enough = observed.successfulSampleCount >= r.minimumSuccessfulSamplesForPercentiles;
    if (!enough) failures.push('INSUFFICIENT_SUCCESSFUL_SAMPLES_FULL_TIER');
    for (const [metric, rel, abs] of [
      ['p50Ms', r.p50Relative, r.p50AbsoluteMs],
      ['p95Ms', r.p95Relative, r.p95AbsoluteMs],
    ]) {
      const obsVal = observed.metrics[metric];
      const predVal = pred[metric];
      const tol = obsVal === null ? null : Math.max(rel * Math.abs(obsVal), abs);
      const pass =
        observed.operationallyValid &&
        enough &&
        obsVal !== null &&
        predVal !== null &&
        Math.abs(predVal - obsVal) <= tol + 1e-12;
      checks.push({
        metric,
        required: true,
        observed: obsVal,
        predicted: predVal,
        tolerance: tol,
        status: !enough || !observed.operationallyValid ? 'inconclusive' : pass ? 'pass' : 'fail',
      });
      if (!pass) failures.push('AGGREGATE_FAIL:' + metric);
    }
  } else if (def.metricTier === 'SATURATED_LOW_SUCCESS_RATES_AND_LIFECYCLE') {
    if (observed.measured < r.lowSuccessTierMinMeasured) failures.push('LOW_SUCCESS_TIER_MEASURED_BELOW_FLOOR');
    if (observed.successfulSampleCount < r.lowSuccessTierMinSuccessful) failures.push('LOW_SUCCESS_TIER_SUCCESS_BELOW_FLOOR');
    for (const metric of ['p50Ms', 'p95Ms']) {
      checks.push({
        metric,
        required: false,
        observed: observed.metrics[metric],
        predicted: pred[metric],
        tolerance: null,
        status: 'diagnostic_only_low_success_tier',
      });
    }
  } else {
    failures.push('UNKNOWN_METRIC_TIER');
  }

  return {checks, failures};
}

function checkLifecycleAcceptance(spec, projected) {
  const L = acceptanceRulesV23.lifecycle;
  const obs = projected.extensions;
  const pred = spec.predictedExtensions;
  const checks = [];
  const failures = [];
  const add = (metric, observed, predicted, tolerance, pass, kind = 'tolerance') => {
    checks.push({metric, kind, observed, predicted, tolerance, status: pass ? 'pass' : 'fail'});
    if (!pass) failures.push('LIFECYCLE_' + kind.toUpperCase() + ':' + metric);
  };

  const op = obs.connectionPools?.[0];
  const pp = pred.connectionPools?.[0];
  if (!op || !pp) {
    failures.push('LIFECYCLE_MISSING_POOL');
  } else {
    const poolSum = op.acquiredImmediate + op.acquiredAfterWait + op.acquireTimeouts + op.queueRejections + op.cancelledWhileWaiting;
    add('pool.callConservation', poolSum, op.calls, 0, poolSum === op.calls, 'conservation');
    add('pool.evictionsZero', op.evictions, 0, 0, op.evictions === 0, 'conservation');
    const maxConn = spec.reference.pool.maxConnections;
    const endTotal = op.endState.ready + op.endState.inUse + op.endState.connecting;
    add('pool.endPopulationBound', endTotal, maxConn, 0, endTotal <= maxConn, 'conservation');
    add('pool.postDrainDrained', op.postDrainState.inUse + op.postDrainState.connecting + op.postDrainState.waiting, 0, 0,
      op.postDrainState.inUse === 0 && op.postDrainState.connecting === 0 && op.postDrainState.waiting === 0 &&
      op.postDrainState.unfinishedLeasesAtStop === 0 && op.postDrainState.unfinishedSetupsAtStop === 0,
      'conservation');
    add('pool.peakInUseBound', op.peakInUse, maxConn, 0, op.peakInUse <= maxConn && op.peakInUse >= 1, 'conservation');

    const occ = withinTolerance(op.occupancyRatio, pp.occupancyRatio, L.pool.occupancyRelative, L.pool.occupancyAbsolute);
    add('pool.occupancyRatio', op.occupancyRatio, pp.occupancyRatio, occ.tolerance, occ.pass);
    const obsAcq = op.acquiredImmediate + op.acquiredAfterWait;
    const predAcq = pp.acquiredImmediate + pp.acquiredAfterWait;
    const acq = withinTolerance(obsAcq, predAcq, L.pool.acquiredRelative, L.pool.acquiredAbsolute);
    add('pool.acquiredTotal', obsAcq, predAcq, acq.tolerance, acq.pass);
    const obsRej = op.acquireTimeouts + op.queueRejections + op.cancelledWhileWaiting;
    const predRej = pp.acquireTimeouts + pp.queueRejections + pp.cancelledWhileWaiting;
    const rej = withinTolerance(obsRej, predRej, L.pool.rejectedOrTimedOutRelative, L.pool.rejectedOrTimedOutAbsolute);
    add('pool.rejectedOrTimedOutTotal', obsRej, predRej, rej.tolerance, rej.pass);
  }

  if (spec.reference.breaker) {
    const ob = obs.circuitBreakers?.[0];
    const pb = pred.circuitBreakers?.[0];
    if (!ob || !pb) {
      failures.push('LIFECYCLE_MISSING_BREAKER');
    } else {
      add('breaker.exercisedOpen', ob.transitionsToOpen, L.breaker.minTransitionsToOpen, 0, ob.transitionsToOpen >= L.breaker.minTransitionsToOpen, 'conservation');
      add('breaker.exercisedHalfOpen', ob.transitionsToHalfOpen, L.breaker.minTransitionsToHalfOpen, 0, ob.transitionsToHalfOpen >= L.breaker.minTransitionsToHalfOpen, 'conservation');
      const adm = withinTolerance(ob.admittedCalls, pb.admittedCalls, L.breaker.admittedRelative, L.breaker.admittedAbsolute);
      add('breaker.admittedCalls', ob.admittedCalls, pb.admittedCalls, adm.tolerance, adm.pass);
      const rej = withinTolerance(ob.rejectedOpenCalls, pb.rejectedOpenCalls, L.breaker.rejectedOpenRelative, L.breaker.rejectedOpenAbsolute);
      add('breaker.rejectedOpenCalls', ob.rejectedOpenCalls, pb.rejectedOpenCalls, rej.tolerance, rej.pass);
      const openMs = withinTolerance(ob.timeOpenMs, pb.timeOpenMs, L.breaker.timeOpenRelative, L.breaker.timeOpenAbsoluteMs);
      add('breaker.timeOpenMs', ob.timeOpenMs, pb.timeOpenMs, openMs.tolerance, openMs.pass);
    }
  } else {
    add('breaker.absentWhenDisabled', obs.circuitBreakers?.length ?? -1, 0, 0, (obs.circuitBreakers?.length ?? -1) === 0, 'conservation');
  }

  if (spec.reference.retry) {
    const or = obs.retryBudgets?.[0];
    const pr = pred.retryBudgets?.[0];
    if (!or || !pr) {
      failures.push('LIFECYCLE_MISSING_RETRY');
    } else {
      const retrySum = or.retriesGranted + or.retriesSuppressedByBudget + or.retriesSuppressedByDeadline;
      add('retry.requestConservation', retrySum, or.retriesRequested, 0, retrySum === or.retriesRequested, 'conservation');
      add('retry.firstAttemptsExact', or.firstAttempts, pr.firstAttempts, 0, or.firstAttempts === pr.firstAttempts, 'conservation');
      add('retry.tokenBounds', or.minTokensObserved <= or.endTokens + 1e-9 && or.endTokens <= spec.reference.retry.burstAllowance + 1e-9, true, 0,
        or.minTokensObserved >= 0 && or.minTokensObserved <= or.endTokens + 1e-9 && or.endTokens <= spec.reference.retry.burstAllowance + 1e-9,
        'conservation');
      add('retry.exercisedGranted', or.retriesGranted, L.retry.minGranted, 0, or.retriesGranted >= L.retry.minGranted, 'conservation');
      add('retry.exercisedSuppressed', or.retriesSuppressedByBudget, L.retry.minSuppressedByBudget, 0, or.retriesSuppressedByBudget >= L.retry.minSuppressedByBudget, 'conservation');

      const gr = withinTolerance(or.retriesGranted, pr.retriesGranted, L.retry.grantedRelative, L.retry.grantedAbsolute);
      add('retry.retriesGranted', or.retriesGranted, pr.retriesGranted, gr.tolerance, gr.pass);
      const sup = withinTolerance(or.retriesSuppressedByBudget, pr.retriesSuppressedByBudget, L.retry.suppressedByBudgetRelative, L.retry.suppressedByBudgetAbsolute);
      add('retry.retriesSuppressedByBudget', or.retriesSuppressedByBudget, pr.retriesSuppressedByBudget, sup.tolerance, sup.pass);
      const amp = withinTolerance(or.amplificationRatio, pr.amplificationRatio, L.retry.amplificationRelative, L.retry.amplificationAbsolute);
      add('retry.amplificationRatio', or.amplificationRatio, pr.amplificationRatio, amp.tolerance, amp.pass);
      checks.push({
        metric: 'retry.endTokens',
        kind: 'diagnostic',
        observed: or.endTokens,
        predicted: pr.endTokens,
        tolerance: null,
        status: 'diagnostic_only_oscillating_phase',
      });
    }
  } else {
    add('retry.absentWhenDisabled', obs.retryBudgets?.length ?? -1, 0, 0, (obs.retryBudgets?.length ?? -1) === 0, 'conservation');
  }

  if (spec.reference.primary.enabled) {
    const oa = obs.autoscaleControllers?.[0];
    const pa = pred.autoscaleControllers?.[0];
    if (!oa || !pa) {
      failures.push('LIFECYCLE_MISSING_AUTOSCALE');
    } else {
      add('autoscale.replicaBounds', oa.minReadyReplicas >= spec.reference.primary.minReplicas && oa.maxReadyReplicas <= spec.reference.primary.maxReplicas, true, 0,
        oa.minReadyReplicas >= spec.reference.primary.minReplicas && oa.maxReadyReplicas <= spec.reference.primary.maxReplicas,
        'conservation');
      add('autoscale.exercisedScaleUp', oa.scaleUpDecisions, L.autoscale.minScaleUpDecisions, 0, oa.scaleUpDecisions >= L.autoscale.minScaleUpDecisions, 'conservation');
      const ev = withinTolerance(oa.evaluations, pa.evaluations, 0, L.autoscale.evaluationsAbsolute);
      add('autoscale.evaluations', oa.evaluations, pa.evaluations, ev.tolerance, ev.pass);
      const su = withinTolerance(oa.scaleUpDecisions, pa.scaleUpDecisions, 0, L.autoscale.scaleUpDecisionsAbsolute);
      add('autoscale.scaleUpDecisions', oa.scaleUpDecisions, pa.scaleUpDecisions, su.tolerance, su.pass);
      const mr = withinTolerance(oa.maxReadyReplicas, pa.maxReadyReplicas, 0, L.autoscale.maxReadyReplicasAbsolute);
      add('autoscale.maxReadyReplicas', oa.maxReadyReplicas, pa.maxReadyReplicas, mr.tolerance, mr.pass);
      if (pa.replicasForceTerminated === 0 && L.autoscale.requireZeroForceTerminatedWhenPredictedZero) {
        add('autoscale.zeroForceTerminated', oa.replicasForceTerminated, 0, 0, oa.replicasForceTerminated === 0, 'conservation');
      }
    }
  } else {
    add('autoscale.absentWhenDisabled', obs.autoscaleControllers?.length ?? -1, 0, 0, (obs.autoscaleControllers?.length ?? -1) === 0, 'conservation');
  }

  if (spec.reference.dns) {
    const od = obs.dnsFailover;
    const pd = pred.dnsFailover;
    if (!od || !pd) {
      failures.push('LIFECYCLE_MISSING_DNS');
    } else {
      add('dns.resolutionConservation', od.cacheHits + od.cacheMisses, od.totalResolutions, 0, od.cacheHits + od.cacheMisses === od.totalResolutions, 'conservation');
      add('dns.coalescedWithinMisses', od.coalescedWaiters, od.cacheMisses, 0,
        Number.isInteger(od.coalescedWaiters) && od.coalescedWaiters >= 0 && od.coalescedWaiters <= od.cacheMisses,
        'conservation');
      add('dns.authoritativeChangesExact', od.authoritativeAnswerChanges, pd.authoritativeAnswerChanges, 0,
        od.authoritativeAnswerChanges === pd.authoritativeAnswerChanges && od.authoritativeAnswerChanges >= L.dns.minAuthoritativeAnswerChanges,
        'conservation');
      add('dns.exercisedStaleRequests', od.requestsSentToStaleAnswer, L.dns.minStaleRequests, 0, od.requestsSentToStaleAnswer >= L.dns.minStaleRequests, 'conservation');

      const res = withinTolerance(od.totalResolutions, pd.totalResolutions, L.dns.resolutionsRelative, L.dns.resolutionsAbsolute);
      add('dns.totalResolutions', od.totalResolutions, pd.totalResolutions, res.tolerance, res.pass);
      const hits = withinTolerance(od.cacheHits, pd.cacheHits, L.dns.hitsRelative, L.dns.hitsAbsolute);
      add('dns.cacheHits', od.cacheHits, pd.cacheHits, hits.tolerance, hits.pass);
      const obsUpstream = od.cacheMisses - od.coalescedWaiters;
      const predUpstream = pd.cacheMisses - pd.coalescedWaiters;
      const up = withinTolerance(obsUpstream, predUpstream, L.dns.upstreamLookupsRelative, L.dns.upstreamLookupsAbsolute);
      add('dns.upstreamLookups', obsUpstream, predUpstream, up.tolerance, up.pass);
      checks.push({
        metric: 'dns.cacheMisses',
        kind: 'diagnostic',
        observed: od.cacheMisses,
        predicted: pd.cacheMisses,
        tolerance: null,
        status: 'diagnostic_only_boundary_aliased',
      });
      checks.push({
        metric: 'dns.coalescedWaiters',
        kind: 'diagnostic',
        observed: od.coalescedWaiters,
        predicted: pd.coalescedWaiters,
        tolerance: null,
        status: 'diagnostic_only_boundary_aliased',
      });
      const stale = withinTolerance(od.requestsSentToStaleAnswer, pd.requestsSentToStaleAnswer, L.dns.staleRequestsRelative, L.dns.staleRequestsAbsolute);
      add('dns.requestsSentToStaleAnswer', od.requestsSentToStaleAnswer, pd.requestsSentToStaleAnswer, stale.tolerance, stale.pass);
    }
  } else {
    add('dns.absentWhenDisabled', obs.dnsFailover, null, 0, obs.dnsFailover === null, 'conservation');
  }

  return {checks, failures};
}

export {checkLifecycleAcceptance as evaluateLifecycleExtensionsV23};

export function checkIdealLifecycleParityV23(spec, raw) {
  const mappingView = buildMappingViewFromSpec(spec);
  const projected = projectFullReferenceLifecycleV23(mappingView, raw.referenceEvidence, {boundaryToleranceMs: 0});
  const comparison = compareFullLifecycle(projected, {extensions: spec.predictedExtensions}, mappingView);
  return {projected, comparison};
}

export function evaluateAcceptanceCellV23(def, spec, result, profile, raw, expectedRawSha256, expectedRawBytes) {
  try {
    assertAcceptanceResultBindingV23(result, profile);
  } catch {
    return {
      cellId: def.id,
      family: def.family,
      repetition: def.repetition,
      metricTier: def.metricTier,
      sourceChecksPass: false,
      failures: ['CASE_CANONICAL_PROFILE'],
      metrics: {},
      aggregateChecks: [],
      lifecycleChecks: [],
      acceptance: false,
      controlledExtensionAccepted: false,
      productionCalibrated: false,
    };
  }
  const failures = [];
  const metrics = {};
  if (
    result?.cellId !== def.id ||
    !result?.closureVerified ||
    !result.terminalPersisted ||
    result.faults?.length ||
    result.reason !== 'DONE' ||
    result.forceUsed !== false
  ) {
    failures.push('CONTROL_OUTCOME_OR_CLOSURE');
  }

  const data = result?.records?.map(x => x.message) ?? [];
  const summaries = data.filter(x => x.kind === 'summary');
  const summary = summaries[0]?.row;
  if (
    summaries.length !== 1 ||
    !summary ||
    summary.cellId !== def.id ||
    summary.family !== def.family ||
    summary.cleanupComplete !== true ||
    summary.requests !== 0 ||
    summary.sockets !== 0 ||
    summary.timers !== 0 ||
    summary.captureProblemsCount !== 0 ||
    summary.rawFileSha256 !== expectedRawSha256 ||
    summary.rawFileBytes !== expectedRawBytes ||
    summary.rawFileBytes > acceptanceLimitsV23.maxRawFileBytes
  ) {
    failures.push('CHILD_SUMMARY_OR_RAW_BINDING');
  }

  if (
    !raw ||
    raw.format !== 'S9_M4_ACCEPTANCE_V23_RAW_CELL' ||
    raw.runId !== profile.runId ||
    raw.nonce !== profile.nonce ||
    raw.cellId !== def.id ||
    raw.family !== def.family ||
    raw.repetition !== def.repetition ||
    raw.seed !== def.seed ||
    raw.mappingSha256 !== spec.mappingSha256 ||
    raw.planSha256 !== spec.planSha256 ||
    raw.cleanupComplete !== true ||
    raw.pendingCaptureTimers !== 0 ||
    (raw.captureProblems?.length ?? 1) !== 0 ||
    (raw.providerFaults?.length ?? 1) !== 0 ||
    raw.accounting?.verified !== true ||
    raw.accounting?.acquisitionClosed !== true ||
    raw.accounting?.requests !== 0 ||
    raw.accounting?.sockets !== 0 ||
    raw.accounting?.timers !== 0
  ) {
    failures.push('RAW_EVIDENCE_BINDING_OR_CLOSURE');
  }

  let observed = null;
  let aggregateChecks = [];
  let lifecycleChecks = [];
  let projectedExtensions = null;

  if (raw?.roots && Array.isArray(raw.roots)) {
    try {
      observed = summarizeTrace(spec.plan, {
        planSha256: raw.planSha256,
        cleanupComplete: raw.cleanupComplete === true,
        roots: raw.roots,
      });
      const dispatch = [];
      const planMap = new Map(spec.plan.arrivals.map(a => [a.id, a]));
      for (const row of raw.roots) {
        if (row.sentMs !== null) {
          const arrival = planMap.get(row.id);
          if (arrival) dispatch.push(row.sentMs - arrival.scheduledMs);
        }
      }
      metrics.measured = observed.measured;
      metrics.successes = observed.successes;
      metrics.errors = observed.errors;
      metrics.throughputRps = observed.metrics.throughputRps;
      metrics.errorRate = observed.metrics.errorRate;
      metrics.p50Ms = observed.metrics.p50Ms;
      metrics.p95Ms = observed.metrics.p95Ms;
      metrics.generatorP99Ms = dispatch.length ? percentile(dispatch, 0.99) : null;
      metrics.generatorMaxMs = dispatch.length ? Math.max(...dispatch) : null;
      metrics.peakInFlight = raw.accounting?.peakInFlight ?? null;

      if (result.done && result.controls?.some(x => x.message.kind === 'capturing')) {
        const elapsed = result.done.receivedParentMs - result.controls.find(x => x.message.kind === 'capturing').receivedParentMs;
        const maxObs = Math.max(...raw.roots.map(x => x.observedMs ?? 0));
        if (maxObs - elapsed > 100) failures.push('CHILD_CLOCK_DURATION_CONTRADICTION');
      }

      const agg = checkAggregateMetrics(def, spec, observed);
      aggregateChecks = agg.checks;
      failures.push(...agg.failures);
    } catch (e) {
      failures.push('TRACE_ANALYSIS:' + e.message);
    }
  } else {
    failures.push('RAW_ROOTS_MISSING');
  }

  if (raw?.referenceEvidence) {
    try {
      const mappingView = buildMappingViewFromSpec(spec);
      const projected = projectFullReferenceLifecycleV23(mappingView, raw.referenceEvidence, {
        boundaryToleranceMs: acceptanceRulesV23.lifecycle.physicalBoundaryToleranceMs,
      });
      projectedExtensions = projected.extensions;
      const life = checkLifecycleAcceptance(spec, projected);
      lifecycleChecks = life.checks;
      failures.push(...life.failures);
    } catch (e) {
      failures.push('LIFECYCLE_PROJECTION:' + e.message);
    }
  } else {
    failures.push('RAW_REFERENCE_EVIDENCE_MISSING');
  }

  return {
    cellId: def.id,
    family: def.family,
    repetition: def.repetition,
    seed: def.seed,
    metricTier: def.metricTier,
    rawFileSha256: expectedRawSha256,
    rawFileBytes: expectedRawBytes,
    sourceChecksPass: failures.length === 0,
    failures,
    metrics,
    aggregateChecks,
    lifecycleChecks,
    projectedExtensions,
    acceptance: false,
    controlledExtensionAccepted: false,
    productionCalibrated: false,
  };
}

export function evaluateAcceptanceSuiteV23(rows) {
  const failures = [];
  if (!Array.isArray(rows) || rows.length !== acceptanceCellsV23.length) {
    return {
      controlledExtensionAccepted: false,
      acceptance: false,
      productionCalibrated: false,
      failures: ['MISSING_CELLS'],
      dnsFallbackComparison: [],
    };
  }
  rows.forEach((r, i) => {
    const def = acceptanceCellsV23[i];
    if (r?.cellId !== def.id || r?.family !== def.family || r?.repetition !== def.repetition || !r?.sourceChecksPass) {
      failures.push('CELL:' + i);
    }
  });

  const dnsFallbackComparison = [];
  for (const rep of [1, 2]) {
    const noFb = rows.find(r => r.family === 'dns-no-fallback' && r.repetition === rep);
    const withFb = rows.find(r => r.family === 'dns-fallback' && r.repetition === rep);
    const pass =
      Number.isFinite(noFb?.metrics?.errorRate) &&
      Number.isFinite(withFb?.metrics?.errorRate) &&
      withFb.metrics.errorRate < noFb.metrics.errorRate;
    dnsFallbackComparison.push({
      repetition: rep,
      dnsNoFallbackErrorRate: noFb?.metrics?.errorRate ?? null,
      dnsFallbackErrorRate: withFb?.metrics?.errorRate ?? null,
      pass,
    });
    if (!pass) failures.push('DNS_FALLBACK_DOMINANCE:rep' + rep);
  }

  const passed = failures.length === 0;
  return {
    controlledExtensionAccepted: passed,
    acceptance: passed,
    productionCalibrated: false,
    failures,
    dnsFallbackComparison,
  };
}
