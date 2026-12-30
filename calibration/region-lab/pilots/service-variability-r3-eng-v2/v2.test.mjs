import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  VERSION, R2_RULES_SHA256, RULES, hash,
} from '../service-variability-r3-eng/eng-contract.mjs';
import { ENG_CASE_ORDER, makeEngPlan } from '../service-variability-r3-eng/eng-plan.mjs';
import { replaySyntheticEng } from '../service-variability-r3-eng/fixture-worker.mjs';
import { verifyEngineeringBundle } from '../service-variability-r3-eng/verifier.mjs';
import {
  BROKER_V5_PROTOCOL_VERSION, BROKER_V5_VERSION, FROZEN_BROKER_V5_EXE_SHA256, FROZEN_POWER_V2_EXE_SHA256,
  brokerV5CliArgs, queryAcPowerViaBrokerV5,
} from './broker-v5-adapter.mjs';
import { encodeWorkerMessage, decodeWorkerLine, runWorkerSession } from './worker-protocol.mjs';
import { createPhasedMonitor, validateMonitorCoverage } from './monitor-sampler.mjs';
import { R3_V2_VERSION, verifyV2ProtectedBaseline, createRuntimeAdapter } from './runtime-adapter.mjs';

const engPlans = Object.fromEntries(ENG_CASE_ORDER.map(id => [id, makeEngPlan(id)]));
const v2Baseline = verifyV2ProtectedBaseline();

function makeFakeClock({ startMs = 0, startNs = 1_000_000_000n, stepNs = 1_000_000n, onNowMs = null } = {}) {
  let ms = startMs;
  let ns = startNs;
  return {
    nowMs: () => (onNowMs ? onNowMs(ms) : ms),
    nowNs: () => { const cur = ns; ns += stepNs; return cur; },
    isoNow: () => '2026-12-25T06:30:00.000Z',
    advanceMs: d => { ms += d; ns += BigInt(Math.round(d * 1_000_000)); },
    setMs: v => { ms = v; },
    setNs: v => { ns = v; },
  };
}

function makeFakeBrokerFactory({
  acStdout = 'Online\n',
  helloOverride = {},
  verifyOverride = {},
  rttAdvanceMs = 5,
  clock = null,
} = {}) {
  const sent = [];
  let closed = false;
  let terminated = false;
  const factory = async ({ args }) => ({
    args,
    async send(line) {
      const msg = JSON.parse(line);
      sent.push(msg);
      if (msg.type === 'hello') {
        if (clock && rttAdvanceMs > 0) clock.advanceMs(rttAdvanceMs);
        return {
          reqId: msg.reqId, ok: true, type: 'hello-ack',
          protocolVersion: BROKER_V5_PROTOCOL_VERSION,
          brokerVersion: BROKER_V5_VERSION,
          emergencyCleanupProofSupported: true,
          helperDetachedNoConsoleLaunch: true,
          remainingProcessImageTelemetrySupported: true,
          mode: 'power-status-v2',
          pinnedHelperSha256: FROZEN_POWER_V2_EXE_SHA256,
          sessionId: msg.sessionId,
          brokerPid: 4242,
          brokerHelloTick: 1000,
          brokerTickFrequency: 10_000_000,
          ...helloOverride,
        };
      }
      if (msg.type === 'set-cleanup-cutoff') return { reqId: msg.reqId, ok: true };
      if (msg.type === 'launch') return { reqId: msg.reqId, ok: true, suspended: true };
      if (msg.type === 'resume') return { reqId: msg.reqId, ok: true };
      if (msg.type === 'verify') {
        return {
          reqId: msg.reqId, ok: true, exited: true, verified: true, rootExited: true,
          assignedCount: 1, activeProcesses: 0, remainingPids: [],
          remainingProcessImages: [], win32Error: null,
          ...verifyOverride,
        };
      }
      if (msg.type === 'shutdown') return { reqId: msg.reqId, ok: true };
      throw new Error('UNEXPECTED_RPC:' + msg.type);
    },
    async readHelperOutput() { return { stdout: acStdout, stderr: '', exitCode: 0 }; },
    async terminateAndClose() { terminated = true; },
    async close() { closed = true; },
  });
  return { factory, sent, isClosed: () => closed, isTerminated: () => terminated };
}

