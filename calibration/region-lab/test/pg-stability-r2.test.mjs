// Additive synthetic test suite for postgres-stability-r2 (bounded 18-cell diagnostic on frozen M3 V3 runtime).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVirtualClock, createFakeBrokerV4Process } from './lp1-native-fixtures.mjs';
import { PG_STABILITY_SHA, hash, loadPacket, plans } from '../lib/pg-stability-core.mjs';
import { PG_BIN } from '../lib/pg-stability-native.mjs';
import { Win32JobBrokerClientV5 } from '../lib/timing-r2-win32-broker-client-v5.mjs';
import { TIMING_R2_SHA } from '../lib/timing-r2-core.mjs';
import {
  FROZEN_PG_R2_BINARIES,
  PG_R2_NAMESPACE,
  PRESERVED_PG_R2_ARTIFACTS,
  ROOT,
  createPgR2TestBinding,
  pgBinaryHashes,
  pgStabilityR2ExpectedInventory,
  preparePgR2PhysicalBinding,
  validatePgR2Proposal,
} from '../lib/pg-stability-r2-binding.mjs';
import {
  PgR2BrokerHostSampler,
  PgR2NonEarlyTimerAdapter,
  pgR2RuntimeProofReasons,
  summarizePgCellR2,
} from '../lib/pg-stability-r2-runtime.mjs';
import { runPgDiagnosticR2 } from '../lib/pg-stability-r2-campaign.mjs';
import { verifyPgSavedRunR2 } from '../lib/pg-stability-r2-verifier.mjs';
import { executePgR2Cli } from '../postgres-stability-r2.mjs';

const ORIGIN = 1796313160000;
const [helperSha, , pacerSha] = Object.values(FROZEN_PG_R2_BINARIES);
const memory = () => ({ availableMiB: 4096, logicalCpus: 12 });

function makeSyntheticRawPgCell(plan, { runId = 'pg-stability-r2-synth', pacerOverride = {}, brokerOverride = {} } = {}) {
  const anchor = 1000;
  const clients = [];
  const queries = [];
  const admitted = [];
  const events = [];
  const seqByConn = { c1: 0, c2: 0 };
  const connCursor = { c1: 0, c2: 0 };
  const queryDuration = plan.cell.query === 'sleep' ? 10 : 0.5;

  for (const r of plan.roots) {
    const scheduledParent = anchor + r.scheduledMs;
    const sentParent = scheduledParent + 1.25;
    const connId = r.id % 2 === 0 ? 'c1' : 'c2';
    const seq = ++seqByConn[connId];
    const recv = Math.ceil(Math.max(r.scheduledMs + 1.5, connCursor[connId] + 0.25) * 4) / 4;
    const acqBegin = recv + 0.25;
    const poolAcq = Math.max(acqBegin + 0.25, connCursor[connId] + 0.25);
    const acqEnd = poolAcq + 0.25;
    const qBegin = acqEnd + 0.25;
    const qEnd = qBegin + queryDuration;
    const relBegin = qEnd + 0.25;
    const relEnd = relBegin + 0.25;
    connCursor[connId] = relEnd;
    const doneParent = Math.min(anchor + 17999, Math.max(sentParent + queryDuration, anchor + relEnd));

    clients.push({
      id: r.id,
      scheduledParent,
      sentParent,
      clientTerminalParent: Math.min(doneParent, scheduledParent + 999),
      status: 'success',
    });
    admitted.push(r.id);
    events.push({ type: 'acquire', workerGeneration: 'worker-generation-1', connectionId: connId, acquisitionSequence: seq, atWorker: poolAcq });
    events.push({ type: 'release', workerGeneration: 'worker-generation-1', connectionId: connId, acquisitionSequence: seq, atWorker: relBegin + 0.125 });
    queries.push({
      runId,
      cellId: plan.cell.cellId,
      rootId: r.id,
      jobId: `r${r.id}`,
      workerGeneration: 'worker-generation-1',
      connectionId: connId,
      acquisitionSequence: seq,
      outcome: 'success',
      receivedWorker: recv,
      acquireBeginWorker: acqBegin,
      poolAcquireEventWorker: poolAcq,
      acquireEndWorker: acqEnd,
      queryBeginWorker: qBegin,
      queryEndWorker: qEnd,
      releaseBeginWorker: relBegin,
      releaseEndWorker: relEnd,
      doneParent,
    });
  }

  const endParent = Math.max(anchor + 18000, ...queries.map((q) => q.doneParent + 1));
  const workerClockEnd = Math.max(...queries.map((q) => q.releaseEndWorker)) + 5;
  const mem = [];
  for (let ms = 100; ms <= endParent - anchor; ms += 1000) {
    mem.push({ elapsedMs: ms, availableMiB: 3600, acPower: true, parentRssMiB: 90, workerRssMiB: 60 });
  }
  return {
    parentTimeOrigin: ORIGIN,
    workerTimeOrigin: ORIGIN,
    kind: 'synthetic-pg-stability-r1',
    proposalSha256: PG_STABILITY_SHA,
    runId,
    workerGeneration: 'worker-generation-1',
    cellId: plan.cell.cellId,
    planSha256: plan.sha256,
    prewarm: { queryCount: 2, connectionIds: ['c1', 'c2'] },
    anchorParent: anchor,
    beginRoundTripMs: 1.5,
    endParent,
    workerClockEnd,
    clients,
    queries,
    admitted,
    events,
    memory: mem,
    poolErrors: [],
    openJobs: 0,
    cleanupComplete: true,
    outstandingPeak: 4,
    admittedPeak: 2,
    collectorFailure: null,
    pacerRearms: 0,
    highResPacer: {
      mode: 'high-res-waitable-timer-pipe-v1',
      binarySha256: pacerSha,
      pid: 12345,
      started: true,
      closed: true,
      exited: true,
      exitCode: 0,
      signal: null,
      timedOut: false,
      cutoffEpoch: ORIGIN + endParent + 5000,
      beforeCurRes100ns: 156250,
      afterCurRes100ns: 156250,
      globalTimerResUnchanged: true,
      armedCount: plan.roots.length + 20,
      firedCount: plan.roots.length + 18,
      cancelledCount: 2,
      pendingBeforeClose: 0,
      pendingCount: 0,
      helperFiredCount: plan.roots.length + 18,
      helperCancelledCount: 2,
      helperActiveRemaining: 0,
      faults: [],
      cleanupComplete: true,
      ...pacerOverride,
    },
    hostBroker: {
      cleanupComplete: true,
      cutoffEpoch: ORIGIN + endParent + 5000,
      shutdown: { exited: true, exitCode: 0, cleanupComplete: true, inBudgetVerified: true, unresolvedJobIds: [] },
      unresolvedContainers: 0,
      faults: [],
      brokerPid: 23456,
      ...brokerOverride,
    },
  };
}

