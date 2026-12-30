import { createHash } from 'node:crypto';
import { VERSION, RULES, check, freeze, hash, validateEngPlan } from './eng-contract.mjs';

// Independent engineering stream domain — disjoint from R1, R2, and future 20-cell campaign.
// Intentionally does not import production RNG or engine transitions.
export function uniform(seed, stream, index, lane = 0) {
  check(Number.isInteger(seed) && seed >= 0 && seed <= 4294967295 && Number.isInteger(index) && index >= 0, 'STREAM_ARGUMENT');
  const bytes = createHash('sha256').update(`rl-sv-eng-v3|${seed}|${stream}|${index}|${lane}`).digest();
  return (bytes.readUInt32LE(0) + .5) / 4294967296;
}

export function seedFor(key) {
  return createHash('sha256').update('rl-sv-eng-seed-table-v3|' + key).digest().readUInt32LE(0);
}

export const ENG_CASES = freeze([
  { caseId: 'eng/C/low', family: 'C', rateRps: 5, warmupMs: 5000, measurementMs: 30000, drainMs: 5000 },
  { caseId: 'eng/V/low', family: 'V', rateRps: 5, warmupMs: 5000, measurementMs: 30000, drainMs: 5000 },
  { caseId: 'eng/V/stress', family: 'V', rateRps: 32, warmupMs: 5000, measurementMs: 30000, drainMs: 5000 },
  { caseId: 'eng/V/deadline', family: 'V', rateRps: 60, warmupMs: 2000, measurementMs: 15000, drainMs: 5000 },
]);

export const ENG_CASE_ORDER = freeze(ENG_CASES.map(c => c.caseId));
export const ENG_SEED_TABLE = freeze(Object.fromEntries(ENG_CASE_ORDER.map(id => [id, seedFor(id)])));
check(new Set(Object.values(ENG_SEED_TABLE)).size === ENG_CASE_ORDER.length, 'STREAM_COLLISION');

export function targetDuration(family, seed, id) {
  if (family === 'C') return 20;
  check(family === 'V', 'FAMILY');
  const sigma2 = Math.log(1 + .75 ** 2);
  for (let reject = 0; reject < 100; reject++) {
    const u = uniform(seed, 'service', id, 2 * reject);
    const v = uniform(seed, 'service', id, 2 * reject + 1);
    const x = Math.exp(Math.log(20) - sigma2 / 2 + Math.sqrt(sigma2) * Math.sqrt(-2 * Math.log(u)) * Math.sin(2 * Math.PI * v));
    if (x >= 1 && x <= 200) return x;
  }
  throw new Error('TARGET_REJECTION_BUDGET');
}

export function makeEngPlan(caseId) {
  const spec = ENG_CASES.find(c => c.caseId === caseId);
  check(Boolean(spec), 'UNREGISTERED_ENG_CASE');
  const body = {
    version: VERSION,
    caseId: spec.caseId,
    phase: 'engineering',
    family: spec.family,
    streamSeed: ENG_SEED_TABLE[spec.caseId],
    rateRps: spec.rateRps,
    warmupMs: spec.warmupMs,
    measurementMs: spec.measurementMs,
    drainMs: spec.drainMs,
    deadlineMs: 2000,
    waitingCapacity: 100,
    arrivals: [],
  };
  let at = 0;
  for (let i = 0; ; i++) {
    at += -Math.log1p(-uniform(body.streamSeed, 'arrival', i)) * 1000 / body.rateRps;
    if (at >= body.warmupMs + body.measurementMs) break;
    check(i < RULES.maxRoots, 'ARRIVAL_ROOT_BUDGET');
    body.arrivals.push({
      id: i,
      scheduledMs: at,
      targetMs: targetDuration(spec.family, body.streamSeed, i),
      stubTargetMs: 5,
    });
  }
  return validateEngPlan({ ...body, planHash: hash(body) });
}

export function verifyGeneratedEngPlan(value) {
  const p = validateEngPlan(value);
  const expected = makeEngPlan(p.caseId);
  check(expected.planHash === p.planHash, 'PLAN_STREAM_CHANGED');
  return p;
}