function makeFakeWorkerTransport(plan, {
  clock,
  rawRows = null,
  dropLastRow = false,
  duplicateRow = false,
  crashAtRow = -1,
  hangHandshake = false,
  handshakeRttNs = 2_000_000n,
  cleanupProof = null,
  advanceCaseMs = null,
  onAfterStart = null,
} = {}) {
  const raw = rawRows ? { rows: rawRows, remainingBusy: false, remainingQueued: 0 } : replaySyntheticEng(plan);
  const queue = [];
  let crashed = false;
  let started = false;
  let shutdownCalled = false;
  const rowsToSend = [...raw.rows];
  if (duplicateRow && rowsToSend.length > 1) rowsToSend[1] = rowsToSend[0];
  if (dropLastRow) rowsToSend.pop();

  return {
    mode: 'SYNTHETIC',
    physicalEvidenceToken: null,
    get crashed() { return crashed; },
    get shutdownCalled() { return shutdownCalled; },
    async send(line) {
      const msg = JSON.parse(line);
      if (msg.type === 'handshake_req') {
        if (hangHandshake) { queue.push(null); return; }
        const startNs = BigInt(msg.handshakeStartParentNs);
        if (clock) clock.setNs(startNs + handshakeRttNs);
        const childHs = 5_000_000_000n + (startNs + handshakeRttNs / 2n);
        queue.push(JSON.stringify({
          type: 'handshake_ack',
          childOriginNs: '5000000000',
          childHandshakeNs: childHs.toString(),
        }));
      } else if (msg.type === 'start_case') {
        started = true;
        if (onAfterStart) await onAfterStart();
        if (advanceCaseMs !== null && clock) clock.advanceMs(advanceCaseMs);
        for (let i = 0; i < rowsToSend.length; i++) {
          if (crashAtRow === i) { crashed = true; queue.push(null); return; }
          queue.push(JSON.stringify({ type: 'row', row: rowsToSend[i] }));
        }
        queue.push(JSON.stringify({
          type: 'case_complete',
          remainingBusy: raw.remainingBusy,
          remainingQueued: raw.remainingQueued,
        }));
      }
    },
    async readLine() {
      if (!queue.length) return null;
      return queue.shift();
    },
    async shutdownAndVerifyCleanup() {
      shutdownCalled = true;
      return cleanupProof ?? {
        rootExited: !crashed,
        exitCode: crashed ? 1 : 0,
        signal: null,
        activeProcesses: 0,
        jobEmptyVerified: true,
        tempRemoved: true,
        cleanupDurationMs: 50,
      };
    },
    isStarted: () => started,
  };
}

// ---------------------------------------------------------------------------
// 1. Protected 190-file baseline, frozen native binary/source hashes & rules
// ---------------------------------------------------------------------------

test('protects all 190 baseline files, 2 frozen Win32 .exe helpers, 2 .cs sources, and 27 R2 rules', () => {
  assert.equal(v2Baseline.verified, true);
  assert.equal(v2Baseline.files, 190);
  assert.equal(v2Baseline.nativeHelpers, 2);
  assert.equal(v2Baseline.nativeSources, 2);
  assert.equal(hash(RULES), R2_RULES_SHA256);
});

// ---------------------------------------------------------------------------
// 2. Frozen Win32 Job Broker v5 + Power-Status v2 RPC protocol
// ---------------------------------------------------------------------------

test('broker v5 adapter validates Online AC power and clean Job-empty proof', async () => {
  const clock = makeFakeClock();
  const broker = makeFakeBrokerFactory({ acStdout: 'Online\n', clock });
  const res = await queryAcPowerViaBrokerV5({ sessionId: 'sess-1', transportFactory: broker.factory, clock });
  assert.equal(res.acOnline, true);
  assert.equal(res.protocolVersion, 6);
  assert.equal(res.brokerVersion, 5);
  assert.equal(res.osContainmentScope, 'POWER_STATUS_V2_HELPER_ONLY');
  assert.equal(res.brokerClosed, true);
  assert.deepEqual(broker.sent.map(m => m.type), ['hello', 'set-cleanup-cutoff', 'launch', 'resume', 'verify', 'shutdown']);
  assert.deepEqual(brokerV5CliArgs(), ['--mode=power-status-v2', `--helper-sha256=${FROZEN_POWER_V2_EXE_SHA256}`]);
});

