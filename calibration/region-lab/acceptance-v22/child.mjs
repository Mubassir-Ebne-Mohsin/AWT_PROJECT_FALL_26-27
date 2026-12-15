/**
 * Contained child entrypoint for V22 controlled-extension acceptance cells.
 * Uses createPhysicalPrecisionSchedulerV22 (maxRegistrations=250,000 + coalesced due-now setImmediate drain),
 * bounded async socket close drain, and explicit fault-detail propagation in fatal control frames.
 */
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {loadChildAuthorityV22, assertChildAuthorityV22} from './authority.mjs';
import {createIndependentReferenceCellV22} from './reference-cell.mjs';
import {createPhysicalPrecisionSchedulerV22, createLoopbackProviderV22, collectRootsV22} from './loopback-driver.mjs';
import {acceptanceLimitsV22} from './contract.mjs';

function writeDurableRawFile(rawPath, payload) {
  const bytes = Buffer.from(JSON.stringify(payload) + '\n', 'utf8');
  if (bytes.length > acceptanceLimitsV22.maxRawFileBytes) throw Error('RAW_EVIDENCE_FILE_BUDGET');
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

export function formatClosureFailureReasonV22(finalAccounting, providerFaults, schedulerFatal) {
  const details = [];
  if (finalAccounting) {
    if (finalAccounting.requests) details.push('REQ=' + finalAccounting.requests);
    if (finalAccounting.sockets) details.push('SOCK=' + finalAccounting.sockets);
    if (finalAccounting.timers) details.push('TMR=' + finalAccounting.timers);
    if (!finalAccounting.verified) details.push('UNVERIFIED');
    if (!finalAccounting.acquisitionClosed) details.push('OPEN');
  }
  if (schedulerFatal) details.push('SCHED:' + schedulerFatal);
  if (providerFaults?.length) details.push('FAULTS:' + providerFaults.slice(0, 2).join(','));
  const suffix = details.length ? ':' + details.join(';') : '';
  return ('CHILD_CLOSURE' + suffix).slice(0, 96);
}

export async function runAcceptanceChildV22(authority) {
  assertChildAuthorityV22(authority);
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
    if (total > acceptanceLimitsV22.eventBytes || b.length > acceptanceLimitsV22.frameBytes) {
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
      try { await providerSession.force(); } catch {}
    }
    scheduler?.close();
    try { await queue; } catch { code = 2; }
    process.stdout.write('', () => process.exit(code));
  };

  localDeadline = setTimeout(() => { void stop(3); }, 55000);

  let input = '';
  process.stdin.on('data', b => {
    input += b.toString('utf8');
    if (input.length > 4096) { void stop(2); return; }
    let n;
    while ((n = input.indexOf('\n')) >= 0) {
      const line = input.slice(0, n);
      input = input.slice(n + 1);
      try {
        const m = JSON.parse(line);
        if (
          Object.keys(m).sort().join('|') !== 'kind|nonce|runId|v' ||
          m.v !== 1 || m.kind !== 'stop' || m.runId !== args['run-id'] || m.nonce !== args.nonce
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
  heartbeat = setInterval(() => { void control('heartbeat'); }, acceptanceLimitsV22.heartbeatMs);
  await control('acquiring');

  try {
    scheduler = createPhysicalPrecisionSchedulerV22();
    const makeWorkload = createIndependentReferenceCellV22({
      spec: cellSpec,
      runtime: scheduler,
      scope: 'PHYSICAL_REFERENCE_V22',
    });
    const provider = createLoopbackProviderV22({
      clock: scheduler,
      makeWorkload,
      scope: 'PHYSICAL_LOOPBACK_V22',
    });
    providerSession = await provider.prepare({
      publishOwned: s => { providerSession = s; },
    });
    await control('acquired');
    await control('capturing');

    const captured = await collectRootsV22(cellSpec.plan, providerSession, scheduler, {
      signal: abortController.signal,
    });
    await providerSession.stop();
    const postStopAccounting = providerSession.accounting();
    if (postStopAccounting.requests + postStopAccounting.sockets + postStopAccounting.timers > 0) {
      await providerSession.force();
    }
    const finalAccounting = providerSession.accounting();
    const schedulerDiagnostics = scheduler.diagnostics();
    const providerFaults = providerSession.faults();
    scheduler.close();
    scheduler = null;

    if (
      finalAccounting.verified !== true ||
      finalAccounting.acquisitionClosed !== true ||
      finalAccounting.requests !== 0 ||
      finalAccounting.sockets !== 0 ||
      finalAccounting.timers !== 0 ||
      schedulerDiagnostics.fatal !== null ||
      providerFaults.length > 0
    ) {
      throw Error(formatClosureFailureReasonV22(finalAccounting, providerFaults, schedulerDiagnostics.fatal));
    }

    const referenceEvidence = makeWorkload.evidence();
    const rawPayload = {
      format: 'S9_M4_ACCEPTANCE_V22_RAW_CELL',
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
      providerFaults,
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
      immediateDrains: schedulerDiagnostics.immediateDrains,
    });
    await queue;
    await control('done', {digest: digest.copy().digest('hex'), claimsCleanup: true});
  } catch (e) {
    if (providerSession) {
      try { await providerSession.force(); } catch {}
    }
    scheduler?.close();
    try { await control('fatal', {reason: String(e.message).slice(0, 96)}); } catch {}
    await stop(2);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const authority = loadChildAuthorityV22({
      argv: process.argv.slice(2),
      nodePath: process.execPath,
      entryPath: fileURLToPath(import.meta.url),
    });
    await runAcceptanceChildV22(authority);
  } catch (e) {
    console.error('PRIVATE_ACCEPTANCE_REFUSED:' + e.message);
    process.exitCode = 2;
  }
}
