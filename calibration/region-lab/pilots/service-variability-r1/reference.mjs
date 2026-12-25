import { RULES, check, validatePlan } from './contract.mjs';

// Pure, independent single-slot reference. Clock/scheduler must be injected;
// this module never binds timers, starts processes or claims physical collection.
export function createReference(planValue, { now, schedule }) {
  const plan = validatePlan(planValue), rows = plan.arrivals.map(r => ({ ...r, dispatchMs: null, serviceStartMs: null, serviceEndMs: null, terminalMs: null, outcome: 'UNSENT' }));
  let busy = null, waiting = [], lastNow = -1, wakeups = 0, events = 0, stopped = false;
  const time = () => { const t = now(); check(Number.isFinite(t) && t >= lastNow, 'CLOCK_REGRESSION'); lastNow = t; return t; };
  const end = plan.warmupMs + plan.measurementMs + plan.drainMs;
  function at(due, priority, fn) {
    check(++events <= RULES.maxEvents, 'REFERENCE_EVENT_BUDGET');
    schedule(due, priority, () => {
      if (stopped) return;
      const current = time();
      if (current < due) { check(++wakeups <= 1000, 'EARLY_WAKEUP_BUDGET'); at(due, priority, fn); return; }
      fn(current);
    });
  }
  function terminal(row, outcome, t) {
    if (row.terminalMs !== null) return;
    row.terminalMs = t; row.outcome = outcome;
  }
  function start(row, t) {
    check(busy === null, 'SLOT_CONSERVATION'); busy = row;
    row.serviceStartMs = t;
    at(t + row.targetMs, 1, finishedAt => {
      row.serviceEndMs = finishedAt;
      check(busy === row, 'SLOT_LEAK'); busy = null;
      if (row.terminalMs === null) terminal(row, 'SUCCESS', finishedAt);
      while (waiting.length && busy === null) {
        const next = waiting.shift();
        if (next.terminalMs !== null) continue;
        if (finishedAt >= next.scheduledMs + plan.deadlineMs) terminal(next, 'DEADLINE', finishedAt);
        else start(next, finishedAt);
      }
    });
  }
  function offer(id) {
    const row = rows[id], t = time();
    check(row && row.dispatchMs === null && t >= row.scheduledMs, 'DUPLICATE_OR_EARLY_DISPATCH');
    row.dispatchMs = t; row.outcome = 'UNRESOLVED';
    if (t >= row.scheduledMs + plan.deadlineMs) { terminal(row, 'DEADLINE', t); return; }
    if (busy === null) start(row, t);
    else {
      waiting = waiting.filter(r => r.terminalMs === null);
      if (waiting.length >= plan.waitingCapacity) { terminal(row, 'QUEUE_FULL', t); return; }
      waiting.push(row);
    }
    at(row.scheduledMs + plan.deadlineMs, 0, deadlineAt => {
      terminal(row, 'DEADLINE', deadlineAt);
      // V2 keeps processing work occupied after the root timeout; queued work is removed.
      waiting = waiting.filter(r => r !== row && r.terminalMs === null);
    });
  }
  for (const row of rows) at(row.scheduledMs, 3, () => offer(row.id));
  return Object.freeze({
    stop() { check(time() >= end, 'EARLY_CAPTURE_STOP'); stopped = true; return { rows, remainingBusy: busy !== null, remainingQueued: waiting.filter(r => r.terminalMs === null).length, earlyWakeups: wakeups, eventsScheduled: events }; },
  });
}

// Bounded virtual-clock runner for synthetic regressions only, not a physical driver.
export function replaySynthetic(plan, { dispatchLagMs = 0 } = {}) {
  check(Number.isFinite(dispatchLagMs) && dispatchLagMs >= 0 && dispatchLagMs <= 100, 'LAG_ARGUMENT');
  let clock = 0, sequence = 0; const heap = [];
  const less = (a,b) => a.at < b.at || a.at === b.at && (a.priority < b.priority || a.priority === b.priority && a.order < b.order);
  const push = e => { heap.push(e); for (let i=heap.length-1; i>0;) { const p=(i-1)>>1; if(!less(heap[i],heap[p]))break; [heap[i],heap[p]]=[heap[p],heap[i]]; i=p; } };
  const pop = () => { const top=heap[0], last=heap.pop(); if(heap.length){heap[0]=last;for(let i=0;;){let j=i,l=2*i+1,r=l+1;if(l<heap.length&&less(heap[l],heap[j]))j=l;if(r<heap.length&&less(heap[r],heap[j]))j=r;if(j===i)break;[heap[i],heap[j]]=[heap[j],heap[i]];i=j;}}return top; };
  const reference = createReference(plan, { now: () => clock, schedule(at, priority, fn) { check(heap.length < RULES.maxEvents, 'PENDING_EVENT_BUDGET'); push({ at: at + (priority === 3 ? dispatchLagMs : 0), priority, order: sequence++, fn }); } });
  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  while (heap.length && heap[0].at <= cutoff) { const e = pop(); clock = e.at; e.fn(); }
  clock = cutoff;
  return { ...reference.stop(), captureMode: 'SYNTHETIC', physicalExecuted: false };
}
