// V3 (additive) derived from frozen lib/timing-r2-m3-runtime-v2.mjs.
// Injects process-scoped HighResPipeTimerV3 into unmodified collectTimingCellV3({ setTimer, clearTimer })
// and shares the exact same immutable 5000 ms cleanup cutoff across broker, endpoints, and pacer.
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { M3BrokerSessionV3 } from './timing-r2-m3-session-v3.mjs';
import { getM3ContextV3 } from './timing-r2-m3-binding-v3.mjs';
import { NodeWorkerEndpointV3 } from './timing-r2-m3-workers.mjs';
import { collectTimingCellV3, countRawRecordsV3 } from './timing-r2-m3-collector.mjs';
import { packetR2, ensureR2 as ensure } from './timing-r2-core.mjs';

export const hostM3V3 = () => ({
  availableMiB: os.freemem() / 1048576,
  logicalCpus: os.availableParallelism?.() ?? os.cpus().length,
});

export async function preflightM3V3(binding, { signal } = {}) {
  const session = new M3BrokerSessionV3(binding, { generation: 'm3-preflight' });
  const sampler = session.sampler({ role: 'parent', generation: 'm3-preflight-host', readMemory: hostM3V3 });
  let sample;
  let closed;
  let broker;
  session.trackEndpoints([sampler], ['sampler']);
  try {
    ensure(!signal?.aborted, 'M3_ABORT_BEFORE_PREFLIGHT');
    await session.start();
    ensure(!signal?.aborted && !session.closing, 'M3_PREFLIGHT_FENCED');
    sample = await sampler.sample({ tickOffsetMs: 0, preflight: true });
  } finally {
    const cutoff = session.cutoff ?? performance.timeOrigin + performance.now() + 5000;
    try {
      await session.beginCleanup(cutoff);
      closed = await sampler.close({ cleanupDeadlineEpochMs: cutoff });
    } finally {
      broker = await session.close(cutoff);
    }
  }
  return { ...sample, cleanupComplete: Boolean(sample?.cleanupComplete && closed?.cleanupComplete && broker?.cleanupComplete), broker };
}