test('PGR2-01 PgR2NonEarlyTimerAdapter rearms early callbacks so now() >= targetMs and supports cancellation', () => {
  let t = 100;
  let nextId = 0;
  const queued = [];
  const fakePacer = {
    setTimer: (fn, ms) => {
      const id = ++nextId;
      queued.push({ id, fn, ms, cancelled: false });
      return id;
    },
    clearTimer: (id) => {
      const item = queued.find((q) => q.id === id);
      if (item) item.cancelled = true;
    },
  };
  const adapter = new PgR2NonEarlyTimerAdapter({ pacer: fakePacer, now: () => t });
  const firedAt = [];
  adapter.setTimer(() => firedAt.push(t), 10); // target = 110
  const cancelHandle = adapter.setTimer(() => firedAt.push(-1), 20);
  adapter.clearTimer(cancelHandle);

  // Simulate pacer waking 0.2 ms early at t = 109.8 -> must NOT fire yet, must rearm!
  t = 109.8;
  queued[0].fn();
  assert.equal(firedAt.length, 0);
  assert.equal(adapter.rearmCount, 1);
  assert.equal(queued.length, 3); // original 2 + 1 rearm

  // Now advance to t = 110.4 -> rearm fires and delivers callback at >= target (110).
  t = 110.4;
  queued[2].fn();
  assert.deepEqual(firedAt, [110.4]);
  // Cancelled timer stays cancelled even if invoked.
  assert.equal(queued[1].cancelled, true);
});

