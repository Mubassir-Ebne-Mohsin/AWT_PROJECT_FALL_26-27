// Stage 5A confirmatory physical capture worker.
// Implements the exact two-stage app + synchronous stub FIFO reference state machine
// from calibration/region-lab/pilots/service-variability-r2/reference.mjs behind
// confirmatory plan validation (RL-SV-CONFIRMATORY-R1, fit/C|V/1..4 & heldout/C|V/rho/1..3).
// Do NOT call r2/reference.mjs createReference directly: it invokes r2/validatePlan which
// rejects RL-SV-CONFIRMATORY-R1 plans and segmented fit cell IDs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RULES, check, digestSchema, freeze, hash, z } from '../../../calibration/region-lab/pilots/service-variability-r2/contract.mjs';
import { buildHandshakeReply } from '../../../calibration/region-lab/pilots/service-variability-r3-eng/fixture-worker.mjs';

export const CONFIRMATORY_VERSION = 'RL-SV-CONFIRMATORY-R1';
// Slightly larger than Windows' default ~15.6 ms timer tick so coarse sleeps
// wake up early and the final sub-quantum wait finishes on monotonic hrtime.
export const DEFAULT_PHYSICAL_SPIN_WINDOW_MS = 18;

const CONFIRMATORY_CELL_ID_RE = /^(fit\/[CV]\/[1-4]|heldout\/[CV]\/(0\.20|0\.50|0\.80)\/[1-3])$/;
const HEX64_RE = /^[a-f0-9]{64}$/;
const msSchema = z.number().finite().min(0).max(1000000);

export const confirmatoryPlanSchema = z.strictObject({
  version: z.literal(CONFIRMATORY_VERSION),
  cellId: z.string().regex(CONFIRMATORY_CELL_ID_RE),
  phase: z.enum(['fit', 'heldout']),
  family: z.enum(['C', 'V']),
  streamSeed: z.number().int().min(0).max(4294967295),
  rho: z.number().finite().min(0).max(0.8).nullable(),
  rateRps: z.number().finite().positive().max(80),
  warmupMs: z.literal(20000),
  measurementMs: z.number().int().min(150000).max(450000),
  drainMs: z.literal(5000),
  deadlineMs: z.literal(2000),
  waitingCapacity: z.literal(100),
  fitHash: digestSchema.nullable(),
  arrivals: z.array(
    z.strictObject({
      id: z.number().int().nonnegative(),
      scheduledMs: msSchema,
      targetMs: z.number().finite().min(1).max(200),
      stubTargetMs: z.number().finite().min(1).max(200),
    })
  ).max(RULES.maxRoots),
  planHash: digestSchema,
});

/**
 * Parses worker input JSON, tolerating an optional leading UTF-8 BOM (\uFEFF)
 * as defense-in-depth alongside UTF-8-without-BOM writing in the PS5.1 host helper.
 */
