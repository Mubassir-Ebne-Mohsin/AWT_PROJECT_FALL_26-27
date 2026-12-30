import { RULES, ENG_BOUNDS, check, validateEngPlan } from './eng-contract.mjs';

// Minimal independent two-stage FIFO reference worker (R2 semantics).
// Does NOT import production transitions, RNG, database, Redis, Docker, or HTTP.
// The stdio entry path at the bottom only activates when directly invoked as main.
export function createWorkerCore(planValue, { now, schedule }) {
  const plan = validateEngPlan(planValue);
  const rows = plan.arrivals.map(r => ({
    ...r,
    dispatchMs: null, serviceStartMs: null, serviceEndMs: null,
    stubStartMs: null, stubEndMs: null, appReleaseMs: null,
    terminalMs: null, outcome: 'UNSENT',
  }));
  const appState = rows.map(() => 'new');
  const stubState = rows.map(() => 'new');
  let appBusy = null;
  let stubBusy = null;
  let appWaiting = [];
  let stubWaiting = [];
  let lastNow = -1;
  let wakeups = 0;
  let events = 0;
  let stopped = false;

  const time = () => {
    const t = now();
    check(Number.isFinite(t) && t >= lastNow, 'CLOCK_REGRESSION');
    lastNow = t;
    return t;
  };

  function at(due, priority, fn) {
    check(++events <= RULES.maxEvents, 'REFERENCE_EVENT_BUDGET');
    schedule(due, priority, () => {
      if (stopped) return;
      const t = time();
      if (t < due) {
        check(++wakeups <= ENG_BOUNDS.maxEarlyWakeups, 'EARLY_WAKEUP_BUDGET');
        at(due, priority, fn);
        return;
      }
      fn(t);
    });
  }

  function terminal(r, outcome, t) {
    if (r.terminalMs === null) {
      r.terminalMs = t;
      r.outcome = outcome;
    }
  }

  function releaseApp(r, t) {
    if (appState[r.id] === 'done') return;
    check(appBusy === r, 'APP_SLOT_LEAK');
    appState[r.id] = 'done';
    r.appReleaseMs = t;
    appBusy = null;
    pumpApp(t);
  }

  function pumpApp(t) {
    while (!appBusy && appWaiting.length) {
      const r = appWaiting.shift();
      if (r.terminalMs !== null || appState[r.id] !== 'queued') continue;
      if (t >= r.scheduledMs + plan.deadlineMs) {
        terminal(r, 'DEADLINE', t);
        appState[r.id] = 'done';
      } else {
        startApp(r, t);
      }
    }
  }

  function pumpStub(t) {
    while (!stubBusy && stubWaiting.length) {
      const r = stubWaiting.shift();
      if (r.terminalMs !== null || stubState[r.id] !== 'queued') continue;
      if (t >= r.scheduledMs + plan.deadlineMs) {
        terminal(r, 'DEADLINE', t);
        stubState[r.id] = 'done';
        releaseApp(r, t);
      } else {
        startStub(r, t);
      }
    }
  }

  function startStub(r, t) {
    check(stubBusy === null, 'STUB_SLOT_CONSERVATION');
    stubBusy = r;
    stubState[r.id] = 'processing';
    r.stubStartMs = t;
    at(t + r.stubTargetMs, 1, finishedAt => {
      check(stubBusy === r, 'STUB_SLOT_LEAK');
      r.stubEndMs = finishedAt;
      stubState[r.id] = 'done';
      stubBusy = null;
      if (r.terminalMs === null) terminal(r, 'SUCCESS', finishedAt);
      releaseApp(r, finishedAt);
      pumpStub(finishedAt);
    });
  }

  function startApp(r, t) {
    check(appBusy === null, 'APP_SLOT_CONSERVATION');
    appBusy = r;
    appState[r.id] = 'processing';
    r.serviceStartMs = t;
    at(t + r.targetMs, 1, finishedAt => {
      r.serviceEndMs = finishedAt;
      if (r.terminalMs !== null) {
        releaseApp(r, finishedAt);
        return;
      }
      appState[r.id] = 'children';
      if (!stubBusy) {
        startStub(r, finishedAt);
      } else {
        check(stubWaiting.length < plan.waitingCapacity, 'STUB_QUEUE_CAPACITY');
        stubState[r.id] = 'queued';
        stubWaiting.push(r);
      }
    });
  }

  function offer(r) {
    const t = time();
    check(r.dispatchMs === null && t >= r.scheduledMs, 'DUPLICATE_OR_EARLY_DISPATCH');
    r.dispatchMs = t;
    r.outcome = 'UNRESOLVED';
    if (t >= r.scheduledMs + plan.deadlineMs) {
      terminal(r, 'DEADLINE', t);
      appState[r.id] = 'done';
      return;
    }
    if (!appBusy) {
      startApp(r, t);
    } else {
      appWaiting = appWaiting.filter(x => x.terminalMs === null);
      if (appWaiting.length >= plan.waitingCapacity) {
        terminal(r, 'QUEUE_FULL', t);
        appState[r.id] = 'done';
        return;
      }
      appState[r.id] = 'queued';
      appWaiting.push(r);
    }
    at(r.scheduledMs + plan.deadlineMs, 0, deadlineAt => {
      terminal(r, 'DEADLINE', deadlineAt);
      if (appState[r.id] === 'queued') {
        appState[r.id] = 'done';
        appWaiting = appWaiting.filter(x => x !== r);
      } else if (appState[r.id] === 'children') {
        if (stubState[r.id] === 'queued') {
          stubState[r.id] = 'done';
          stubWaiting = stubWaiting.filter(x => x !== r);
        }
        releaseApp(r, deadlineAt);
      }
      // Processing app or stub retains its own slot until completion.
    });
  }

  for (const r of rows) at(r.scheduledMs, 3, () => offer(r));

  return Object.freeze({
    stop() {
      check(time() >= plan.warmupMs + plan.measurementMs + plan.drainMs, 'EARLY_CAPTURE_STOP');
      stopped = true;
      return {
        rows,
        remainingBusy: appBusy !== null || stubBusy !== null,
        remainingQueued: appWaiting.length + stubWaiting.length,
        earlyWakeups: wakeups,
        eventsScheduled: events,
      };
    },
  });
}

