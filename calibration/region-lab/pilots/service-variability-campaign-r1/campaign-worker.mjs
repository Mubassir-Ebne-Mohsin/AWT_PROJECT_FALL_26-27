import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RULES, check, validatePlan } from '../service-variability-r2/contract.mjs';
import { createReference } from '../service-variability-r2/reference.mjs';
import { buildHandshakeReply } from '../service-variability-r3-eng/fixture-worker.mjs';

export const CAMPAIGN_VERSION = 'RL-SV-P1-CAMPAIGN-1';
// Slightly larger than Windows' default ~15.6 ms timer tick so coarse sleeps
// wake up early and the final sub-quantum wait finishes on monotonic hrtime.
export const DEFAULT_PHYSICAL_SPIN_WINDOW_MS = 18;

/**
 * Parses worker input JSON, tolerating an optional leading UTF-8 BOM (\uFEFF)
 * as defense-in-depth alongside UTF-8-without-BOM writing in the PS5.1 harness.
 */
export function parseWorkerInputText(text) {
  check(typeof text === 'string' && text.length > 0, 'WORKER_INPUT_EMPTY');
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

/**
 * Runs a single R2 campaign cell inside the current Node process using an
 * absolute-deadline monotonic min-heap with optional hybrid high-resolution
 * waiting (coarse setTimeout up to target - spinWindowMs, then tight monotonic
 * hrtime wait for the final sub-quantum window).
 */
export async function runCampaignWorkerInProcess(
  payload,
  {
    nowNs = () => process.hrtime.bigint(),
    setTimeoutImpl = (fn, ms) => setTimeout(fn, ms),
    clearTimeoutImpl = (id) => clearTimeout(id),
    onLine = (line) => process.stdout.write(line + '\n'),
    captureMode = 'PHYSICAL',
    physicalExecuted = true,
    spinWindowMs = 0,
  } = {}
) {
  check(payload && typeof payload === 'object', 'WORKER_PAYLOAD_REQUIRED');
  check(Number.isFinite(spinWindowMs) && spinWindowMs >= 0 && spinWindowMs <= 50, 'SPIN_WINDOW_INVALID');
  const plan = validatePlan(payload.plan);
  check(payload.handshake && typeof payload.handshake === 'object', 'WORKER_HANDSHAKE_REQUIRED');
  if (captureMode === 'PHYSICAL') {
    check(
      typeof payload.physicalEvidenceToken === 'string' && /^[a-f0-9]{64}$/.test(payload.physicalEvidenceToken),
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
  const less = (a, b) => a.at < b.at || (a.at === b.at && (a.priority < b.priority || (a.priority === b.priority && a.order < b.order)));
  const push = (e) => {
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

  const core = createReference(plan, {
    now: nowMs,
    schedule(at, priority, fn) {
      check(heap.length < RULES.maxEvents, 'PENDING_EVENT_BUDGET');
      push({ at, priority, order: sequence++, fn });
    },
  });

  await new Promise((resolve, reject) => {
    let timer = null;
    let done = false;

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

    function waitFor(targetAt) {
      const cur = nowMs();
      const remaining = targetAt - cur;
      if (remaining <= 0) return true;
      if (spinWindowMs > 0 && remaining <= spinWindowMs) {
        while (nowMs() < targetAt) { /* monotonic sub-quantum wait */ }
        return true;
      }
      const sleepMs = spinWindowMs > 0
        ? Math.max(1, Math.floor(remaining - spinWindowMs))
        : Math.max(0, Math.ceil(remaining));
      timer = setTimeoutImpl(step, sleepMs);
      return false;
    }

    function step() {
      if (done) return;
      try {
        while (heap.length && heap[0].at <= cutoffMs) {
          if (!waitFor(heap[0].at)) return;
          const cur = nowMs();
          // Fire highest-priority due event first (0=deadline, 1=completion, 3=arrival).
          const due = [];
          while (heap.length && heap[0].at <= cur && heap[0].at <= cutoffMs) {
            due.push(pop());
          }
          due.sort((a, b) => (a.priority - b.priority) || (a.at - b.at) || (a.order - b.order));
          const next = due.shift();
          for (const rem of due) push(rem);
          next.fn();
        }
        if (!waitFor(cutoffMs)) return;
        finish(null);
      } catch (err) {
        finish(err);
      }
    }

    step();
  });

  const stopped = core.stop();
  const captureLine = {
    type: 'capture',
    campaignVersion: CAMPAIGN_VERSION,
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

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  check(process.argv.length === 3, 'WORKER_PLAN_ARG_REQUIRED');
  const payload = parseWorkerInputText(fs.readFileSync(process.argv[2], 'utf8'));
  runCampaignWorkerInProcess(payload, { spinWindowMs: DEFAULT_PHYSICAL_SPIN_WINDOW_MS })
    .then(() => process.exit(0))
    .catch((err) => {
      process.stderr.write(String(err?.message ?? err) + '\n');
      process.exit(1);
    });
}
