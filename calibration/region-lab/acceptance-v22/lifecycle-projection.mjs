/**
 * Additive V22 full lifecycle projection supporting BOTH exact ideal-clock validation (boundaryToleranceMs=0)
 * and bounded physical-clock boundary wakeups (0 <= t - expected <= physicalBoundaryToleranceMs).
 * Preserves frozen lifecycle-projection-v3.mjs untouched.
 */
import {validatePlan, percentile} from '../stage9-qualification/analysis.mjs';
import {projectReferenceLifecycle} from '../stage9-qualification/lifecycle-projection.mjs';
import {acceptanceRulesV22} from './contract.mjs';

const legacyExtra = new Set(['dns-resolution', 'dns-cache-initial', 'reference-boundary']);
const stats = (values, lease = false) => {
  if (!values.length) {
    return lease ? {meanMs: null, p95Ms: null} : {meanMs: null, p50Ms: null, p95Ms: null, p99Ms: null, maxMs: null};
  }
  const meanMs = values.reduce((a, b) => a + b, 0) / values.length;
  return lease
    ? {meanMs, p95Ms: percentile(values, 0.95)}
    : {meanMs, p50Ms: percentile(values, 0.5), p95Ms: percentile(values, 0.95), p99Ms: percentile(values, 0.99), maxMs: Math.max(...values)};
};

