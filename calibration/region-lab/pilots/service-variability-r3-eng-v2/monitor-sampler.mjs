import { RULES, ENG_BOUNDS, MONITOR_PHASES, check, freeze, engMonitorSchema } from '../service-variability-r3-eng/eng-contract.mjs';

// Concrete injectable 500 ms phased monitor sampler.
// Covers the full lifecycle: prelaunch -> handshake -> running -> persisting -> cleanup -> complete.
export function createPhasedMonitor({
  clock,
  sampleHost,
  setIntervalFn = (fn, ms) => setInterval(fn, ms),
  clearIntervalFn = id => clearInterval(id),
}) {
  check(clock && typeof clock.nowMs === 'function', 'MONITOR_CLOCK_REQUIRED');
  check(typeof sampleHost === 'function', 'MONITOR_HOST_SAMPLER_REQUIRED');

  const samples = [];
  let currentPhase = 'prelaunch';
  let timer = null;
  let stopped = false;
  let lastAtMs = -1;
  let clockOriginMs = null;

  async function recordNow(phaseOverride = null) {
    if (stopped) return null;
    const rawNow = clock.nowMs();
    if (clockOriginMs === null) clockOriginMs = rawNow;
    const atMs = rawNow - clockOriginMs;
    check(Number.isFinite(atMs) && atMs >= lastAtMs, 'CLOCK_REGRESSION');
    check(samples.length < RULES.maxMonitorSamples, 'MONITOR_BUDGET');
    const phase = phaseOverride ?? currentPhase;
    check(MONITOR_PHASES.includes(phase), 'MONITOR_PHASE_INVALID');
    const snap = await sampleHost(phase);
    const parsed = engMonitorSchema.parse({
      atMs,
      phase,
      availableMiB: snap.availableMiB,
      descendants: snap.descendants,
    });
    lastAtMs = atMs;
    samples.push(parsed);
    return parsed;
  }

  return Object.freeze({
    async start() {
      check(!timer && !stopped, 'MONITOR_ALREADY_STARTED');
      await recordNow('prelaunch');
      timer = setIntervalFn(() => {
        void recordNow().catch(() => { /* captured on stop/validation */ });
      }, RULES.monitorIntervalMs);
    },
    async setPhase(phase) {
      check(MONITOR_PHASES.includes(phase), 'MONITOR_PHASE_INVALID');
      currentPhase = phase;
      await recordNow(phase);
    },
    async tick() {
      return recordNow();
    },
    async stop() {
      if (timer) {
        clearIntervalFn(timer);
        timer = null;
      }
      if (!stopped) {
        await recordNow('complete');
        stopped = true;
      }
      return freeze(validateMonitorCoverage(samples));
    },
    getSamples() {
      return [...samples];
    },
  });
}

export function validateMonitorCoverage(samples) {
  const failures = [];
  if (!Array.isArray(samples) || samples.length === 0) {
    return { samples: [], failures: ['MONITOR_COVERAGE'], maxGapMs: null, missingPhases: [...MONITOR_PHASES] };
  }
  const seen = new Set(samples.map(s => s.phase));
  const missingPhases = MONITOR_PHASES.filter(ph => !seen.has(ph));
  let maxGapMs = 0;
  for (let i = 1; i < samples.length; i++) {
    const gap = samples[i].atMs - samples[i - 1].atMs;
    if (gap > maxGapMs) maxGapMs = gap;
  }
  if (missingPhases.length > 0 || samples[0].atMs !== 0 || maxGapMs > RULES.monitorMaxGapMs) {
    failures.push('MONITOR_COVERAGE');
  }
  if (samples[0].availableMiB < RULES.minAvailableBeforeMiB || samples.some(s => s.availableMiB < RULES.minAvailableDuringMiB)) {
    failures.push('RESOURCE_GATE');
  }
  if (samples.some(s => s.descendants > ENG_BOUNDS.maxDescendants)) {
    failures.push('DESCENDANT_LEAK');
  }
  return { samples: [...samples], failures, maxGapMs, missingPhases };
}