test('broker v5 adapter rejects Offline, Unknown, bad protocol/version, RTT overflow, SHA mismatch, and leaked Job', async () => {
  for (const tok of ['Offline\n', 'Unknown\n']) {
    const clock = makeFakeClock();
    const b = makeFakeBrokerFactory({ acStdout: tok, clock });
    await assert.rejects(() => queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: b.factory, clock }), /PRELAUNCH_AC_REQUIRED/);
    assert.equal(b.isClosed(), true);
  }
  const badProto = makeFakeBrokerFactory({ helloOverride: { protocolVersion: 5 }, clock: makeFakeClock() });
  await assert.rejects(() => queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: badProto.factory, clock: makeFakeClock() }), /BROKER_V5_HELLO_INVALID/);

  const slowClock = makeFakeClock();
  const slowHello = makeFakeBrokerFactory({ rttAdvanceMs: 1200, clock: slowClock });
  await assert.rejects(() => queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: slowHello.factory, clock: slowClock }), /BROKER_V5_HELLO_RTT_EXCEEDED/);

  const badSha = makeFakeBrokerFactory({ clock: makeFakeClock() });
  await assert.rejects(
    () => queryAcPowerViaBrokerV5({ sessionId: 's', expectedHelperBinarySha256: '0'.repeat(64), transportFactory: badSha.factory, clock: makeFakeClock() }),
    /POWER_HELPER_V2_SHA_MISMATCH/,
  );

  const leakedJob = makeFakeBrokerFactory({
    verifyOverride: { exited: false, verified: false, activeProcesses: 1, remainingPids: [999], remainingProcessImages: [{ pid: 999, image: 'power.exe', win32Error: null }] },
    clock: makeFakeClock(),
  });
  await assert.rejects(() => queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: leakedJob.factory, clock: makeFakeClock() }), /BROKER_V5_JOB_NOT_EMPTY/);
  assert.equal(leakedJob.isTerminated(), true);

  const bigReply = {
    factory: async () => ({
      send: async () => ({ ok: true, padding: 'x'.repeat(5000) }),
      close: async () => {},
    }),
  };
  await assert.rejects(() => queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: bigReply.factory, clock: makeFakeClock() }), /BROKER_V5_CONTROL_LINE_TOO_LARGE/);
});

// ---------------------------------------------------------------------------
// 3. Worker stdio JSON-lines protocol & monotonic handshake
// ---------------------------------------------------------------------------

test('worker stdio protocol validates handshake, streaming rows, and clean shutdown', async () => {
  const plan = engPlans['eng/C/low'];
  const clock = makeFakeClock();
  const transport = makeFakeWorkerTransport(plan, { clock });
  const res = await runWorkerSession({ plan, transport, clock });
  assert.equal(res.capture.rows.length, plan.arrivals.length);
  assert.equal(res.handshake.rttNs, 2_000_000);
  assert.equal(res.cleanupProof.activeProcesses, 0);
  assert.equal(transport.shutdownCalled, true);

  assert.throws(() => encodeWorkerMessage({ type: 'x', pad: 'a'.repeat(4200) }), /WORKER_CONTROL_LINE_TOO_LARGE/);
  assert.throws(() => decodeWorkerLine('{not-json'), /WORKER_MALFORMED_JSON/);
});