export function projectFullReferenceLifecycleV22(mapping, evidence, {boundaryToleranceMs = acceptanceRulesV22.lifecycle.physicalBoundaryToleranceMs} = {}) {
  if (!Number.isFinite(boundaryToleranceMs) || boundaryToleranceMs < 0 || boundaryToleranceMs > acceptanceRulesV22.lifecycle.physicalBoundaryToleranceMs) {
    throw Error('V22_BOUNDARY_TOLERANCE_INVALID');
  }
  const plan = mapping.plan;
  const warm = plan.warmupMs;
  const end = warm + plan.measurementMs;
  const stop = end + plan.drainMs;
  const inside = t => t >= warm && t < end;

  if (
    evidence?.referenceVersion !== 'SCOPED_REFERENCE_V3' ||
    evidence.mappingSha256 !== mapping.mappingSha256 ||
    evidence.planSha256 !== validatePlan(plan)
  ) {
    throw Error('V3_LIFECYCLE_BINDING');
  }
  const poolProfile = mapping.draft.profiles.find(p => p.component === 'connection_pool');
  if (poolProfile?.properties.idleEvictionMs !== null) throw Error('UNSUPPORTED_V3_POOL_EVICTION');

  const filtered = {...evidence, journal: evidence.journal.filter(r => !legacyExtra.has(r.kind))};
  const base = projectReferenceLifecycle(mapping, filtered);
  const m = base.metrics;
  const roots = new Map(plan.arrivals.map(a => [a.id, a]));
  const measured = id => {
    const key = roots.has(id) ? id : String(id).replace(/_a\d+(?:-\d+)?$/, '');
    if (!roots.has(key)) throw Error('UNKNOWN_V3_ROOT');
    return roots.get(key).scheduledMs >= warm;
  };

  const boundaries = new Map();
  let prior = -1;
  for (const row of evidence.journal) {
    const t = row.detail?.atMs;
    if (!Number.isFinite(t) || t < prior || t > stop + 5000 || row.kind !== row.detail?.kind) {
      throw Error('V3_JOURNAL_CLOCK');
    }
    prior = t;
    if (row.kind === 'reference-boundary') {
      const k = row.detail.boundary;
      const expected = {warm, end, stop}[k];
      if (expected === undefined || t < expected || t > expected + boundaryToleranceMs || boundaries.has(k)) {
        throw Error('V3_BOUNDARY_INVALID');
      }
      boundaries.set(k, row.detail.state);
    }
  }
  if (boundaries.size !== 3) throw Error('V3_BOUNDARY_MISSING');

  const select = (prefix, keys) =>
    Object.fromEntries(
      keys.map(k => {
        const v = m[prefix + '.' + k];
        if (!Number.isFinite(v) || v < 0) throw Error('V3_COUNTER_MISSING');
        return [k, v];
      })
    );
  const state = p => {
    if (
      !p ||
      !['ready', 'inUse', 'connecting', 'waiting'].every(k => Number.isSafeInteger(p[k]) && p[k] >= 0) ||
      p.ready + p.inUse + p.connecting > mapping.reference.pool.maxConnections ||
      p.waiting > mapping.reference.pool.maxWaitingRequests
    ) {
      throw Error('V3_POOL_STATE_INVALID');
    }
    return Object.fromEntries(['ready', 'inUse', 'connecting', 'waiting'].map(k => [k, p[k]]));
  };

  const waits = [];
  const leases = [];
  const active = new Map();
  let busyMs = 0;
  let peakInUse = 0;
  let peakConnecting = 0;
  let peakWaiting = 0;
  let carry = {ready: mapping.reference.pool.initialReadyConnections, inUse: 0, connecting: 0, waiting: 0};
  let warmPeaks = false;
  const peaks = p => {
    peakInUse = Math.max(peakInUse, p.inUse);
    peakConnecting = Math.max(peakConnecting, p.connecting);
    peakWaiting = Math.max(peakWaiting, p.waiting);
  };

  const stopCeiling = stop + boundaryToleranceMs;
  for (const {kind, detail: d} of evidence.journal) {
    const t = d.atMs;
    if (t > stopCeiling) continue;
    if (!warmPeaks && t >= warm) {
      if (t > warm) peaks(carry);
      warmPeaks = true;
    }
    if (kind.startsWith('pool-') && d.state) {
      const p = state(d.state);
      if (inside(t)) peaks(p);
      carry = p;
    }
    if (kind === 'pool-acquired') {
      if (active.has(d.id) || !Number.isFinite(d.waitMs) || d.waitMs < 0) throw Error('V3_POOL_LEASE_INVALID');
      active.set(d.id, t);
      if (measured(d.id)) waits.push(d.waitMs);
    }
    if (kind === 'pool-release') {
      const at = active.get(d.id);
      if (at === undefined) throw Error('V3_UNOWNED_LEASE_RELEASE');
      active.delete(d.id);
      busyMs += Math.max(0, Math.min(t, end) - Math.max(at, warm));
      if (measured(d.id)) leases.push(t - at);
    }
  }
  for (const at of active.values()) busyMs += Math.max(0, end - Math.max(at, warm));
  peaks(state(boundaries.get('warm').pool));

  const post = state(boundaries.get('stop').pool);
  const pool = {
    poolId: 'pool',
    targetDbNodeId: 'database',
    ...select('pool', ['calls', 'acquiredImmediate', 'acquiredAfterWait', 'acquireTimeouts', 'queueRejections', 'cancelledWhileWaiting', 'setupsStarted', 'setupsCompleted']),
    evictions: 0,
    peakInUse,
    peakConnecting,
    peakWaiting,
    occupancyRatio: busyMs / (plan.measurementMs * mapping.reference.pool.maxConnections),
    acquireWaitMs: stats(waits),
    leaseDurationMs: stats(leases, true),
    endState: state(boundaries.get('end').pool),
    postDrainState: {...post, unfinishedLeasesAtStop: post.inUse, unfinishedSetupsAtStop: post.connecting},
  };
  const extensions = {connectionPools: [pool], circuitBreakers: [], retryBudgets: [], autoscaleControllers: [], dnsFailover: null};

  if (mapping.reference.breaker) {
    const rows = evidence.journal
      .filter(r => r.kind === 'breaker-state' && inside(r.detail.atMs))
      .map(r => [Math.floor(r.detail.atMs), {CLOSED: 0, OPEN: 1, HALF_OPEN: 2}[r.detail.state]]);
    extensions.circuitBreakers = [
      {
        breakerId: 'breaker',
        edgeId: 'primary_pool',
        ...select('breaker', ['admittedCalls', 'rejectedOpenCalls', 'probesAdmitted', 'probesSucceeded', 'probesFailed', 'staleEpochCompletions', 'transitionsToOpen', 'transitionsToHalfOpen', 'transitionsToClosed', 'timeOpenMs', 'timeHalfOpenMs']),
        timelineTruncated: rows.length > 32,
        droppedTimelineEntries: Math.max(0, rows.length - 32),
        stateTimeline: rows.slice(0, 32),
      },
    ];
  }
  if (mapping.reference.retry) {
    const counter = select('retry', ['firstAttempts', 'retriesRequested', 'retriesGranted', 'retriesSuppressedByBudget', 'retriesSuppressedByDeadline', 'retriesSuppressedByPolicy']);
    const snapshot = boundaries.get('stop').retry;
    if (
      !snapshot ||
      !['minTokensObserved', 'endTokens'].every(k => Number.isFinite(snapshot[k]) && snapshot[k] >= 0 && snapshot[k] <= mapping.reference.retry.burstAllowance) ||
      snapshot.minTokensObserved > snapshot.endTokens + 1e-9
    ) {
      throw Error('V3_RETRY_BALANCE_INVALID');
    }
    extensions.retryBudgets = [
      {
        budgetId: 'retry_budget',
        scopeKind: 'global',
        scopeTarget: 'global',
        ...counter,
        amplificationRatio: counter.firstAttempts ? (counter.firstAttempts + counter.retriesGranted) / counter.firstAttempts : 1,
        minTokensObserved: snapshot.minTokensObserved,
        endTokens: snapshot.endTokens,
      },
    ];
  }
  if (mapping.reference.primary.enabled) {
    const rows = [];
    const initial = mapping.reference.primary.initialReplicas;
    let priorReady = initial;
    let min = Infinity;
    let max = 0;
    let carried = false;
    for (const {kind, detail: d} of evidence.journal) {
      if (d.component !== 'primary' && d.entry !== 'primary') continue;
      const pop = d.population;
      if (!pop) continue;
      if (!carried && d.atMs >= warm) {
        min = priorReady;
        max = priorReady;
        carried = true;
      }
      if (inside(d.atMs)) {
        min = Math.min(min, pop.ready);
        max = Math.max(max, pop.ready);
        if (['scaling-evaluation', 'replica-ready', 'replica-terminated'].includes(kind)) {
          rows.push([Math.floor(d.atMs), pop.ready + pop.starting, pop.ready, pop.starting, pop.draining]);
        }
      }
      priorReady = pop.ready;
    }
    if (!carried) {
      min = initial;
      max = initial;
    }
    const f = boundaries.get('end').fleets.primary;
    const endReplicas = {desired: f.ready + f.starting, ready: f.ready, starting: f.starting, draining: f.draining};
    extensions.autoscaleControllers = [
      {
        controllerId: 'autoscaler',
        targetNodeId: 'primary',
        ...select('scaling', ['evaluations', 'scaleUpDecisions', 'scaleDownDecisions', 'replicasStarted', 'replicasReady', 'replicasDrainedClean', 'replicasForceTerminated', 'callsAbortedOnForceDrain']),
        minReadyReplicas: min,
        maxReadyReplicas: max,
        endReplicas,
        timelineTruncated: rows.length > 32,
        droppedTimelineEntries: Math.max(0, rows.length - 32),
        timeline: rows.slice(0, 32),
      },
    ];
  }
  if (mapping.reference.dns) {
    const cohort = [...mapping.input.dnsFailover.cohorts].sort((a, b) => (a.id < b.id ? -1 : 1));
    const per = cohort.map(c => ({cohortId: c.id, region: c.region, hits: 0, misses: 0, staleRequests: 0, answerChanges: 0, avgLookupMs: 0}));
    const sums = new Map(cohort.map(c => [c.id, 0]));
    const timeline = [];
    const index = id => {
      const i = cohort.findIndex(c => c.id === id);
      if (i < 0) throw Error('UNKNOWN_V3_DNS_COHORT');
      return i;
    };
    const node = id => {
      if (id === null) return -1;
      const i = [...mapping.input.nodes].sort((a, b) => (a.id < b.id ? -1 : 1)).findIndex(n => n.id === id);
      if (i < 0) throw Error('UNKNOWN_V3_DNS_NODE');
      return i;
    };
    for (const {kind, detail: d} of evidence.journal) {
      if (d.atMs > stopCeiling) continue;
      if (kind === 'dns-resolution' && measured(d.id)) per[index(d.cohortId)][d.hit ? 'hits' : 'misses']++;
      if (kind === 'dns-dispatch' && d.staleAnswer && measured(d.id)) per[index(d.cohortId)].staleRequests++;
      if (kind === 'dns-root-terminal' && d.wasMiss && measured(d.id)) {
        if (!Number.isFinite(d.lookupMs) || d.lookupMs < 0) throw Error('V3_DNS_LOOKUP_TIME');
        sums.set(d.cohortId, sums.get(d.cohortId) + d.lookupMs);
      }
      if (kind === 'dns-cache-initial' && inside(d.atMs)) timeline.push([Math.floor(d.atMs), index(d.cohortId), node(d.authoritativeEntry), 0]);
      if (kind === 'dns-cache-answer') {
        const i = index(d.cohortId);
        if (inside(d.atMs)) {
          if (d.entry !== d.oldEntry) per[i].answerChanges++;
          timeline.push([Math.floor(d.atMs), i, node(d.entry), 3]);
        }
      }
      if (kind === 'dns-authoritative-answer' && inside(d.atMs)) timeline.push([Math.floor(d.atMs), -1, node(d.entry), d.reason]);
    }
    for (const p of per) p.avgLookupMs = p.misses ? sums.get(p.cohortId) / p.misses : 0;
    extensions.dnsFailover = {
      ...select('dns', ['totalResolutions', 'cacheHits', 'cacheMisses', 'coalescedWaiters', 'lookupDeadlineExpiries', 'requestsSentToStaleAnswer', 'authoritativeAnswerChanges']),
      perCohort: per,
      timelineTruncated: timeline.length > 64,
      droppedTimelineEntries: Math.max(0, timeline.length - 64),
      timeline: timeline.slice(0, 64),
    };
  }
  return {
    format: 's9-m4-full-reference-lifecycle-v22',
    mappingSha256: mapping.mappingSha256,
    planSha256: validatePlan(plan),
    extensions,
    coverageComplete: true,
    boundaryToleranceMs,
    scope: 'DECLARED_EXACT_FAMILIES_V22',
    acceptance: false,
    physicalProvenanceVerified: false,
  };
}
