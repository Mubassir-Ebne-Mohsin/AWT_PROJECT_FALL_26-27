import { RULES, VERSION, check, freeze, hash, validateFit, validatePlan } from './contract.mjs';
import { PREDICTION_SEEDS, heldoutDurationMs } from './plan.mjs';

export function buildScenario(planValue, fitValue, candidate, seed) {
  const plan = validatePlan(planValue), fit = validateFit(fitValue);
  check(plan.phase === 'heldout' && plan.fitHash === fit.fitHash && plan.family === fit.family, 'FIT_PROVENANCE');
  check(['M', 'D'].includes(candidate) && PREDICTION_SEEDS.includes(seed), 'CANDIDATE_OR_SEED');
  check(plan.rateRps === plan.rho * 1000 / fit.totalMeanMs && plan.measurementMs === heldoutDurationMs(fit), 'LOAD_FIT_UNITS');
  const serviceTime = candidate === 'D' && fit.family === 'V' ? { kind: 'lognormal', meanMs: fit.meanMs, coefficientOfVariation: fit.cv } : { kind: 'constant', valueMs: fit.meanMs };
  const id = fit.family === 'C' || candidate === 'M' ? 'pilot_mean' : 'pilot_distribution';
  // Stub variability is identical for M and D; only the app distribution changes.
  const stubTime = fit.stubCv >= .01 ? { kind: 'lognormal', meanMs: fit.stubMeanMs, coefficientOfVariation: fit.stubCv } : { kind: 'constant', valueMs: fit.stubMeanMs };
  return {
    schemaVersion: 2, engineContract: 'region-lab-event-v2-draft', regions: ['us-east'],
    profiles: [{ id, version: 1, label: 'Experimental occupied-service profile', origin: 'custom', provenance: 'RL-SV pilot fit ' + fit.fitHash,
      component: 'app', properties: { serviceTime, serviceSlotsPerReplica: 1, waitingCapacity: 100 } },
    { id: 'pilot_stub', version: 1, label: 'Positive-demand stub, not a real database', origin: 'custom', provenance: 'Separately fitted acknowledgement ' + fit.fitHash, component: 'db',
      properties: { readServiceTime: stubTime, writeServiceTime: stubTime, serviceSlotsPerReplica: 1, waitingCapacity: 100 } }],
    graph: { nodes: [
      { id: 'users', label: 'Synthetic arrivals', type: 'client', region: 'us-east', x: 0, y: 0 },
      { id: 'app', label: 'Occupied slot', type: 'app', region: 'us-east', x: 100, y: 0, profileId: id, profileVersion: 1, replicas: 1 },
      { id: 'stub', label: 'Acknowledgement stub', type: 'db', region: 'us-east', x: 200, y: 0, profileId: 'pilot_stub', profileVersion: 1, replicas: 1 }],
      edges: [{ id: 'app_stub', from: 'app', to: 'stub', operationIds: ['read'], mode: 'sync', dispatch: 'all', weight: 1 }] },
    network: [{ from: 'us-east', to: 'us-east', oneWayDelay: { kind: 'constant', valueMs: 0 }, bandwidthMbps: 10000, provenance: 'Zero-byte zero-delay synthetic model' }],
    routing: [{ originRegion: 'us-east', operationId: 'read', policy: 'explicit', primaryEntryNodeId: 'app', fallbackEntryNodeIds: [], detectionMs: 0, switchMs: 0, failbackMs: 0, returnOnRecovery: true }],
    workload: { baselineRps: plan.rateRps, arrival: 'poisson', durationSeconds: plan.measurementMs / 1000, warmupSeconds: plan.warmupMs / 1000, drainSeconds: plan.drainMs / 1000,
      regionalShares: [{ region: 'us-east', shareBps: 10000 }], operations: [{ id: 'read', label: 'Read', kind: 'read', shareBps: 10000,
        requestBytes: 0, responseBytes: 0, deadlineMs: 2000, idempotent: true, retry: { maxAttempts: 1, baseBackoffMs: 1, maxBackoffMs: 1, jitterRatio: 0 } }],
      schedule: [{ atSeconds: 0, multiplier: 1 }, { atSeconds: plan.measurementMs / 1000, multiplier: 1 }] },
    outage: null, targets: { p95Ms: 2000, errorBudgetRatio: .01, perRegion: [] }, runOptions: { mode: 'baseline', seed, repetitions: 1 },
    extensions: { circuitBreakers: [], retryBudgets: [], autoscaleControllers: [], dnsFailover: null },
  };
}
export function predict(binding, planValue, fitValue, candidate, seed) {
  binding.verify();
  const scenario = buildScenario(planValue, fitValue, candidate, seed);
  check(Buffer.byteLength(JSON.stringify(scenario)) <= RULES.maxInputBytes, 'SCENARIO_BYTES');
  const schema = binding.load('v2/scenario-v2.ts'), engine = binding.load('v2/regional-engine-v2.ts');
  const { input } = schema.adaptRegionalScenarioV2(scenario);
  const estimate = schema.estimateRegionalEventsV2(input, scenario.runOptions);
  check(estimate.estimatedEvents <= RULES.maxEngineEvents, 'ENGINE_ADMISSION');
  // No custom clocks, heap readers, fault hooks or relaxed limits enter this call.
  const raw = engine.simulateRegionalV2(input), s = raw.summary;
  check(s && s.offeredRequests === s.successfulRequests + s.failedRequests + s.unresolvedRequests, 'PREDICTION_ROOT_CONSERVATION');
  check(Buffer.byteLength(JSON.stringify(raw)) <= RULES.maxResultBytes, 'ENGINE_RESULT_BYTES');
  binding.verify();
  return freeze({ version: VERSION, candidate, seed, planHash: planValue.planHash, fitHash: fitValue.fitHash, scenarioHash: hash(scenario), inputHash: hash(input),
    binding: binding.identity, sourceVerified: true, scope: 'OFFLINE_PREDICTION_ONLY', physicalProvenanceVerified: false, acceptance: false, productionCalibrated: false,
    metrics: { offered: s.offeredRequests, successes: s.successfulRequests, failures: s.failedRequests, unresolved: s.unresolvedRequests,
      throughputRps: s.successfulRequests / (planValue.measurementMs / 1000), errorRate: s.errorRateRatio, p50Ms: s.latency.p50Ms, p95Ms: s.latency.p95Ms }, raw });
}