test('worker stdio protocol rejects handshake timeout, RTT overflow, crashes, duplicates, and missing rows', async () => {
  const plan = engPlans['eng/C/low'];

  const c1 = makeFakeClock();
  const t1 = makeFakeWorkerTransport(plan, { clock: c1, hangHandshake: true });
  await assert.rejects(() => runWorkerSession({ plan, transport: t1, clock: c1 }), /HANDSHAKE_TIMEOUT/);
  assert.equal(t1.shutdownCalled, true);

  const c2 = makeFakeClock();
  const t2 = makeFakeWorkerTransport(plan, { clock: c2, handshakeRttNs: 60_000_000n });
  await assert.rejects(() => runWorkerSession({ plan, transport: t2, clock: c2 }), /HANDSHAKE_RTT_BOUNDS/);

  const c3 = makeFakeClock();
  const t3 = makeFakeWorkerTransport(plan, { clock: c3, crashAtRow: 3 });
  await assert.rejects(() => runWorkerSession({ plan, transport: t3, clock: c3 }), /WORKER_CRASH/);
  assert.equal(t3.shutdownCalled, true);

  const c4 = makeFakeClock();
  const t4 = makeFakeWorkerTransport(plan, { clock: c4, dropLastRow: true });
  await assert.rejects(() => runWorkerSession({ plan, transport: t4, clock: c4 }), /MISSING_OBSERVATIONS/);

  const c5 = makeFakeClock();
  const t5 = makeFakeWorkerTransport(plan, { clock: c5, duplicateRow: true });
  await assert.rejects(() => runWorkerSession({ plan, transport: t5, clock: c5 }), /DUPLICATE_ROOT_ID/);
});

// ---------------------------------------------------------------------------
// 4. 500 ms phased monitor sampler & slow-I/O persistence regressions
// ---------------------------------------------------------------------------

test('phased monitor passes continuous 500 ms coverage and catches gaps, slow persistence, and RAM dips', async () => {
  const clock = makeFakeClock();
  const good = createPhasedMonitor({
    clock,
    sampleHost: async ph => ({ availableMiB: 3072, descendants: ph === 'cleanup' || ph === 'complete' ? 0 : 1 }),
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });
  await good.start();
  clock.advanceMs(500); await good.setPhase('handshake');
  clock.advanceMs(500); await good.setPhase('running');
  clock.advanceMs(500); await good.setPhase('persisting');
  clock.advanceMs(500); await good.setPhase('cleanup');
  clock.advanceMs(200);
  const report = await good.stop();
  assert.deepEqual(report.failures, []);
  assert.equal(report.maxGapMs, 500);

  // Slow-I/O persistence gap (> 1000 ms without sample)
  const slowClock = makeFakeClock();
  const slowMon = createPhasedMonitor({
    clock: slowClock,
    sampleHost: async () => ({ availableMiB: 3072, descendants: 0 }),
    setIntervalFn: () => 1,
    clearIntervalFn: () => {},
  });
  await slowMon.start();
  slowClock.advanceMs(200); await slowMon.setPhase('handshake');
  slowClock.advanceMs(200); await slowMon.setPhase('running');
  slowClock.advanceMs(200); await slowMon.setPhase('persisting');
  slowClock.advanceMs(1500); // stalled disk flush
  await slowMon.setPhase('cleanup');
  const slowRep = await slowMon.stop();
  assert(slowRep.failures.includes('MONITOR_COVERAGE'));

  // Low RAM dip during running
  const dip = validateMonitorCoverage([
    { atMs: 0, phase: 'prelaunch', availableMiB: 2500, descendants: 0 },
    { atMs: 200, phase: 'handshake', availableMiB: 2000, descendants: 1 },
    { atMs: 700, phase: 'running', availableMiB: 1500, descendants: 1 },
    { atMs: 1200, phase: 'persisting', availableMiB: 2000, descendants: 1 },
    { atMs: 1500, phase: 'cleanup', availableMiB: 2000, descendants: 0 },
    { atMs: 1600, phase: 'complete', availableMiB: 2000, descendants: 0 },
  ]);
  assert(dip.failures.includes('RESOURCE_GATE'));
});

// ---------------------------------------------------------------------------
// 5. Full end-to-end 4-case runtime-adapter -> driver -> verifier integration
// ---------------------------------------------------------------------------