export async function collectM3CellV3(binding, plan, { runId, signal, sharedCleanupDeadlineEpochMs } = {}) {
  const c = getM3ContextV3(binding);
  ensure(!c.testOnly, 'M3_PRODUCTION_RUNTIME_ONLY');
  const suffix = `${runId}-${plan.cell.position}`;
  const resourceGeneration = `resource-${suffix}`;
  const echoGeneration = `echo-${suffix}`;
  const session = new M3BrokerSessionV3(binding, { generation: `m3-cell-${plan.cell.position}`, resourceGeneration });
  let pacer = null;
  const cellAbort = new AbortController();
  const onOuterAbort = () => {
    if (!cellAbort.signal.aborted) cellAbort.abort(signal.reason);
  };
  if (signal) {
    if (signal.aborted) cellAbort.abort(signal.reason);
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  const workers = {
    resource: new NodeWorkerEndpointV3({
      role: 'resource',
      generation: resourceGeneration,
      receipt: c.receipt,
      workerScriptUrl: new URL('./timing-r2-m3-resource-worker.mjs', import.meta.url),
      containmentCoordinator: session.coordinator,
    }),
    echo: new NodeWorkerEndpointV3({
      role: 'echo',
      generation: echoGeneration,
      receipt: c.receipt,
      workerScriptUrl: new URL('./timing-r2-m3-echo-worker.mjs', import.meta.url),
    }),
    parentTimeOrigin: performance.timeOrigin,
  };
  const parentSampler = plan.cell.mode === 'baseline' ? null : session.sampler({ role: 'parent', generation: 'parent-' + suffix, readMemory: hostM3V3 });
  const endpoints = [workers.resource, workers.echo, ...(parentSampler ? [parentSampler] : [])];
  const restore = [];
  session.trackEndpoints(endpoints, ['resource-thread', 'echo-thread', ...(parentSampler ? ['sampler'] : [])]);
  let raw;
  let broker;
  let pacerProof = null;

  for (const e of endpoints) {
    const original = e.close;
    restore.push(() => {
      e.close = original;
    });
    e.close = async (opts) => {
      try {
        await session.beginCleanup(opts.cleanupDeadlineEpochMs);
      } catch (error) {
        session.recordFault(error.message);
      }
      return original.call(e, opts);
    };
  }

  try {
    ensure(!cellAbort.signal.aborted, 'M3_CELL_ABORTED_BEFORE_START');
    await session.start();
    ensure(!cellAbort.signal.aborted && !session.closing, 'M3_CELL_ABORT_FENCE');
    pacer = c.createPacer({
      now: () => performance.now(),
      timeOrigin: performance.timeOrigin,
      onFault: (reason) => {
        if (!cellAbort.signal.aborted) cellAbort.abort(new Error('M3_PACER_MID_CELL_FAULT:' + reason));
      },
    });
    c.registerPacer?.(pacer);
    await pacer.start({ timeoutMs: 5000 });
    ensure(!cellAbort.signal.aborted && !session.closing, 'M3_CELL_ABORT_FENCE');
    raw = await collectTimingCellV3(plan, {
      runId,
      receipt: c.receipt,
      kind: 'physical',
      workers,
      parentSampler,
      containmentCoordinator: session.coordinator,
      signal: cellAbort.signal,
      setTimer: pacer.setTimer,
      clearTimer: pacer.clearTimer,
      sharedCleanupDeadlineEpochMs,
    });
  } finally {
    signal?.removeEventListener('abort', onOuterAbort);
    const cutoff = session.cutoff ?? performance.timeOrigin + performance.now() + 5000;
    if (!raw) {
      await session.beginCleanup(cutoff).catch(() => {});
      await Promise.allSettled(endpoints.map((e) => e.close({ deadlineAt: cutoff - performance.timeOrigin, cleanupDeadlineEpochMs: cutoff, parentTimeOrigin: performance.timeOrigin })));
    }
    const [bRes, pRes] = await Promise.all([
      session.close(cutoff),
      pacer ? pacer.close({ cleanupDeadlineEpochMs: cutoff }) : Promise.resolve(null),
    ]);
    broker = bRes;
    pacerProof = pRes;
    if (pacer && pacerProof?.cleanupComplete) {
      c.unregisterPacer?.(pacer);
    }
    for (const undo of restore) undo();
  }

  raw.broker = broker;
  raw.highResPacer = pacerProof;
  const finished = performance.now();
  raw.cleanup.finishedParent = finished;
  raw.cleanup.durationMs = finished - raw.cleanup.startedParent;
  raw.cleanup.deadlineExceeded ||= finished >= raw.cleanup.deadlineParent;
  raw.cleanupComplete = Boolean(
    raw.cleanupComplete &&
      broker.cleanupComplete &&
      pacerProof?.cleanupComplete &&
      !raw.cleanup.deadlineExceeded &&
      countRawRecordsV3(raw) + 1 <= packetR2().limits.maxRecordsPerCell &&
      Buffer.byteLength(JSON.stringify(raw)) <= packetR2().limits.maxRawBytesPerCell,
  );
  if (!raw.cleanupComplete) raw.collectorFailure ??= 'M3_BROKER_PACER_OR_BOUNDS';
  return raw;
}

export async function abortM3ResourcesV3(binding, { cleanupDeadlineEpochMs }) {
  const c = getM3ContextV3(binding);
  c.abortFence();
  const [sessionProofs, pacerProofs] = await Promise.all([
    Promise.all(
      [...c.sessions].map(async (session) => {
        const epoch = Math.min(cleanupDeadlineEpochMs, session.cutoff ?? Infinity);
        try {
          await session.beginCleanup(epoch);
        } catch (error) {
          session.recordFault(error.message);
        }
        await Promise.allSettled(
          (session.endpoints ?? []).map((e) => e.close({ deadlineAt: epoch - session.timeOrigin, cleanupDeadlineEpochMs: epoch, parentTimeOrigin: session.timeOrigin })),
        );
        return session.close(epoch);
      }),
    ),
    Promise.all(
      [...c.pacers].map(async (pacer) => {
        const proof = await pacer.close({ cleanupDeadlineEpochMs });
        if (proof?.cleanupComplete) c.unregisterPacer?.(pacer);
        return proof;
      }),
    ),
  ]);
  return {
    cleanupComplete: sessionProofs.every((p) => p.cleanupComplete) && pacerProofs.every((p) => p.cleanupComplete),
    sessions: sessionProofs,
    pacers: pacerProofs,
    noOwnedResources: sessionProofs.length === 0 && pacerProofs.length === 0,
    unresolvedContainers:
      sessionProofs.reduce((n, p) => n + (p.unresolvedContainers ?? 1), 0) +
      pacerProofs.filter((p) => !p.cleanupComplete).length,
  };
}
