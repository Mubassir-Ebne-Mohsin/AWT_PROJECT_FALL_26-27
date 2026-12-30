import { createHash } from 'node:crypto';
import { VERSION, RULES, check, freeze, hash, validatePlan, validateFit } from './contract.mjs';

// Independent reference stream. It intentionally does not import the production RNG.
export function uniform(seed, stream, index, lane = 0) {
  check(Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 && Number.isInteger(index) && index >= 0, 'STREAM_ARGUMENT');
  const bytes = createHash('sha256').update(`rl-sv-reference-v2|${seed}|${stream}|${index}|${lane}`).digest();
  return (bytes.readUInt32LE(0) + .5) / 4294967296;
}
export function seedFor(key) { return createHash('sha256').update('rl-sv-seed-table-v2|' + key).digest().readUInt32LE(0); }
export const CELL_ORDER = freeze(['fit/C', 'fit/V', ...['C', 'V'].flatMap(f => ['0.20', '0.50', '0.80'].flatMap(r => [1, 2, 3].map(n => `heldout/${f}/${r}/${n}`)))]);
export const SEED_TABLE = freeze(Object.fromEntries(CELL_ORDER.map(key => [key, seedFor(key)])));
check(new Set(Object.values(SEED_TABLE)).size === CELL_ORDER.length, 'STREAM_COLLISION');
export const PREDICTION_SEEDS = freeze([314159, 271828, 161803]);
export function targetDuration(family, seed, id) {
  if (family === 'C') return 20;
  check(family === 'V', 'FAMILY');
  const sigma2 = Math.log(1 + .75 ** 2);
  for (let reject = 0; reject < 100; reject++) {
    const u = uniform(seed, 'service', id, 2 * reject), v = uniform(seed, 'service', id, 2 * reject + 1);
    const x = Math.exp(Math.log(20) - sigma2 / 2 + Math.sqrt(sigma2) * Math.sqrt(-2 * Math.log(u)) * Math.sin(2 * Math.PI * v));
    if (x >= 1 && x <= 200) return x;
  }
  throw Error('TARGET_REJECTION_BUDGET');
}
export function makePlan(cellId, fit = null) {
  check(CELL_ORDER.includes(cellId), 'UNREGISTERED_CELL');
  const [phase, family, ratio] = cellId.split('/'), rho = phase === 'heldout' ? Number(ratio) : null;
  if (phase === 'heldout') { check(fit?.family === family && fit?.phase === 'fit', 'FIT_REQUIRED'); fit = validateFit(fit); }
  const p = { version: VERSION, cellId, phase, family, streamSeed: SEED_TABLE[cellId], rho,
    rateRps: phase === 'fit' ? 5 : rho * 1000 / fit.totalMeanMs,
    warmupMs: 20000, measurementMs: phase === 'fit' ? 240000 : heldoutDurationMs(fit), drainMs: 5000, deadlineMs: 2000, waitingCapacity: 100,
    fitHash: phase === 'fit' ? null : fit.fitHash, arrivals: [] };
  let at = 0;
  for (let i = 0; ; i++) {
    at += -Math.log1p(-uniform(p.streamSeed, 'arrival', i)) * 1000 / p.rateRps;
    if (at >= p.warmupMs + p.measurementMs) break;
    check(i < RULES.maxRoots, 'ARRIVAL_ROOT_BUDGET');
    p.arrivals.push({ id: i, scheduledMs: at, targetMs: targetDuration(family, p.streamSeed, i), stubTargetMs: 5 });
  }
  return validatePlan({ ...p, planHash: hash(p) });
}
export function verifyGeneratedPlan(value, fit = null) {
  const p = validatePlan(value), expected = makePlan(p.cellId, fit);
  check(expected.planHash === p.planHash, 'PLAN_STREAM_OR_FIT_CHANGED');
  return p;
}
// Fixed before held-out observation: expected 1500 arrivals at the lowest load.
export function heldoutDurationMs(fit) {
  const f = validateFit(fit);
  return Math.max(150000, Math.ceil(1500 * f.totalMeanMs / (.20 * 1000)) * 1000);
}
