// Isolated synthetic reference, not a fitted model or a production engine entry.
// Every input job is already admitted; deadlines do not cancel resource work.
export const SYNTHETIC_CLOCK = 'm4-synthetic-monotonic-ms';
const MAX_TIME = 1e9;
const boundaries = ['enqueuedMs', 'reservedMs', 'processingStartMs',
  'processingEndMs', 'completionReceivedMs', 'slotReleasedMs'];
const check = (ok, code) => { if (!ok) throw new Error(`M4_OCCUPANCY_${code}`); };
const finiteTime = n => Number.isFinite(n) && n >= 0 && n <= MAX_TIME;
const identity = s => typeof s === 'string' && s.length > 0 && s.length <= 128;
const same = (a, b) => Math.abs(a - b) <= 1e-6;

export function accountOccupancySpan(span) {
  check(span?.clockDomain === SYNTHETIC_CLOCK && span?.origin === 'synthetic', 'SYNTHETIC_ONLY');
  check(['jobId', 'resourceId', 'slotId'].every(k => identity(span[k])), 'IDENTITY');
  check(boundaries.every(k => finiteTime(span[k])), 'BOUNDARY');
  check(boundaries.every((k, i) => i === 0 || span[k] >= span[boundaries[i - 1]]), 'ORDER');
  const [enqueued, reserved, start, end, received, released] = boundaries.map(k => span[k]);
  const processingMs = end - start;
  const dispatchMs = start - reserved;
  const completionMessagingMs = received - end;
  const releaseTailMs = released - received;
  const occupiedMs = released - reserved;
  check(same(dispatchMs + processingMs + completionMessagingMs + releaseTailMs, occupiedMs), 'PARTITION');
  return { queueWaitMs: reserved - enqueued, occupiedMs, processingMs,
    dispatchMs, completionMessagingMs, releaseTailMs };
}

export function verifyOccupancyTrace(spans) {
  check(Array.isArray(spans) && spans.length <= 10000, 'TRACE_BUDGET');
  const jobs = new Set(), slots = new Map();
  for (const span of spans) {
    accountOccupancySpan(span);
    const job = JSON.stringify([span.resourceId, span.jobId]);
    check(!jobs.has(job), 'DUPLICATE_JOB'); jobs.add(job);
    const slot = JSON.stringify([span.resourceId, span.slotId]);
    const list = slots.get(slot) ?? []; list.push(span); slots.set(slot, list);
  }
  for (const list of slots.values()) {
    // Zero-width half-open spans cannot overlap, even inside another interval.
    const nonempty = list.filter(s => s.slotReleasedMs > s.reservedMs)
      .sort((a, b) => a.reservedMs - b.reservedMs);
    for (let i = 1; i < nonempty.length; i++)
      check(nonempty[i].reservedMs >= nonempty[i - 1].slotReleasedMs, 'SLOT_OVERLAP');
  }
  return { valid: true, jobs: spans.length, slots: slots.size };
}

function duration(value, name) {
  check(Number.isFinite(value) && value >= 0 && value <= 60000, `DURATION_${name}`);
  return value;
}

/** Shared FIFO pool, stable input order for simultaneous enqueues, lowest slot
 * index when several slots are free; otherwise earliest release then index.
 * No queue capacity, routing, cancellation, empirical sampling, or OS timing is
 * modeled. Only a bounded, fully drained synthetic admitted-work trace. */
