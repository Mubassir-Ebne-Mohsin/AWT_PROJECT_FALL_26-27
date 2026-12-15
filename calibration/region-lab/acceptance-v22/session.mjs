/** Native Job session controller for V22 controlled-extension acceptance cells (includes explicit 3,000 ms runSlackMs within V8 60,000 ms cap). */
import {createHash} from 'node:crypto';
import {parseStrictJson} from '../stage9-qualification/managed-wire-frame-v8.mjs';
import {createPrivateManagedWireSessionV22} from './wire-session.mjs';
import {acceptanceLimitsV22, acceptanceNativePolicyV22} from './contract.mjs';

const need = (v, c) => { if (!v) throw Error(c); };

export async function runAcceptanceCellV22({
  spawner,
  clock,
  cell,
  publishOwned = () => {},
  persist = async () => { throw Error('DURABLE_PERSIST_REQUIRED'); },
  assertLaunch = () => {},
  signal,
}) {
  const profile = spawner.profile;
  const context = {runId: profile.runId, nonce: profile.nonce};
  const start = clock.now();
  const runSlack = cell.runSlackMs ?? 0;
  const nativeCutoffs = {
    start,
    setupCutoffMs: start + cell.setupMs,
    runCutoffMs: start + cell.setupMs + cell.measurementMs + cell.drainMs + runSlack,
    absoluteCutoffMs: start + cell.setupMs + cell.measurementMs + cell.drainMs + runSlack + cell.cleanupMs,
  };
  const setupDeadline = nativeCutoffs.setupCutoffMs - acceptanceLimitsV22.parentReserveMs;
  const runDeadline = nativeCutoffs.runCutoffMs - acceptanceLimitsV22.parentReserveMs;
  const timers = new Set(), faults = [], rpcLog = [], snapshots = [], controls = [], records = [], unsubs = [];
  const dataHash = createHash('sha256');
  let session = null, root = null, jobId = null, serial = 0, phase = -1, done = null, reason = null, lastBeat = null, inputBytes = 0, buffer = Buffer.alloc(0);
  const seq = {control: 0, data: 0};
  let forceUsed = false, proof = null, resolveOutcome;
  const outcome = new Promise(r => { resolveOutcome = r; });
  const end = r => { if (reason === null) { reason = r; resolveOutcome(); } };
  const at = (t, f) => { let cancel; cancel = clock.at(t, () => { timers.delete(cancel); f(); }); timers.add(cancel); return () => { timers.delete(cancel); cancel(); }; };
  const until = (p, deadline, code) => { let cancel; const timeout = new Promise((_, reject) => { cancel = at(deadline, () => reject(Error(code))); }); return Promise.race([p, timeout]).finally(() => cancel()); };
  const delay = ms => new Promise(r => at(Math.min(clock.now() + ms, nativeCutoffs.absoluteCutoffMs), r));
  let chain = Promise.resolve(), pending = 0;

  function rpc(method, payload = {}, deadline = setupDeadline) {
    const operation = chain.then(() => new Promise((resolve, reject) => {
      if (clock.now() >= deadline) { reject(Error('RPC_CUTOFF')); return; }
      if (signal?.aborted && !['fence', 'terminate', 'snapshot', 'closeChannels', 'release', 'requestStop'].includes(method)) {
        reject(Error('WORKLOAD_HOST_ABORTED')); return;
      }
      pending++;
      const requestId = ++serial;
      const q = {v: 6, kind: 'request', ...context, jobKey: context.runId + ':' + context.nonce, profileSha256: profile.profileSha256, requestId, method, requestedMs: clock.now(), deadlineMs: deadline, jobId, root, payload};
      let offData, offError, cancel, finished = false;
      const finish = (error, value) => { if (finished) return; finished = true; pending--; cancel?.(); offData?.(); offError?.(); error ? reject(error) : resolve(value); };
      cancel = at(deadline, () => finish(Error('RPC_TIMEOUT:' + method)));
      offData = session.transport.onData(b => {
        try {
          const r = parseStrictJson(b.toString('utf8').trimEnd());
          need(r.requestId === requestId && r.method === method && r.ok === true && r.runId === context.runId && r.nonce === context.nonce && r.profileSha256 === profile.profileSha256, 'RPC_REPLY');
          rpcLog.push({request: q, reply: r, receivedParentMs: session.observedParentMs()});
          if (method === 'createJob') { need(/^[a-f0-9]{64}$/.test(r.body.jobId ?? ''), 'JOB_ID'); jobId = r.body.jobId; }
          if (method === 'createSuspended') {
            const x = r.body.root;
            need(Number.isSafeInteger(x?.pid) && x.pid > 0 && /^\d{1,20}$/.test(x.creationFileTime ?? '') && BigInt(x.creationFileTime) > 0n && r.body.suspended === true, 'ROOT_IDENTITY');
            root = Object.freeze({...x});
          }
          finish(null, r.body);
        } catch (e) { finish(e); }
      });
      offError = session.transport.onError(e => finish(e));
      try {
        if (method === 'createSuspended') assertLaunch();
        need(session.transport.write(Buffer.from(JSON.stringify(q) + '\n')) === true, 'RPC_WRITE');
      } catch (e) { finish(e); }
    }));
    chain = operation.catch(() => {});
    return operation;
  }

  const note = e => { if (faults.length < 64) faults.push(String(e?.message ?? e)); end('CONTROL_FAULT'); };
  const onWorkload = b => {
    try {
      inputBytes += b.length; need(inputBytes <= acceptanceLimitsV22.eventBytes, 'WORKLOAD_BYTES');
      buffer = Buffer.concat([buffer, b]);
      let n;
      while ((n = buffer.indexOf(10)) >= 0) {
        const line = buffer.subarray(0, n), raw = Buffer.concat([line, Buffer.from('\n')]);
        buffer = buffer.subarray(n + 1);
        need(line.length > 0 && line.length <= acceptanceLimitsV22.frameBytes, 'WORKLOAD_FRAME');
        const text = line.toString('utf8'); need(Buffer.from(text).equals(line), 'WORKLOAD_UTF8');
        const m = parseStrictJson(text);
        need(m.v === 18 && m.runId === context.runId && m.nonce === context.nonce && m.pid === root?.pid && ['control', 'data'].includes(m.stream) && m.seq === seq[m.stream]++, 'WORKLOAD_IDENTITY_SEQUENCE');
        if (m.stream === 'data') {
          need(phase >= 2 && !done && records.length < acceptanceLimitsV22.maxRecords && m.kind === 'summary' && m.row && typeof m.row === 'object', 'WORKLOAD_DATA');
          dataHash.update(raw);
          records.push({message: m, receivedParentMs: session.observedParentMs(), rawSha256: createHash('sha256').update(raw).digest('hex')});
          continue;
        }
        controls.push({message: m, receivedParentMs: session.observedParentMs(), nativeRoot: {...root}});
        need(controls.length < 20000, 'CONTROL_COUNT');
        if (m.kind === 'hello') { need(phase === -1, 'HELLO_ORDER'); phase = 0; lastBeat = clock.now(); continue; }
        need(phase >= 0, 'CONTROL_BEFORE_HELLO'); lastBeat = clock.now();
        if (m.kind === 'heartbeat') continue;
        if (m.kind === 'fatal') { faults.push('CHILD_FATAL:' + m.reason); end('CHILD_FATAL'); continue; }
        if (m.kind === 'done') {
          need(phase >= 2 && !done && m.claimsCleanup === true && m.digest === dataHash.copy().digest('hex'), 'DONE_DIGEST_OR_PHASE');
          done = {digest: m.digest, receivedParentMs: session.observedParentMs()}; end('DONE'); continue;
        }
        const next = {acquiring: 1, acquired: 2, capturing: 3}[m.kind];
        need(next === phase + 1, 'CONTROL_PHASE'); phase = next;
        if (phase === 2) void rpc('markAcquired', {}, setupDeadline).catch(note);
      }
      need(buffer.length <= acceptanceLimitsV22.frameBytes, 'WORKLOAD_PARTIAL');
    } catch (e) { note(e); }
  };

  async function snapshot(deadline) {
    const p = await rpc('snapshot', {}, deadline);
    need(p.verified === true && p.kernelMembership === true && Number.isSafeInteger(p.activeProcesses) && p.activeProcesses >= 0 && typeof p.rootExited === 'boolean' && p.pendingLaunches === 0 && p.pendingCommands === 0 && (!root ? p.root === null : p.root?.pid === root.pid && p.root.creationFileTime === root.creationFileTime), 'NATIVE_SNAPSHOT');
    snapshots.push({observedParentMs: rpcLog.at(-1).receivedParentMs, body: p});
    return p;
  }
  const empty = p => p.activeProcesses === 0 && p.rootExited === true;
  async function waitEmpty(pollUntil, rpcDeadline) {
    while (clock.now() < pollUntil) {
      const observed = await snapshot(rpcDeadline);
      if (empty(observed)) return true;
      const remaining = pollUntil - clock.now();
      if (remaining > 0) await delay(Math.min(25, remaining));
    }
    return false;
  }
  async function closeEmptyJob(deadline) {
    need(buffer.length === 0, 'WORKLOAD_PARTIAL_AT_JOIN');
    const c = await rpc('closeChannels', {}, deadline);
    need(c.channelsClosed === true && c.readersJoined === true && c.pendingFrames === 0 && c.pendingWrites === 0, 'NATIVE_CHANNEL_JOIN');
    const r = await rpc('release', {}, deadline);
    need(r.released === true && r.scopeClosed === true && r.brokerResourcesClosed === true, 'NATIVE_RELEASE');
    await until(session.transport.close(), deadline, 'SHIM_CLOSE_CUTOFF');
    session.assertClean();
    return {verified: true, activeProcesses: 0, rootExited: true, readersJoined: true, scopeClosed: true};
  }
  const abort = () => end('HOST_INVALID');
  if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, {once: true});

  try {
    assertLaunch();
    need((await persist('intent', {context, cellId: cell.id, start, nativeCutoffs, setupDeadline, runDeadline}))?.durable === true, 'INTENT_NOT_DURABLE');
    session = createPrivateManagedWireSessionV22({
      spawner, clock, profile, publishOwned,
      clockSource: spawner.mode === 'INJECTED_TEST_NOT_PHYSICAL' ? 'INJECTED_TEST' : 'MEASURED_PROBES',
    });
    await until(session.start(), setupDeadline, 'SHIM_SETUP_CUTOFF');
    unsubs.push(session.events.onEvent(onWorkload), session.events.onStderr(() => note(Error('WORKLOAD_STDERR'))), session.transport.onError(note));
    await rpc('createJob');
    const policy = await rpc('configure', {policy: acceptanceNativePolicyV22});
    need(JSON.stringify(policy.policy) === JSON.stringify(acceptanceNativePolicyV22), 'NATIVE_POLICY');
    await rpc('arm', {cutoffs: nativeCutoffs});
    await rpc('createSuspended');
    const assigned = await rpc('assign');
    need(assigned.containedBeforeExecution === true && assigned.heldHandleVerified === true && assigned.root?.pid === root.pid && assigned.root.creationFileTime === root.creationFileTime, 'NATIVE_MEMBERSHIP');
    await rpc('resume');
    at(setupDeadline, () => { if (phase < 2) end('ACQUISITION_CUTOFF'); });
    at(runDeadline, () => end('EXECUTION_CUTOFF'));
    const monitor = async () => {
      if (reason !== null) return;
      try {
        if (lastBeat !== null && clock.now() - lastBeat > acceptanceLimitsV22.heartbeatStaleMs) { end('WORKLOAD_LOOP_STALL'); return; }
        if (!pending) {
          const p = await snapshot(Math.min(clock.now() + 500, runDeadline));
          if (p.rootExited && !done) { end('CHILD_CRASH'); return; }
        }
        if (reason === null) at(clock.now() + acceptanceLimitsV22.snapshotMs, () => void monitor());
      } catch (e) { note(e); }
    };
    at(clock.now() + 250, () => void monitor());
    await outcome;
  } catch (e) { note(e); }

  const endedParentMs = clock.now();
  const cleanupDeadline = Math.min(nativeCutoffs.absoluteCutoffMs, endedParentMs + cell.cleanupMs);
  const normalDeadline = Math.min(cleanupDeadline, endedParentMs + cell.normalMs);
  if (session && jobId) {
    try {
      await until(chain, cleanupDeadline, 'PENDING_RPC_CLEANUP_CUTOFF');
      await rpc('fence', {}, cleanupDeadline);
      let jobEmpty = false;
      if (reason === 'DONE' && root && clock.now() < normalDeadline) {
        await rpc('requestStop', {}, cleanupDeadline);
        jobEmpty = await waitEmpty(normalDeadline, cleanupDeadline);
      }
      if (!jobEmpty) {
        forceUsed = true;
        await rpc('terminate', {}, cleanupDeadline);
        jobEmpty = await waitEmpty(cleanupDeadline, cleanupDeadline);
      }
      need(jobEmpty, 'JOB_NOT_EMPTY_BY_CUTOFF');
      proof = await closeEmptyJob(cleanupDeadline);
    } catch (e) { faults.push('CLEANUP:' + e.message); }
  }

  signal?.removeEventListener('abort', abort);
  for (const off of unsubs) off();
  for (const cancel of [...timers]) cancel();
  timers.clear();
  const processJoin = await spawner.reconcile();
  const processEvidence = spawner.diagnostics();
  let terminalPersisted = false;
  const result = {
    format: 'S9_M4_WORKLOAD_V18_CASE',
    scope: spawner.mode,
    cellId: cell.id,
    variant: null,
    context,
    profileSha256: profile.profileSha256,
    reason,
    done,
    forceUsed,
    proof,
    closureVerified: proof?.verified === true && processJoin.joined === true && !processEvidence.requestedKill && faults.length === 0,
    root,
    rootExitCode: null,
    rootExitCodeSource: 'UNAVAILABLE_IN_VERIFIED_V8_ABI',
    nativeCutoffs,
    setupDeadline,
    runDeadline,
    startParentMs: start,
    endParentMs: clock.now(),
    endedParentMs,
    cleanupDeadline,
    rpcLog,
    snapshots,
    controls,
    records,
    dataSha256: dataHash.copy().digest('hex'),
    orphanAt: null,
    faults,
    pendingRpc: pending,
    pendingTimers: timers.size,
    partialWorkloadBytes: buffer.length,
    session: session?.diagnostics() ?? null,
    processJoin,
    processEvidence,
    acceptance: false,
    productionCalibrated: false,
  };
  try { terminalPersisted = (await persist('terminal', result))?.durable === true; } catch (e) { result.faults.push('TERMINAL_PERSIST:' + e.message); }
  result.terminalPersisted = terminalPersisted;
  result.closureVerified = result.closureVerified && terminalPersisted;
  return result;
}