export function parseWorkerInputText(text) {
  check(typeof text === 'string' && text.length > 0, 'WORKER_INPUT_EMPTY');
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

/**
 * Validates a confirmatory capture plan produced by r1.4/planner.mjs generateConfirmatoryCapturePlan.
 * Rejects legacy R2 plans, invalid cell IDs, mismatched phase durations, broken hashes, or unsorted roots.
 */
export function validateConfirmatoryCapturePlan(planValue) {
  const p = confirmatoryPlanSchema.parse(planValue);
  const { planHash, ...body } = p;
  check(hash(body) === planHash, 'PLAN_HASH');
  check(p.cellId.startsWith(`${p.phase}/${p.family}/`), 'PLAN_ID');
  if (p.phase === 'fit') {
    check(
      p.measurementMs === 240000 && p.rho === null && p.fitHash === null && p.rateRps === 5,
      'PLAN_PHASE'
    );
  } else {
    const expectedMeasMs = p.family === 'C' ? 189000 : 190000;
    const cellParts = p.cellId.split('/');
    check(
      p.fitHash !== null &&
        p.rho !== null &&
        p.measurementMs === expectedMeasMs &&
        cellParts[2] === p.rho.toFixed(2),
      'PLAN_PHASE'
    );
  }
  check(
    p.arrivals.length > 0 &&
      p.arrivals.every(
        (r, i) =>
          r.id === i &&
          r.scheduledMs < p.warmupMs + p.measurementMs &&
          (i === 0 || r.scheduledMs > p.arrivals[i - 1].scheduledMs)
      ),
    'PLAN_ROOTS'
  );
  check(p.family !== 'C' || p.arrivals.every(r => r.targetMs === 20), 'CONSTANT_TARGET');
  return freeze(p);
}

/**
 * Independent two-stage reference: app holds its slot through a synchronous stub.
 * Identical state machine to calibration/region-lab/pilots/service-variability-r2/reference.mjs
 * behind confirmatory plan validation.
 */
export function createConfirmatoryReference(planValue, { now, schedule }) {
  const plan = validateConfirmatoryCapturePlan(planValue);
  const rows = plan.arrivals.map(r => ({
    ...r,
    dispatchMs: null,
    serviceStartMs: null,
    serviceEndMs: null,
    stubStartMs: null,
    stubEndMs: null,
    appReleaseMs: null,
    terminalMs: null,
    outcome: 'UNSENT',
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
        check(++wakeups <= 1000, 'EARLY_WAKEUP_BUDGET');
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
      if (!stubBusy) startStub(r, finishedAt);
      else {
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
    if (!appBusy) startApp(r, t);
    else {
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
      // App processing or stub processing retains its own slot until completion.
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

/**
 * Runs a single confirmatory capture inside the current Node process using an
 * absolute-deadline monotonic min-heap with optional hybrid high-resolution
 * waiting (coarse setTimeout up to target - spinWindowMs, then tight monotonic
 * hrtime wait for the final sub-quantum window).
 */
export async function runConfirmatoryPhysicalWorkerInProcess(
  payload,
  {
    nowNs = () => process.hrtime.bigint(),
    setTimeoutImpl = (fn, ms) => setTimeout(fn, ms),
    clearTimeoutImpl = id => clearTimeout(id),
    onLine = line => process.stdout.write(line + '\n'),
    captureMode = 'PHYSICAL',
    physicalExecuted = true,
    spinWindowMs = 0,
  } = {}
) {
  check(payload && typeof payload === 'object' && !Array.isArray(payload), 'WORKER_PAYLOAD_REQUIRED');
  check(typeof spinWindowMs === 'number' && Number.isFinite(spinWindowMs) && spinWindowMs >= 0 && spinWindowMs <= 50, 'SPIN_WINDOW_INVALID');
  const plan = validateConfirmatoryCapturePlan(payload.plan);
  check(payload.handshake && typeof payload.handshake === 'object' && !Array.isArray(payload.handshake), 'WORKER_HANDSHAKE_REQUIRED');
  check(
    payload.handshake.parentOriginNs !== undefined && payload.handshake.handshakeStartParentNs !== undefined,
    'WORKER_HANDSHAKE_FIELDS_REQUIRED'
  );
  if (captureMode === 'PHYSICAL') {
    check(
      typeof payload.physicalEvidenceToken === 'string' && HEX64_RE.test(payload.physicalEvidenceToken),
      'PHYSICAL_TOKEN_INVALID'
    );
  }

  const childOriginNs = nowNs();
  const childHandshakeNs = nowNs();
  const hsReply = buildHandshakeReply(childOriginNs, childHandshakeNs, payload.handshake);
  onLine(JSON.stringify(hsReply));

  const cutoffMs = plan.warmupMs + plan.measurementMs + plan.drainMs;
  const t0Ns = childOriginNs;
  const nowMs = () => Number(nowNs() - t0Ns) / 1e6;

  let sequence = 0;
  const heap = [];
  const less = (a, b) =>
    a.at < b.at || (a.at === b.at && (a.priority < b.priority || (a.priority === b.priority && a.order < b.order)));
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

  const core = createConfirmatoryReference(plan, {
    now: nowMs,
    schedule(at, priority, fn) {
      check(heap.length < RULES.maxEvents, 'PENDING_EVENT_BUDGET');
      push({ at, priority, order: sequence++, fn });
    },
  });

  await new Promise((resolve, reject) => {
    let timer = null;
    let done = false;
    let inStep = false;
    let wakePending = false;

    function finish(err) {
      if (done) return;
      done = true;
      if (timer !== null) {
        clearTimeoutImpl(timer);
        timer = null;
      }
      if (err) reject(err);
      else resolve();
    }

    function scheduleNext(sleepMs) {
      let firedSync = false;
      const onTimer = () => {
        timer = null;
        if (done) return;
        if (inStep) {
          firedSync = true;
          wakePending = true;
          return;
        }
        step();
      };
      const id = setTimeoutImpl(onTimer, sleepMs);
      if (!firedSync && !done) {
        timer = id;
      }
    }

    function waitFor(targetAt) {
      const cur = nowMs();
      const remaining = targetAt - cur;
      if (remaining <= 0) return true;
      if (spinWindowMs > 0 && remaining <= spinWindowMs) {
        while (nowMs() < targetAt) {
          /* monotonic sub-quantum wait */
        }
        return true;
      }
      const sleepMs =
        spinWindowMs > 0
          ? Math.max(1, Math.floor(remaining - spinWindowMs))
          : Math.max(0, Math.ceil(remaining));
      scheduleNext(sleepMs);
      return false;
    }

    function step() {
      if (done || inStep) return;
      inStep = true;
      try {
        do {
          wakePending = false;
          while (heap.length && heap[0].at <= cutoffMs) {
            if (!waitFor(heap[0].at)) {
              if (wakePending) break;
              return;
            }
            const cur = nowMs();
            // Fire highest-priority due event first (0=deadline, 1=completion, 3=arrival).
            const due = [];
            while (heap.length && heap[0].at <= cur && heap[0].at <= cutoffMs) {
              due.push(pop());
            }
            due.sort((a, b) => a.priority - b.priority || a.at - b.at || a.order - b.order);
            const next = due.shift();
            for (const rem of due) push(rem);
            next.fn();
          }
          if (wakePending) continue;
          if (!waitFor(cutoffMs)) {
            if (wakePending) continue;
            return;
          }
          finish(null);
          return;
        } while (wakePending && !done);
      } catch (err) {
        finish(err);
      } finally {
        inStep = false;
      }
    }

    step();
  });

  const stopped = core.stop();
  const captureLine = {
    type: 'capture',
    version: CONFIRMATORY_VERSION,
    cellId: plan.cellId,
    phase: plan.phase,
    family: plan.family,
    planHash: plan.planHash,
    captureMode,
    physicalExecuted,
    ...(captureMode === 'PHYSICAL' && payload.physicalEvidenceToken
      ? { physicalEvidenceToken: payload.physicalEvidenceToken }
      : {}),
    ...stopped,
  };
  onLine(JSON.stringify(captureLine));
  return { handshakeAck: hsReply, capture: captureLine };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  check(process.argv.length === 3, 'WORKER_PLAN_ARG_REQUIRED');
  const payload = parseWorkerInputText(fs.readFileSync(process.argv[2], 'utf8'));
  runConfirmatoryPhysicalWorkerInProcess(payload, { spinWindowMs: DEFAULT_PHYSICAL_SPIN_WINDOW_MS })
    .then(() => process.exit(0))
    .catch(err => {
      process.stderr.write(String(err?.message ?? err) + '\n');
      process.exit(1);
    });
}