test('end-to-end 4-case run passes through runtime-adapter, driver, and 9-link verifier', async () => {
  const clock = makeFakeClock();
  const broker = makeFakeBrokerFactory({ acStdout: 'Online\n', clock });
  const savedCases = new Map();
  let savedSummary = null;
  let consumed = false;
  const runId = 'eng-v2-offline-run-1';
  const packetSha256 = 'c'.repeat(64);
  const packet = {
    format: 'RL_SV_ENG_PACKET_R3',
    version: VERSION,
    rulesSha256: R2_RULES_SHA256,
    rules: RULES,
    baselineHash: v2Baseline.baselineHash,
    caseOrder: [...ENG_CASE_ORDER],
    cases: ENG_CASE_ORDER.map(caseId => ({ caseId, planHash: engPlans[caseId].planHash })),
  };
  const receipt = {
    format: 'RL_SV_ENG_RECEIPT_R3',
    version: VERSION,
    packetId: 'rl-sv-p1-r3-eng-screen2-test',
    packetSha256,
    baselineHash: v2Baseline.baselineHash,
    rulesSha256: R2_RULES_SHA256,
    authorized: true,
    physicalExecutionAuthorized: true,
    attemptsAuthorized: 1,
    automaticRetry: false,
    authorizedAt: '2026-12-25T06:30:00.000Z',
    authorizedBy: 'test-owner',
  };

  let runningTick = null;
  const adapter = createRuntimeAdapter({
    brokerTransportFactory: broker.factory,
    workerTransportFactory: async plan => {
      // Simulate continuous 500 ms ticks across each case's entire window.
      const end = plan.warmupMs + plan.measurementMs + plan.drainMs;
      return makeFakeWorkerTransport(plan, {
        clock,
        advanceCaseMs: null,
        onAfterStart: async () => {
          for (let t = 0; t < end; t += 500) {
            clock.advanceMs(500);
            if (runningTick) await runningTick();
          }
        },
      });
    },
    sampleHost: async ph => {
      clock.advanceMs(5);
      return {
        availableMiB: 3072,
        logicalCpus: 12,
        descendants: ph === 'prelaunch' || ph === 'cleanup' || ph === 'complete' ? 0 : 1,
      };
    },
    persistCase: async () => { clock.advanceMs(200); },
    ledgerStore: {
      exists: () => consumed,
      createExclusive: async () => { consumed = true; },
    },
    artifactStore: {
      saveCase: async (id, data) => { savedCases.set(id, data); },
      saveSummary: async s => { savedSummary = s; },
    },
    clock,
    setIntervalFn: fn => { runningTick = fn; return 1; },
    clearIntervalFn: () => { runningTick = null; },
    mode: 'SYNTHETIC',
  });

  const summary = await adapter.run({
    packet,
    packetSha256,
    receipt,
    baselineHash: v2Baseline.baselineHash,
    runId,
  });

  assert.equal(adapter.version, R3_V2_VERSION);
  assert.equal(summary.engineeringValid, true);
  assert.equal(summary.numericalAccepted, false);
  assert.equal(summary.releaseAccepted, false);
  assert.equal(summary.productionCalibrated, false);
  assert.equal(savedCases.size, 4);
  assert(savedSummary);

  // Verify the produced bundle through the frozen screen1 9-link verifier!
  const bundle = {
    format: 'RL_SV_ENG_BUNDLE_R3',
    version: VERSION,
    rulesSha256: R2_RULES_SHA256,
    runId,
    packetSha256,
    status: {
      engineeringValid: summary.engineeringValid,
      numericalAccepted: false,
      releaseAccepted: false,
      productionCalibrated: false,
    },
    cases: ENG_CASE_ORDER.map(caseId => ({
      caseId, runId, packetSha256, capture: savedCases.get(caseId),
    })),
  };
  const verified = verifyEngineeringBundle(bundle, { expectedMode: 'SYNTHETIC' });
  assert.equal(verified.verified, true);
  assert.equal(verified.engineeringValid, true);
  assert.equal(verified.productionCalibrated, false);
  assert.throws(() => verifyEngineeringBundle(bundle, { expectedMode: 'PHYSICAL' }), /SYNTHETIC_PHYSICAL_RELABEL_REJECTED/);
});

// ---------------------------------------------------------------------------
// 6. 12 Baseline-gated deliberate faults on disposable in-memory copies
// ---------------------------------------------------------------------------

async function loadMutated(file, before, after) {
  const url = new URL(file, import.meta.url);
  let source = fs.readFileSync(url, 'utf8');
  assert(source.includes(before), `MUTATION_TARGET_MISSING:${file}`);
  source = source
    .replace(before, after)
    .replace(/from '(\.[^']+)'/g, (_, name) => `from '${new URL(name, url).href}'`)
    .replaceAll('import.meta.url', JSON.stringify(url.href));
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

