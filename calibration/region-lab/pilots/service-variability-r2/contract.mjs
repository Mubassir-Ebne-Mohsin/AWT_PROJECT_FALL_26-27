import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

// Only Zod is loaded; no application bootstrap, dotenv, provider or service imports.
const require = createRequire(new URL('../../../../nest-boilerplate/nest-boilerplate/package.json', import.meta.url));
export const { z } = require('zod');
export function check(ok, code) { if (!ok) throw new Error(code); }
export function freeze(value) { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; }
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
export const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
export const VERSION = 'RL-SV-P1-R2-OFFLINE-1';
export const RULES = freeze({
  maxRoots: 20000, maxEvents: 160000, maxRowBytes: 2048, maxRawBytes: 32 * 1024 * 1024,
  maxMonitorSamples: 2000, monitorIntervalMs: 500, monitorMaxGapMs: 1000,
  minAvailableBeforeMiB: 2048, minAvailableDuringMiB: 1536, minCpus: 4,
  generatorP99Ms: 5, generatorMaxMs: 50, minSuccesses: 1000,
  maxInputBytes: 90 * 1024, maxEngineEvents: 2000000, maxEngineWallMs: 45000,
  maxEngineBytes: 256 * 1024 * 1024, maxResultBytes: 2 * 1024 * 1024,
  throughputRelative: .10, p50Relative: .15, p50AbsoluteMs: 1,
  p95Relative: .20, p95AbsoluteMs: 2, errorRelative: .20, errorAbsolute: .01,
  improvementRelative: .20, materialGapFloor: .05,
});
const ms = z.number().finite().min(0).max(1000000);
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const rootSchema = z.strictObject({
  id: z.number().int().min(0).max(RULES.maxRoots - 1), scheduledMs: ms,
  targetMs: z.number().finite().min(1).max(200), stubTargetMs: z.number().finite().min(1).max(200),
  dispatchMs: ms.nullable(), serviceStartMs: ms.nullable(), serviceEndMs: ms.nullable(),
  stubStartMs: ms.nullable(), stubEndMs: ms.nullable(), appReleaseMs: ms.nullable(),
  terminalMs: ms.nullable(), outcome: z.enum(['SUCCESS', 'DEADLINE', 'QUEUE_FULL', 'UNSENT', 'UNRESOLVED']),
});
export const planSchema = z.strictObject({
  version: z.literal(VERSION), cellId: z.string().regex(/^(fit\/[CV]|heldout\/[CV]\/(0\.20|0\.50|0\.80)\/[123])$/),
  phase: z.enum(['fit', 'heldout']), family: z.enum(['C', 'V']), streamSeed: z.number().int().min(0).max(4294967295),
  rho: z.number().finite().min(0).max(.8).nullable(), rateRps: z.number().finite().positive().max(80),
  warmupMs: z.literal(20000), measurementMs: z.number().int().min(150000).max(450000),
  drainMs: z.literal(5000), deadlineMs: z.literal(2000), waitingCapacity: z.literal(100),
  fitHash: digestSchema.nullable(),
  arrivals: z.array(z.strictObject({ id: z.number().int().nonnegative(), scheduledMs: ms, targetMs: z.number().finite().min(1).max(200), stubTargetMs: z.number().finite().min(1).max(200) })).max(RULES.maxRoots),
  planHash: digestSchema,
});
export function validatePlan(value) {
  const p = planSchema.parse(value), { planHash, ...body } = p;
  check(hash(body) === planHash, 'PLAN_HASH');
  check(p.cellId.startsWith(`${p.phase}/${p.family}`), 'PLAN_ID');
  check(p.phase === 'fit' ? p.measurementMs === 240000 && p.rho === null && p.fitHash === null && p.rateRps === 5 : p.fitHash !== null && p.rho !== null && p.cellId.split('/')[2] === p.rho.toFixed(2), 'PLAN_PHASE');
  check(p.arrivals.length > 0 && p.arrivals.every((r, i) => r.id === i && r.scheduledMs < p.warmupMs + p.measurementMs && (i === 0 || r.scheduledMs > p.arrivals[i - 1].scheduledMs)), 'PLAN_ROOTS');
  check(p.family !== 'C' || p.arrivals.every(r => r.targetMs === 20), 'CONSTANT_TARGET');
  return freeze(p);
}
export const monitorSchema = z.strictObject({ atMs: ms, availableMiB: z.number().finite().nonnegative(), descendants: z.number().int().nonnegative().max(32) });
export const fitSchema = z.strictObject({ version: z.literal(VERSION), phase: z.literal('fit'), family: z.enum(['C', 'V']), sourcePlanHash: digestSchema, sourceCaptureHash: digestSchema, samplesHash: digestSchema, stubSamplesHash: digestSchema, sampleCount: z.number().int().min(1000).max(RULES.maxRoots), meanMs: z.number().finite().min(10).max(40), sdMs: z.number().finite().nonnegative().max(80), cv: z.number().finite().min(0).max(2), stubMeanMs: z.number().finite().min(1).max(20), stubSdMs: z.number().finite().nonnegative().max(40), stubCv: z.number().finite().min(0).max(2), totalMeanMs: z.number().finite().min(11).max(60), observedHoldMeanMs: z.number().finite().positive().max(61), fitHash: digestSchema });
export function validateFit(value) {
  const fit = fitSchema.parse(value), { fitHash, ...body } = fit;
  check(hash(body) === fitHash && Math.abs(fit.cv - fit.sdMs / fit.meanMs) <= 1e-12, 'FIT_HASH_OR_UNITS');
  check(Math.abs(fit.stubCv - fit.stubSdMs / fit.stubMeanMs) <= 1e-12 && Math.abs(fit.totalMeanMs - fit.meanMs - fit.stubMeanMs) <= 1e-9, 'STUB_FIT_UNITS');
  check(Math.abs(fit.observedHoldMeanMs - fit.totalMeanMs) <= Math.max(.5, .02 * fit.totalMeanMs), 'UNMODELED_HOLD_OVERHEAD');
  check(fit.family !== 'V' || fit.cv >= .25, 'VARIABLE_FIT_CV');
  return freeze(fit);
}
export function percentile(values, fraction) {
  check(values.length > 0 && fraction > 0 && fraction <= 1 && values.every(v => Number.isFinite(v) && v >= 0), 'QUANTILE_INPUT');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}
export function identityFields(plan) { return { version: VERSION, planHash: plan.planHash, phase: plan.phase, family: plan.family, cellId: plan.cellId }; }