test('PGR2-02 PgR2BrokerHostSampler executes preflight + 19 periodic samples via Broker V5 without HOST_TICK/DUPLICATE_TICK', async () => {
  const clock = createVirtualClock(20000);
  const receipt = { proposalSha256: TIMING_R2_SHA, stageAEngineeringAuthorized: true, stageBCompilationAndNativeAuthorized: false };
  const binding = createPgR2TestBinding({
    createPacer: () => {
      throw new Error('NO_PACER');
    },
    createBroker: (opts) =>
      new Win32JobBrokerClientV5({
        ...opts,
        receipt,
        syntheticTransport: true,
        mode: 'power-status-v2',
        expectedHelperBinarySha256: helperSha,
        transportFactory: () => {
          const child = createFakeBrokerV4Process({ helperSha, advanceClock: clock.advance });
          const emit = child.stdout.emit;
          child.stdout.emit = function (type, bytes) {
            if (type === 'data') {
              const msg = JSON.parse(Buffer.from(bytes).toString());
              if (msg.type === 'hello-ack') {
                msg.protocolVersion = 6;
                msg.brokerVersion = 5;
                msg.helperDetachedNoConsoleLaunch = true;
                msg.remainingProcessImageTelemetrySupported = true;
                bytes = Buffer.from(JSON.stringify(msg) + '\n');
              }
            }
            return Reflect.apply(emit, this, [type, bytes]);
          };
          return child;
        },
      }),
  });

  const sampler = new PgR2BrokerHostSampler(binding, {
    generation: 'pg-r2-test-cell',
    readMemory: memory,
    now: clock.now,
    timeOrigin: ORIGIN,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  await sampler.start();
  const pre = await sampler.sampleHost({ preflight: true });
  assert.equal(pre.valid, true);
  assert.equal(pre.acPower, true);
  for (let i = 1; i <= 19; i++) {
    const s = await sampler.sampleHost({ preflight: false });
    assert.equal(s.valid, true, 'tick ' + i);
    assert.equal(s.acPower, true);
  }
  const proof = await sampler.close({ cleanupDeadlineEpochMs: ORIGIN + clock.now() + 5000 });
  assert.equal(proof.cleanupComplete, true);
  assert.equal(proof.shutdown.exitCode, 0);
  assert.equal(proof.unresolvedContainers, 0);
});

test('PGR2-03 summarizePgCellR2 accepts valid synthetic cell and rejects pacer/broker proof contradictions', () => {
  const packet = loadPacket();
  const p = plans(packet)[0];
  const raw = makeSyntheticRawPgCell(p);
  const ok = summarizePgCellR2(raw, p, packet, { expectedPacerBinarySha256: pacerSha });
  assert.equal(ok.validity.valid, true, JSON.stringify(ok.validity.reasons));
  assert.equal(ok.r2RuntimeProof.valid, true);

  const cases = [
    ['missing pacer', (x) => delete x.highResPacer],
    ['pacer exit non-zero', (x) => (x.highResPacer.exitCode = 6)],
    ['global res changed', (x) => (x.highResPacer.globalTimerResUnchanged = false)],
    ['afterRes drift', (x) => (x.highResPacer.afterCurRes100ns = 5000)],
    ['helper active remain', (x) => (x.highResPacer.helperActiveRemaining = 1)],
    ['pacer sha mismatch', (x) => (x.highResPacer.binarySha256 = '0'.repeat(64))],
    ['missing hostBroker', (x) => delete x.hostBroker],
    ['hostBroker exit non-zero', (x) => (x.hostBroker.shutdown.exitCode = 1)],
    ['hostBroker unresolved', (x) => (x.hostBroker.unresolvedContainers = 1)],
  ];
  for (const [label, fn] of cases) {
    const copy = structuredClone(raw);
    fn(copy);
    const res = summarizePgCellR2(copy, p, packet, { expectedPacerBinarySha256: pacerSha });
    assert.equal(res.validity.valid, false, 'must reject: ' + label);
    assert.equal(res.r2RuntimeProof.valid, false, 'r2RuntimeProof must be false: ' + label);
  }
  // Physical raw without pacer pid must fail.
  const phys = structuredClone(raw);
  phys.kind = 'physical-pg-stability-r1';
  phys.highResPacer.pid = null;
  assert(pgR2RuntimeProofReasons(phys).includes('r2 pacer pid missing'));
});

test('PGR2-04 insufficient RAM or occupied port 55470 refuses before consuming attempt or starting PostgreSQL', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-pgr2-pre-'));
  try {
    const b = createPgR2TestBinding({
      createBroker: () => {
        throw new Error('NO_BROKER');
      },
      createPacer: () => {
        throw new Error('NO_PACER');
      },
    });
    const commonDeps = {
      output: tmp,
      runId: 'pg-stability-r2-precheck',
      packageSha: 'a'.repeat(64),
      inventory: 'b'.repeat(64),
      nativeRuntime: async () => ({}),
      preflight: async () => {
        throw new Error('MUST_NOT_RUN');
      },
      startCluster: async () => {
        throw new Error('MUST_NOT_START_PG');
      },
      collect: async () => {
        throw new Error('MUST_NOT_COLLECT');
      },
      abortCleanup: async () => ({ cleanupComplete: true }),
      sourceStable: () => true,
      pause: async () => {},
    };

    const lowRam = await runPgDiagnosticR2(b, {
      dependencies: { ...commonDeps, readHost: () => ({ availableMiB: 2000, logicalCpus: 12 }), portFree: async () => true },
    });
    assert.equal(lowRam.attemptConsumed, false);
    assert.equal(lowRam.reason, 'HOST_BEFORE_NATIVE');
    assert.equal(fs.readdirSync(tmp).length, 0);

    const busyPort = await runPgDiagnosticR2(b, {
      dependencies: { ...commonDeps, readHost: memory, portFree: async () => false },
    });
    assert.equal(busyPort.attemptConsumed, false);
    assert.equal(busyPort.reason, 'DIAGNOSTIC_PORT_OCCUPIED');
    assert.equal(fs.readdirSync(tmp).length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PGR2-05 full 18-cell synthetic runPgDiagnosticR2 + verifyPgSavedRunR2 pass and catch tampering', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-pgr2-18cell-'));
  try {
    let clusterStopped = false;
    const b = createPgR2TestBinding({
      createBroker: () => {
        throw new Error('NO_REAL_BROKER');
      },
      createPacer: () => {
        throw new Error('NO_REAL_PACER');
      },
    });
    const report = await runPgDiagnosticR2(b, {
      dependencies: {
        output: tmp,
        runId: 'pg-stability-r2-synth-18',
        packageSha: 'a'.repeat(64),
        inventory: 'b'.repeat(64),
        readHost: memory,
        portFree: async () => true,
        nativeRuntime: async () => ({ node: process.version, pg: 'synthetic', postgres: 'PostgreSQL 17 synthetic' }),
        preflight: async () => ({ valid: true, acPower: true, availableMiB: 3600, logicalCpus: 12, cleanupComplete: true }),
        startCluster: async () => ({
          config: { host: '127.0.0.1', port: 55470, user: 'sf_pgdiag', database: 'sf_pgdiag_r1' },
          stop: async () => {
            clusterStopped = true;
            return { stopped: true, listenerAbsent: true };
          },
        }),
        collect: async (p, { runId }) => makeSyntheticRawPgCell(p, { runId }),
        abortCleanup: async () => ({ cleanupComplete: true }),
        sourceStable: () => true,
        pause: async () => {},
      },
    });
    assert.equal(clusterStopped, true);
    assert.equal(report.classification, 'synthetic_stationary_candidate_only', JSON.stringify(report.issues));
    assert.equal(report.acceptance, false);
    assert.equal(report.stage8Complete, false);
    assert(fs.existsSync(path.join(tmp, PG_R2_NAMESPACE.ledger)));

    const verified = verifyPgSavedRunR2(report.runDirectory);
    assert.equal(verified.verified, true);
    assert.equal(verified.cellsVerified, 18);
    assert.equal(verified.files, 40); // reg + preflight + summaries + report + 18 plans + 18 raw

    // Tampering with a raw cell fails offline verification.
    const rawFile = path.join(report.runDirectory, 'raw', 'pg-stability-r1-sleep-40-seed6011.json');
    const orig = fs.readFileSync(rawFile);
    fs.writeFileSync(rawFile, orig.toString('utf8').replace('"exitCode": 0', '"exitCode": 6'));
    assert.throws(() => verifyPgSavedRunR2(report.runDirectory), /PG_STABILITY_R2_ARTIFACT_HASH/);
    fs.writeFileSync(rawFile, orig);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PGR2-06 live R2 proposal closure, 3 frozen M3 V3 binaries, PG17 binaries, and fail-closed pending registration', async () => {
  const basePacket = loadPacket();
  const pins = pgStabilityR2ExpectedInventory(ROOT);
  const pkg = {
    format: 'stressforge-pg-stability-r2-measurement-v1',
    executable: false,
    nativeExecutionAuthorized: false,
    attemptsAuthorized: 0,
    noGlobalTimerMutation: true,
    automaticRetry: false,
    runId: 'pg-stability-r2-20261203-screen1',
    parentProposalSha256: PG_STABILITY_SHA,
    validity: basePacket.validity,
    workload: basePacket.workload,
    plans: plans(basePacket),
    namespace: PG_R2_NAMESPACE,
    frozenNativeBinaries: FROZEN_PG_R2_BINARIES,
    preservedArtifacts: PRESERVED_PG_R2_ARTIFACTS,
    postgresBinaries: { directory: PG_BIN, sha256: pgBinaryHashes(PG_BIN) },
    sourcePins: pins,
    inventorySha256: hash(pins),
  };
  assert.equal(validatePgR2Proposal(pkg, { root: ROOT }).verified, true);

  // Pending registration & missing receipt fail closed.
  assert.throws(() => preparePgR2PhysicalBinding({ root: ROOT }), /PG_STABILITY_R2_PHYSICAL_REGISTRATION_PENDING/);
  const r = await executePgR2Cli(['--measure']);
  assert.equal(r.exitCode, 2);
  assert.equal(r.pgR2AttemptConsumed, false);
  assert(!fs.existsSync(path.join(ROOT, PG_R2_NAMESPACE.receipt)));
  assert(!fs.existsSync(path.join(ROOT, PG_R2_NAMESPACE.output, PG_R2_NAMESPACE.ledger)));
});
