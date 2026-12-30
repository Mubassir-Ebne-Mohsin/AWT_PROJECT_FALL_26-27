import { RULES, VERSION, check, freeze, hash, validateFit, validatePlan, percentile } from './contract.mjs';
import { verifyCollection } from './collector.mjs';
import { CELL_ORDER, PREDICTION_SEEDS } from './plan.mjs';

export function fitService(planValue, collection) {
  const plan = validatePlan(planValue), capture = verifyCollection(plan, collection);
  check(plan.phase === 'fit' && capture.phase === 'fit', 'HELDOUT_FIT_CONTAMINATION');
  check(capture.failures.length === 0, 'INVALID_FIT_CAPTURE');
  const eligible = capture.rows.filter(r => r.serviceStartMs !== null && r.serviceStartMs >= plan.warmupMs && r.serviceStartMs < plan.warmupMs + plan.measurementMs);
  check(eligible.every(r => r.serviceEndMs !== null && r.stubStartMs !== null && r.stubEndMs !== null && r.appReleaseMs !== null && r.outcome === 'SUCCESS'), 'INCOMPLETE_FIT_SERVICE');
  check(eligible.length >= RULES.minSuccesses, 'FIT_SAMPLE_FLOOR');
  const samples = eligible.map(r => r.serviceEndMs - r.serviceStartMs);
  const stubSamples = eligible.map(r => r.stubEndMs - r.stubStartMs);
  const holdSamples = eligible.map(r => r.appReleaseMs - r.serviceStartMs);
  const meanMs = samples.reduce((s, x) => s + x, 0) / samples.length;
  const sdMs = Math.sqrt(samples.reduce((s, x) => s + (x - meanMs) ** 2, 0) / (samples.length - 1));
  const stubMeanMs = stubSamples.reduce((s, x) => s + x, 0) / stubSamples.length;
  const stubSdMs = Math.sqrt(stubSamples.reduce((s, x) => s + (x - stubMeanMs) ** 2, 0) / (stubSamples.length - 1));
  const observedHoldMeanMs = holdSamples.reduce((s, x) => s + x, 0) / holdSamples.length;
  const body = { version: VERSION, phase: 'fit', family: plan.family, sourcePlanHash: plan.planHash, sourceCaptureHash: capture.captureHash,
    samplesHash: hash(samples), stubSamplesHash: hash(stubSamples), sampleCount: samples.length, meanMs, sdMs, cv: sdMs / meanMs,
    stubMeanMs, stubSdMs, stubCv: stubSdMs / stubMeanMs, totalMeanMs: meanMs + stubMeanMs, observedHoldMeanMs };
  return validateFit({ ...body, fitHash: hash(body) });
}
export function compareMetrics(measured, predicted) {
  const valid = m => m && ['successes', 'offered', 'failures', 'unresolved'].every(k => Number.isInteger(m[k]) && m[k] >= 0) && m.successes + m.failures + m.unresolved === m.offered && Number.isFinite(m.throughputRps) && m.throughputRps >= 0 && Number.isFinite(m.errorRate) && m.errorRate >= 0 && m.errorRate <= 1 && ['p50Ms', 'p95Ms'].every(k => Number.isFinite(m[k]) && m[k] >= 0);
  check(valid(measured) && valid(predicted), 'METRICS_INVALID');
  check([measured,predicted].every(m => Math.abs(m.errorRate - (m.offered ? m.failures/m.offered : 0)) <= 1e-12 && m.p95Ms >= m.p50Ms), 'METRICS_ACCOUNTING');
  if (measured.successes < RULES.minSuccesses || predicted.successes < RULES.minSuccesses || measured.throughputRps <= 0 || measured.p95Ms <= 0 || measured.unresolved || predicted.unresolved) return { status: 'INCONCLUSIVE', reasons: ['SAMPLE_OR_CLOSURE'], p95RelativeError: null };
  const reasons = [];
  if (Math.abs(predicted.throughputRps - measured.throughputRps) > RULES.throughputRelative * measured.throughputRps) reasons.push('THROUGHPUT');
  if (Math.abs(predicted.p50Ms - measured.p50Ms) > Math.max(RULES.p50AbsoluteMs, RULES.p50Relative * measured.p50Ms)) reasons.push('P50');
  if (Math.abs(predicted.p95Ms - measured.p95Ms) > Math.max(RULES.p95AbsoluteMs, RULES.p95Relative * measured.p95Ms)) reasons.push('P95');
  if (Math.abs(predicted.errorRate - measured.errorRate) > Math.max(RULES.errorAbsolute, RULES.errorRelative * measured.errorRate)) reasons.push('ERROR_RATE');
  return { status: reasons.length ? 'FAIL' : 'PASS', reasons, p95RelativeError: Math.abs(predicted.p95Ms - measured.p95Ms) / measured.p95Ms };
}
export function evaluateCampaign(records) {
  check(Array.isArray(records) && records.length <= 18, 'CAMPAIGN_BUDGET');
  const ids = records.map(r => r.cellId), expected = CELL_ORDER.slice(2);
  check(new Set(ids).size === ids.length && ids.every(id => expected.includes(id)), 'CAMPAIGN_DUPLICATE_OR_UNKNOWN');
  const reasons = [], scores = [], cells = [];
  if (records.length !== 18) reasons.push('MISSING_CELLS');
  for (const r of records) {
    check(r.provenance === 'SYNTHETIC_OFFLINE', 'PHYSICAL_AUTHORITY_NOT_IMPLEMENTED');
    check(r.M?.length === 3 && r.D?.length === 3 && r.seeds?.length === 3 && hash(r.seeds) === hash(PREDICTION_SEEDS), 'PREDICTION_SEEDS');
    const d = r.D.map(p => compareMetrics(r.measured, p)), m = r.M.map(p => compareMetrics(r.measured, p));
    const eligible = d.every(x => x.status === 'PASS');
    if (!eligible) reasons.push(`CELL:${r.cellId}`);
    if (r.cellId.startsWith('heldout/C/')) check(hash(r.M) === hash(r.D), 'CONSTANT_PARITY');
    if (/^heldout\/V\/0\.(50|80)\//.test(r.cellId) && [...m, ...d].every(x => x.p95RelativeError !== null)) scores.push({ M: percentile(m.map(x => x.p95RelativeError), .5), D: percentile(d.map(x => x.p95RelativeError), .5) });
    cells.push({ cellId: r.cellId, comparisons: d });
  }
  let improvement = null, valueDecision = 'INCONCLUSIVE';
  if (scores.length === 6) {
    const M = scores.reduce((s,x)=>s+x.M,0)/6, D = scores.reduce((s,x)=>s+x.D,0)/6;
    improvement = { meanMedianP95ErrorM: M, meanMedianP95ErrorD: D, relativeReduction: M ? (M-D)/M : null };
    valueDecision = M < RULES.materialGapFloor ? 'NO_MATERIAL_GAP_DEMONSTRATED' : (M-D)/M >= RULES.improvementRelative ? 'INPUT_PROFILE_IMPROVEMENT_DEMONSTRATED' : 'MODEL_OR_PROFILE_GAP_OBSERVED';
    if (M >= RULES.materialGapFloor && (M-D)/M < RULES.improvementRelative) reasons.push('IMPROVEMENT_GATE');
  } else reasons.push('MISSING_IMPROVEMENT_CELLS');
  return freeze({ version: VERSION, scope: 'SYNTHETIC_OFFLINE_ONLY', status: reasons.length ? 'FAILED_OR_INCOMPLETE' : 'OFFLINE_RULES_SATISFIED', valueDecision, reasons, cells, improvement,
    acceptance: false, runtimeQualified: false, physicalProvenanceVerified: false, productionCalibrated: false });
}