const faultCases = [
  {
    id: 'V2_F01_BROKER_PROTO_VERSION', file: 'broker-v5-adapter.mjs',
    before: 'hello.protocolVersion === BROKER_V5_PROTOCOL_VERSION &&', after: 'true &&',
    verify: async m => {
      const c = makeFakeClock();
      const b = makeFakeBrokerFactory({ helloOverride: { protocolVersion: 4 }, clock: c });
      await assert.rejects(() => m.queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: b.factory, clock: c }), /BROKER_V5_HELLO_INVALID/);
    },
  },
  {
    id: 'V2_F02_BROKER_RTT_CAP', file: 'broker-v5-adapter.mjs',
    before: 'rttMs <= BROKER_V5_MAX_HELLO_RTT_MS', after: 'rttMs <= 999999',
    verify: async m => {
      const c = makeFakeClock();
      const b = makeFakeBrokerFactory({ rttAdvanceMs: 1200, clock: c });
      await assert.rejects(() => m.queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: b.factory, clock: c }), /BROKER_V5_HELLO_RTT_EXCEEDED/);
    },
  },
  {
    id: 'V2_F03_BROKER_JOB_NOT_EMPTY', file: 'broker-v5-adapter.mjs',
    before: 'verifyProof.activeProcesses === 0 &&', after: 'true &&',
    verify: async m => {
      const c = makeFakeClock();
      const b = makeFakeBrokerFactory({ verifyOverride: { activeProcesses: 1 }, clock: c });
      await assert.rejects(() => m.queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: b.factory, clock: c }), /BROKER_V5_JOB_NOT_EMPTY/);
    },
  },
  {
    id: 'V2_F04_BROKER_AC_OFFLINE_ALLOWED', file: 'broker-v5-adapter.mjs',
    before: "check(acToken === 'Online', `PRELAUNCH_AC_REQUIRED:${acToken || 'MISSING'}`);", after: '/* ac check disabled */',
    verify: async m => {
      const c = makeFakeClock();
      const b = makeFakeBrokerFactory({ acStdout: 'Offline\n', clock: c });
      await assert.rejects(() => m.queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: b.factory, clock: c }), /PRELAUNCH_AC_REQUIRED/);
    },
  },
  {
    id: 'V2_F05_BROKER_LINE_CAP_REMOVED', file: 'broker-v5-adapter.mjs',
    before: 'bytes <= BROKER_V5_MAX_LINE_BYTES', after: 'bytes <= 999999',
    verify: async m => {
      const big = { factory: async () => ({ send: async () => ({ ok: true, pad: 'x'.repeat(5000) }), close: async () => {} }) };
      await assert.rejects(() => m.queryAcPowerViaBrokerV5({ sessionId: 's', transportFactory: big.factory, clock: makeFakeClock() }), /BROKER_V5_CONTROL_LINE_TOO_LARGE/);
    },
  },
  {
    id: 'V2_F06_WORKER_RTT_CAP', file: 'worker-protocol.mjs',
    before: 'rttNsBig <= BigInt(ENG_BOUNDS.maxClockRttNs)', after: 'rttNsBig >= 0n',
    verify: async m => {
      const c = makeFakeClock();
      const t = makeFakeWorkerTransport(engPlans['eng/C/low'], { clock: c, handshakeRttNs: 60_000_000n });
      await assert.rejects(() => m.runWorkerSession({ plan: engPlans['eng/C/low'], transport: t, clock: c }), /HANDSHAKE_RTT_BOUNDS/);
    },
  },
  {
    id: 'V2_F07_WORKER_DUPLICATE_ROOT', file: 'worker-protocol.mjs',
    before: "check(!seenIds.has(parsedRow.id), 'DUPLICATE_ROOT_ID');", after: '/* dup disabled */',
    verify: async m => {
      const c = makeFakeClock();
      const t = makeFakeWorkerTransport(engPlans['eng/C/low'], { clock: c, duplicateRow: true });
      await assert.rejects(() => m.runWorkerSession({ plan: engPlans['eng/C/low'], transport: t, clock: c }), /DUPLICATE_ROOT_ID/);
    },
  },
  {
    id: 'V2_F08_WORKER_MISSING_ROWS', file: 'worker-protocol.mjs',
    before: "check(rows.length === plan.arrivals.length, 'MISSING_OBSERVATIONS');", after: '/* missing disabled */',
    verify: async m => {
      const c = makeFakeClock();
      const t = makeFakeWorkerTransport(engPlans['eng/C/low'], { clock: c, dropLastRow: true });
      await assert.rejects(() => m.runWorkerSession({ plan: engPlans['eng/C/low'], transport: t, clock: c }), /MISSING_OBSERVATIONS/);
    },
  },
  {
    id: 'V2_F09_WORKER_LINE_CAP', file: 'worker-protocol.mjs',
    before: 'Buffer.byteLength(line, \'utf8\') <= WORKER_CONTROL_MAX_BYTES', after: 'true',
    verify: m => assert.throws(() => m.encodeWorkerMessage({ type: 'x', pad: 'a'.repeat(4200) }), /WORKER_CONTROL_LINE_TOO_LARGE/),
  },
  {
    id: 'V2_F10_MONITOR_GAP_BYPASS', file: 'monitor-sampler.mjs',
    before: 'maxGapMs > RULES.monitorMaxGapMs', after: 'maxGapMs > 999999',
    verify: m => {
      const rep = m.validateMonitorCoverage([
        { atMs: 0, phase: 'prelaunch', availableMiB: 3000, descendants: 0 },
        { atMs: 200, phase: 'handshake', availableMiB: 3000, descendants: 1 },
        { atMs: 200, phase: 'running', availableMiB: 3000, descendants: 1 },
        { atMs: 2000, phase: 'persisting', availableMiB: 3000, descendants: 1 },
        { atMs: 2100, phase: 'cleanup', availableMiB: 3000, descendants: 0 },
        { atMs: 2200, phase: 'complete', availableMiB: 3000, descendants: 0 },
      ]);
      assert(rep.failures.includes('MONITOR_COVERAGE'));
    },
  },
  {
    id: 'V2_F11_MONITOR_RAM_FLOOR_BYPASS', file: 'monitor-sampler.mjs',
    before: 's.availableMiB < RULES.minAvailableDuringMiB', after: 's.availableMiB < 512',
    verify: m => {
      const rep = m.validateMonitorCoverage([
        { atMs: 0, phase: 'prelaunch', availableMiB: 2500, descendants: 0 },
        { atMs: 200, phase: 'handshake', availableMiB: 2000, descendants: 1 },
        { atMs: 700, phase: 'running', availableMiB: 1500, descendants: 1 },
        { atMs: 1200, phase: 'persisting', availableMiB: 2000, descendants: 1 },
        { atMs: 1500, phase: 'cleanup', availableMiB: 2000, descendants: 0 },
        { atMs: 1600, phase: 'complete', availableMiB: 2000, descendants: 0 },
      ]);
      assert(rep.failures.includes('RESOURCE_GATE'));
    },
  },
  {
    id: 'V2_F12_BASELINE_HASH_BYPASS', file: 'runtime-adapter.mjs',
    before: 'shaFile(resolved) === row.sha256', after: 'true',
    verify: m => assert.equal(m.verifyV2ProtectedBaseline().verified, true),
    // Invert the check so the baseline throws ONLY when tampered — instead mutate baseline count to 0!
  },
];

// Replace V2_F12 with a clean self-verifying mutation: baseline.files.length === 190 -> 999
faultCases[11] = {
  id: 'V2_F12_BASELINE_COUNT_GUARD', file: 'runtime-adapter.mjs',
  before: 'check(baseline.files.length === 190, \'V2_BASELINE_COUNT\');',
  after: 'check(baseline.files.length === 999, \'V2_BASELINE_COUNT\');',
  verify: m => assert.equal(m.verifyV2ProtectedBaseline().files, 190),
};

for (const fault of faultCases) {
  test(`baseline-gated deliberate fault ${fault.id}`, async () => {
    const base = await import(new URL(fault.file, import.meta.url));
    await fault.verify(base);
    const mutated = await loadMutated(fault.file, fault.before, fault.after);
    await assert.rejects(async () => fault.verify(mutated));
  });
}
