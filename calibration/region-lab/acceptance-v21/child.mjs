/**
 * Contained child entrypoint for V21 controlled-extension acceptance cells.
 * Runs inside the frozen V8 Windows Job Object (256 MiB / 32 processes / kill-on-close).
 * Executes ONLY the independent reference workload over ephemeral 127.0.0.1 loopback HTTP
 * using precision-wakeup-v18, writes bounded SHA-256-authenticated raw evidence, and emits
 * compact V8-wire control/summary frames over stdout (< 4 KiB).
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadChildAuthorityV21, assertChildAuthorityV21} from './authority.mjs';
import {createIndependentReferenceCellV21} from './reference-cell.mjs';
import {createPhysicalPrecisionSchedulerV21, createLoopbackProviderV21, collectRootsV21} from './loopback-driver.mjs';
import {acceptanceLimitsV21} from './contract.mjs';

function writeDurableRawFile(rawPath, payload) {
  const bytes = Buffer.from(JSON.stringify(payload) + '\n', 'utf8');
  if (bytes.length > acceptanceLimitsV21.maxRawFileBytes) throw Error('RAW_EVIDENCE_FILE_BUDGET');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const fd = fs.openSync(rawPath, 'wx');
  try {
    let offset = 0;
    while (offset < bytes.length) {
      const written = fs.writeSync(fd, bytes, offset, bytes.length - offset, null);
      if (!Number.isSafeInteger(written) || written <= 0) throw Error('RAW_EVIDENCE_SHORT_WRITE');
      offset += written;
    }
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return {bytes: bytes.length, sha256};
}

export async function runAcceptanceChildV21(authority) {
  assertChildAuthorityV21(authority);
  const {args, cell, cellSpec, rawEvidencePath} = authority;
  const identity = {v: 18, runId: args['run-id'], nonce: args.nonce, pid: process.pid};
  const seq = {control: 0, data: 0};
  let total = 0;
  let queue = Promise.resolve();
  let stopping = false;
  let heartbeat = null;
  let localDeadline = null;
  const digest = createHash('sha256');
  const abortController = new AbortController();

  const emit = (stream, kind, data = {}) => {
    const b = Buffer.from(JSON.stringify({...identity, stream, seq: seq[stream]++, kind, ...data}) + '\n');
    total += b.length;
    if (total > acceptanceLimitsV21.eventBytes || b.length > acceptanceLimitsV21.frameBytes) {
      throw Error('WORKLOAD_OUTPUT_BUDGET');
    }
    if (stream === 'data') digest.update(b);
    queue = queue.then(() => new Promise((resolve, reject) => process.stdout.write(b, e => (e ? reject(e) : resolve()))));
    queue.catch(() => {});
    return queue;
  };
  const control = (kind, data) => emit('control', kind, data);
  const data = (kind, row) => emit('data', kind, {row});

  let providerSession = null;
  let scheduler = null;

  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    abortController.abort();
    clearInterval(heartbeat);
    clearTimeout(localDeadline);
    if (providerSession) {
      try {
        await providerSession.force();
      } catch {}
    }
    scheduler?.close();
    try {
      await queue;
    } catch {
      code = 2;
    }
    process.stdout.write('', () => process.exit(code));
  };

  localDeadline = setTimeout(() => {
    void stop(3);
  }, 55000);

  let input = '';
  process.stdin.on('data', b => {
    input += b.toString('utf8');
    if (input.length > 4096) {
      void stop(2);
      return;
    }
    let n;
    while ((n = input.indexOf('\n')) >= 0) {
      const line = input.slice(0, n);
      input = input.slice(n + 1);
      try {
        const m = JSON.parse(line);
        if (
          Object.keys(m).sort().join('|') !== 'kind|nonce|runId|v' ||
          m.v !== 1 ||
          m.kind !== 'stop' ||
          m.runId !== args['run-id'] ||
          m.nonce !== args.nonce
        ) {
          throw Error('STOP_BINDING');
        }
        void stop(0);
      } catch {
        void stop(2);
      }
    }
  });
  process.stdin.on('end', () => void stop(2));

  await control('hello');
  heartbeat = setInterval(() => {
    void control('heartbeat');
  }, acceptanceLimitsV21.heartbeatMs);
  await control('acquiring');

  try {
    scheduler = createPhysicalPrecisionSchedulerV21();
    const makeWorkload = createIndependentReferenceCellV21({
      spec: cellSpec,
      runtime: scheduler,
      scope: 'PHYSICAL_REFERENCE_V21',
    });
    const provider = createLoopbackProviderV21({
      clock: scheduler,
      makeWorkload,
      scope: 'PHYSICAL_LOOPBACK_V21',
    });
    providerSession = await provider.prepare({
      publishOwned: s => {
        providerSession = s;
      },
    });
    await control('acquired');
    await control('capturing');

    const captured = await collectRootsV21(cellSpec.plan, providerSession, scheduler, {
      signal: abortController.signal,
    });
    await providerSession.stop();
    const postStopAccounting = providerSession.accounting();
    if (postStopAccounting.requests + postStopAccounting.sockets + postStopAccounting.timers > 0) {
      await providerSession.force();
    }
    const finalAccounting = providerSession.accounting();
    const schedulerDiagnostics = scheduler.diagnostics();
    scheduler.close();
    scheduler = null;

    if (
      finalAccounting.verified !== true ||
      finalAccounting.acquisitionClosed !== true ||
      finalAccounting.requests !== 0 ||
      finalAccounting.sockets !== 0 ||
      finalAccounting.timers !== 0 ||
      providerSession.faults().length > 0
    ) {
      throw Error('CHILD_LOOPBACK_CLOSURE_UNVERIFIED');
    }

    const referenceEvidence = makeWorkload.evidence();
    const rawPayload = {
      format: 'S9_M4_ACCEPTANCE_V21_RAW_CELL',
      scope: 'PHYSICAL_CAPTURE_NOT_QUALIFIED',
      runId: args['run-id'],
      nonce: args.nonce,
      cellId: cell.id,
      family: cell.family,
      repetition: cell.repetition,
      seed: cell.seed,
      mappingSha256: cellSpec.mappingSha256,
      planSha256: cellSpec.planSha256,
      cleanupComplete: true,
      roots: captured.roots,
      rawResponseCount: captured.rawResponses.length,
      captureProblems: captured.problems,
      captureStoppedMs: captured.captureStoppedMs,
      pendingCaptureTimers: captured.pendingCaptureTimers,
      referenceEvidence,
      accounting: finalAccounting,
      schedulerDiagnostics,
      providerFaults: providerSession.faults(),
      acceptance: false,
      productionCalibrated: false,
    };
    const written = writeDurableRawFile(rawEvidencePath, rawPayload);

    await data('summary', {
      cellId: cell.id,
      family: cell.family,
      rawFilePath: rawEvidencePath,
      rawFileBytes: written.bytes,
      rawFileSha256: written.sha256,
      rootCount: captured.roots.length,
      journalCount: referenceEvidence.journal.length,
      captureProblemsCount: captured.problems.length,
      peakInFlight: finalAccounting.peakInFlight,
      cleanupComplete: true,
      requests: finalAccounting.requests,
      sockets: finalAccounting.sockets,
      timers: finalAccounting.timers,
      wakeups: schedulerDiagnostics.wakeups,
    });
    await queue;
    await control('done', {digest: digest.copy().digest('hex'), claimsCleanup: true});
  } catch (e) {
    if (providerSession) {
      try {
        await providerSession.force();
      } catch {}
    }
    scheduler?.close();
    try {
      await control('fatal', {reason: String(e.message).slice(0, 96)});
    } catch {}
    await stop(2);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const authority = loadChildAuthorityV21({
      argv: process.argv.slice(2),
      nodePath: process.execPath,
      entryPath: fileURLToPath(import.meta.url),
    });
    await runAcceptanceChildV21(authority);
  } catch (e) {
    console.error('PRIVATE_ACCEPTANCE_REFUSED:' + e.message);
    process.exitCode = 2;
  }
}