export function replaySyntheticEng(plan, { dispatchLagMs = 0 } = {}) {
  check(Number.isFinite(dispatchLagMs) && dispatchLagMs >= 0 && dispatchLagMs <= 100, 'LAG_ARGUMENT');
  let clock = 0;
  let sequence = 0;
  const heap = [];
  const less = (a, b) => a.at < b.at || (a.at === b.at && (a.priority < b.priority || (a.priority === b.priority && a.order < b.order)));
  const push = e => {
    heap.push(e);
    for (let i = heap.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (!less(heap[i], heap[p])) break;
      [heap[i], heap[p]] = [heap[p], heap[i]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0;;) {
        let j = i;
        const l = 2 * i + 1;
        const r = l + 1;
        if (l < heap.length && less(heap[l], heap[j])) j = l;
        if (r < heap.length && less(heap[r], heap[j])) j = r;
        if (j === i) break;
        [heap[i], heap[j]] = [heap[j], heap[i]];
        i = j;
      }
    }
    return top;
  };
  const core = createWorkerCore(plan, {
    now: () => clock,
    schedule(at, priority, fn) {
      check(heap.length < RULES.maxEvents, 'PENDING_EVENT_BUDGET');
      push({ at: at + (priority === 3 ? dispatchLagMs : 0), priority, order: sequence++, fn });
    },
  });
  const cutoff = plan.warmupMs + plan.measurementMs + plan.drainMs;
  while (heap.length && heap[0].at <= cutoff) {
    const e = pop();
    clock = e.at;
    e.fn();
  }
  clock = cutoff;
  return { ...core.stop(), captureMode: 'SYNTHETIC', physicalExecuted: false };
}

export function buildHandshakeReply(childOriginNs, childHandshakeNs, msg) {
  return {
    type: 'handshake_ack',
    parentOriginNs: String(msg.parentOriginNs),
    handshakeStartParentNs: String(msg.handshakeStartParentNs),
    childOriginNs: childOriginNs.toString(),
    childHandshakeNs: childHandshakeNs.toString(),
  };
}