export function simulateOccupiedPool({ slots, jobs, resourceId = 'synthetic-worker' }) {
  check(Number.isSafeInteger(slots) && slots >= 1 && slots <= 64, 'SLOTS');
  check(identity(resourceId), 'RESOURCE');
  check(Array.isArray(jobs) && jobs.length <= 10000, 'JOBS_BUDGET');
  const freeAt = Array(slots).fill(0), ids = new Set(), spans = [], records = [];
  let previousEnqueue = -1;
  for (const job of jobs) {
    check(job && identity(job.id) && !ids.has(job.id), 'JOB_ID'); ids.add(job.id);
    check(finiteTime(job.scheduledMs) && finiteTime(job.enqueuedMs) &&
      job.scheduledMs <= job.enqueuedMs && job.enqueuedMs >= previousEnqueue, 'ARRIVAL_ORDER');
    previousEnqueue = job.enqueuedMs;
    check(Number.isFinite(job.deadlineMs) && job.deadlineMs > 0 && job.deadlineMs <= 60000, 'DEADLINE');
    check(job.workOutcome === 'success' || job.workOutcome === 'error', 'WORK_OUTCOME');
    check(job.downstreamMode === 'release-before-call' || job.downstreamMode === 'hold-through-call', 'DOWNSTREAM_MODE');
    const phases = Object.fromEntries(['dispatchMs', 'processingMs', 'completionMessagingMs',
      'releaseBookkeepingMs', 'downstreamMs', 'returnMs'].map(k => [k, duration(job[k], k)]));
    let slot = freeAt.findIndex(t => t <= job.enqueuedMs);
    if (slot < 0) slot = freeAt.reduce((best, t, i) => t < freeAt[best] ? i : best, 0);
    const reservedMs = Math.max(job.enqueuedMs, freeAt[slot]);
    const processingStartMs = reservedMs + phases.dispatchMs;
    const processingEndMs = processingStartMs + phases.processingMs;
    const completionReceivedMs = processingEndMs + phases.completionMessagingMs;
    const downstreamMs = job.workOutcome === 'success' ? phases.downstreamMs : 0;
    const heldDownstreamMs = job.downstreamMode === 'hold-through-call' ? downstreamMs : 0;
    const slotReleasedMs = completionReceivedMs + heldDownstreamMs + phases.releaseBookkeepingMs;
    const downstreamStartMs = job.downstreamMode === 'hold-through-call' ? completionReceivedMs : slotReleasedMs;
    const downstreamEndMs = downstreamStartMs + downstreamMs;
    const responseReadyMs = Math.max(slotReleasedMs, downstreamEndMs) + phases.returnMs;
    const deadlineAtMs = job.scheduledMs + job.deadlineMs;
    check([responseReadyMs, deadlineAtMs].every(finiteTime), 'TIME_BUDGET');
    const span = { origin: 'synthetic', clockDomain: SYNTHETIC_CLOCK,
      jobId: job.id, resourceId, slotId: `slot-${slot}`, enqueuedMs: job.enqueuedMs,
      reservedMs, processingStartMs, processingEndMs, completionReceivedMs, slotReleasedMs };
    const accounting = accountOccupancySpan(span);
    check(same(accounting.occupiedMs, phases.dispatchMs + phases.processingMs +
      phases.completionMessagingMs + heldDownstreamMs + phases.releaseBookkeepingMs), 'DEMAND_ONCE');
    freeAt[slot] = slotReleasedMs;
    spans.push({ ...span, ...accounting, downstreamMode: job.downstreamMode,
      downstreamStartMs, downstreamEndMs, downstreamExecuted: job.workOutcome === 'success',
      releaseBookkeepingMs: phases.releaseBookkeepingMs, heldDownstreamMs });
    // Tie rule is explicit: the immutable deadline wins exact equality.
    const beforeDeadline = responseReadyMs < deadlineAtMs;
    records.push({ id: job.id, scheduledMs: job.scheduledMs, deadlineAtMs,
      completedMs: beforeDeadline ? responseReadyMs : deadlineAtMs,
      status: beforeDeadline ? job.workOutcome : 'timeout',
      responseReadyMs, resourceCompletedMs: slotReleasedMs, workOutcome: job.workOutcome });
  }
  verifyOccupancyTrace(spans);
  return { format: 'stressforge-m4-synthetic-occupancy-v1', origin: 'synthetic',
    spans, records, drainedAtMs: Math.max(0, ...freeAt, ...records.map(r => r.responseReadyMs)),
    limitations: ['Already-admitted work only; no finite admission queue or overload model',
      'Explicit synthetic comparable clock; no empirical/production evidence or fitted distributions',
      'Fully drained deterministic trace; not a physical watchdog/drain implementation'] };
}
