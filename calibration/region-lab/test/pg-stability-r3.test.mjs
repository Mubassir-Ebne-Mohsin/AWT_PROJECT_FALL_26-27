// Additive synthetic test suite for postgres-stability-r2 (bounded 18-cell diagnostic on frozen M3 V3 runtime).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createVirtualClock, createFakeBrokerV4Process } from './lp1-native-fixtures.mjs';
import { PG_STABILITY_SHA, hash, loadPacket, plans } from '../lib/pg-stability-core.mjs';
import { PG_BIN, fileHash as fileHashForFixture } from '../lib/pg-stability-native.mjs';
import { Win32JobBrokerClientV5 } from '../lib/timing-r2-win32-broker-client-v5.mjs';
import { TIMING_R2_SHA } from '../lib/timing-r2-core.mjs';
import {
  FROZEN_PG_R2_BINARIES,
  PG_R2_NAMESPACE,
  PRESERVED_PG_R2_ARTIFACTS,
  ROOT,
  createPgR2TestBinding,
  pgBinaryHashes,
  pgStabilityR3ExpectedInventory,
  preparePgR2PhysicalBinding,
  validatePgR2Proposal,
} from '../lib/pg-stability-r3-binding.mjs';
import {
  PgR2BrokerHostSampler,
  PgR2NonEarlyTimerAdapter,
  pgR2RuntimeProofReasons,
  summarizePgCellR2,
} from '../lib/pg-stability-r3-runtime.mjs';
import { runPgDiagnosticR2 } from '../lib/pg-stability-r3-campaign.mjs';
import { verifyPgSavedRunR2 } from '../lib/pg-stability-r3-verifier.mjs';
import { executePgR2Cli } from '../postgres-stability-r3.mjs';

const ORIGIN = 1796313160000;
const [helperSha, , pacerSha] = Object.values(FROZEN_PG_R2_BINARIES);
const memory = () => ({ availableMiB: 4096, logicalCpus: 12 });

function makeSyntheticRawPgCell(plan, { runId = 'pg-stability-r3-synth', pacerOverride = {}, brokerOverride = {} } = {}) {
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
      runId: 'pg-stability-r3-precheck',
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
        runId: 'pg-stability-r3-synth-18',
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
    assert.equal(verified.files, 41); // reg + preflight + summaries + report + 18 plans + 18 raw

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
  const pins = pgStabilityR3ExpectedInventory(ROOT);
  const pkg = {
    format: 'stressforge-pg-stability-r3-measurement-v1',
    executable: false,
    nativeExecutionAuthorized: false,
    attemptsAuthorized: 0,
    noGlobalTimerMutation: true,
    automaticRetry: false,
    runId: 'pg-stability-r3-20261203-screen1',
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

import {assertPgR2Preflight} from '../lib/pg-stability-r2v2-guards.mjs';
import {enforcePgR2HostSample} from '../lib/pg-stability-r3-runtime.mjs';

function correctedDeps(tmp,extra={}){return{output:tmp,runId:'pg-stability-r3-correction-test',packageSha:'a'.repeat(64),inventory:'b'.repeat(64),readHost:memory,portFree:async()=>true,nativeRuntime:async()=>({synthetic:true}),preflight:async()=>({valid:true,acPower:true,cleanupComplete:true,availableMiB:4096,logicalCpus:12}),startCluster:async()=>({config:{},stop:async()=>({stopped:true,listenerAbsent:true})}),collect:async(p,o)=>makeSyntheticRawPgCell(p,{runId:o.runId}),abortCleanup:async()=>({cleanupComplete:true}),sourceStable:()=>true,pause:async()=>{},...extra};}
const correctedBinding=()=>createPgR2TestBinding({createBroker:()=>{throw Error('NO_NATIVE');},createPacer:()=>{throw Error('NO_NATIVE');}});
async function disposable(fn){const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sf-pgr2-corrected-'));try{return await fn(tmp);}finally{assert(fs.realpathSync(tmp).startsWith(fs.realpathSync(os.tmpdir())+path.sep));fs.rmSync(tmp,{recursive:true,force:false});}}
function advanceClock(){let t=0,id=0;const timers=new Map();return{now:()=>t,timeOrigin:1796313160000,setTimer:(fn,ms)=>{const n=++id;timers.set(n,{fn,at:t+Math.max(0,ms)});return n;},clearTimer:n=>timers.delete(n),async drive(p){let done=false,value,error;p.then(v=>{done=true;value=v;},e=>{done=true;error=e;});for(let i=0;i<100&&!done;i++){for(let j=0;j<200;j++)await Promise.resolve();if(done)break;const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];assert(next,'no timer while pending');timers.delete(next[0]);t=next[1].at;next[1].fn();}assert(done,'virtual campaign did not settle');if(error)throw error;return value;}};}

test('FIX-1 hung preflight, collection and startup respect watchdog and common cleanup cutoff',async()=>{
 for(const phase of ['preflight','collect','startCluster'])await disposable(async tmp=>{
  const clock=advanceClock(),seen=[],d=correctedDeps(tmp,{...clock,[phase]:async()=>new Promise(()=>{}),abortCleanup:async opts=>{seen.push(opts.cleanupDeadlineEpochMs);return{cleanupComplete:true};}});
  const r=await clock.drive(runPgDiagnosticR2(correctedBinding(),{dependencies:d}));assert.equal(r.classification,'inconclusive');assert.match(r.reason,/WATCHDOG/);assert.equal(r.attemptConsumed,true);assert.equal(seen.length,1);assert.equal(seen[0],r.cleanupDeadlineEpochMs);assert.equal(r.artifacts.length,18);
  if(phase==='collect'){assert.equal(r.artifacts[0].executed,true);assert.equal(r.artifacts[0].rawUnavailable,true);assert.equal(r.artifacts[0].notExecuted,undefined);assert.equal(verifyPgSavedRunR2(r.runDirectory).verified,true);}
 });
});
test('FIX-2 hung cleanup is bounded, cannot claim success or get a fresh cluster cutoff',async()=>disposable(async tmp=>{
 const clock=advanceClock(),cuts=[];const r=await clock.drive(runPgDiagnosticR2(correctedBinding(),{dependencies:correctedDeps(tmp,{...clock,startCluster:async()=>({config:{},stop:async opts=>{cuts.push(opts.cleanupDeadlineEpochMs);return new Promise(()=>{});}}),collect:async()=>{throw Error('FAIL_COLLECTION');},abortCleanup:async opts=>{cuts.push(opts.cleanupDeadlineEpochMs);return new Promise(()=>{});}})}));
 assert.equal(r.classification,'inconclusive');assert.equal(r.abortProof.cleanupComplete,false);assert.equal(r.clusterCleanup.stopped,false);assert(cuts.every(c=>c===r.cleanupDeadlineEpochMs));assert.match(r.issues.join(','),/CLEANUP_DEADLINE/);
}));
test('FIX-3 executed wrong-lineage raw is retained, marked invalid and verified as inconclusive',async()=>disposable(async tmp=>{
 const r=await runPgDiagnosticR2(correctedBinding(),{dependencies:correctedDeps(tmp,{collect:async p=>makeSyntheticRawPgCell(p,{runId:'pg-stability-r3-foreign'})})});
 assert.equal(r.classification,'inconclusive');const a=r.artifacts[0];assert.equal(a.executed,true);assert.equal(a.invalidEvidence,true);assert.equal(a.notExecuted,undefined);assert(a.file);assert.equal(r.artifacts.filter(a=>a.notExecuted).length,17);assert.equal(fs.readdirSync(path.join(r.runDirectory,'raw')).length,1);assert.equal(verifyPgSavedRunR2(r.runDirectory).verified,true);
}));
test('FIX-4 returned raw remains in manifest after source-check failure',async()=>disposable(async tmp=>{
 let checks=0;const r=await runPgDiagnosticR2(correctedBinding(),{dependencies:correctedDeps(tmp,{sourceStable:()=>{if(++checks>=3)throw Error('SOURCE_CHECK_FAILED');return true;}})});
 assert.equal(r.classification,'inconclusive');assert.equal(r.artifacts[0].executed,true);assert(r.artifacts[0].file);const m=JSON.parse(fs.readFileSync(path.join(r.runDirectory,'manifest.json')));assert(m.files[r.artifacts[0].file]);
}));
test('FIX-5 saved preflight cannot be null, false, low-resource or failed detailed cleanup',async()=>disposable(async tmp=>{
 const r=await runPgDiagnosticR2(correctedBinding(),{dependencies:correctedDeps(tmp)}),reportPath=path.join(r.runDirectory,'report.json'),prePath=path.join(r.runDirectory,'preflight.json'),manifestPath=path.join(r.runDirectory,'manifest.json'),original=fs.readFileSync(reportPath),originalPre=fs.readFileSync(prePath),originalManifest=fs.readFileSync(manifestPath);
 assert.equal(verifyPgSavedRunR2(r.runDirectory).verified,true);
 for(const mutate of [p=>p.valid=false,p=>p.acPower=false,p=>p.acPower=null,p=>p.cleanupComplete=false,p=>p.availableMiB=2047,p=>p.logicalCpus=3,p=>p.hostBroker={cleanupComplete:false}]){
  const report=JSON.parse(original),manifest=JSON.parse(originalManifest);mutate(report.preflight);fs.writeFileSync(reportPath,JSON.stringify(report));fs.writeFileSync(prePath,JSON.stringify(report.preflight));manifest.files['report.json']=fileHashForFixture(reportPath);manifest.files['preflight.json']=fileHashForFixture(prePath);fs.writeFileSync(manifestPath,JSON.stringify(manifest));assert.throws(()=>verifyPgSavedRunR2(r.runDirectory),/PREFLIGHT/);
 }fs.writeFileSync(reportPath,original);fs.writeFileSync(prePath,originalPre);fs.writeFileSync(manifestPath,originalManifest);
}));
test('FIX-6 live preflight guard enforces detailed physical broker exit, ownership and host gates',()=>{
 const good={valid:true,acPower:true,cleanupComplete:true,availableMiB:4096,logicalCpus:12,hostBroker:{cleanupComplete:true,cutoffEpoch:ORIGIN+5000,unverifiedQueries:0,unresolvedContainers:0,faults:[],shutdown:{exited:true,exitCode:0,cleanupComplete:true,inBudgetVerified:true,unresolvedJobIds:[]}}};assert.equal(assertPgR2Preflight(good,{physical:true}),true);
 for(const mutate of [p=>delete p.hostBroker,p=>p.hostBroker.unverifiedQueries=1,p=>p.hostBroker.unresolvedContainers=1,p=>p.hostBroker.shutdown.exited=false,p=>p.hostBroker.shutdown.unresolvedJobIds=['owned'],p=>p.hostBroker.faults=['fault'],p=>p.hostBroker.cutoffEpoch=NaN]){const p=structuredClone(good);mutate(p);assert.throws(()=>assertPgR2Preflight(p,{physical:true}),/PREFLIGHT/);}
});
test('FIX-7 rearm exhaustion faults cell, never fires early and fences other timers',()=>{
 let t=0,id=0;const q=[],faults=[],fired=[];const a=new PgR2NonEarlyTimerAdapter({now:()=>t,onFault:r=>faults.push(r),pacer:{setTimer:fn=>{q.push(fn);return++id;},clearTimer:()=>{}}});a.setTimer(()=>fired.push('one'),10);a.setTimer(()=>fired.push('two'),12);const second=q.splice(1,1)[0];t=9;for(let i=0;i<7;i++)q.shift()();second();assert.equal(fired.length,0);assert.equal(faults.length,1);assert.equal(a.active.size,0);assert.match(a.fault,/REARM_EXHAUSTED/);assert.throws(()=>a.setTimer(()=>{},1),/FENCED/);
});
test('FIX-8 periodic helper failures, null AC and unverified cleanup are rejected with original details',()=>{
 const good={valid:true,cleanupComplete:true,acPower:true,reasons:[]};assert.equal(enforcePgR2HostSample(good),good);
 for(const bad of [{...good,valid:false,reasons:['HELPER_NONZERO_EXIT']},{...good,acPower:null},{...good,cleanupComplete:false}]){assert.throws(()=>enforcePgR2HostSample(bad),e=>e.hostSample===bad&&e.message.includes('PERIODIC_HOST_INVALID'));}
});
test('FIX-9 cancellation during non-consuming port check does not create ledger or start work',async()=>disposable(async tmp=>{
 const owner=new AbortController();let starts=0;const r=await runPgDiagnosticR2(correctedBinding(),{signal:owner.signal,dependencies:correctedDeps(tmp,{portFree:async()=>{owner.abort();return true;},preflight:async()=>{starts++;}})});assert.equal(r.attemptConsumed,false);assert.equal(starts,0);assert.equal(fs.readdirSync(tmp).length,0);
}));

import {getPgR2Context as correctedContext} from '../lib/pg-stability-r3-binding.mjs';
import {abortPgR2Resources as correctedAbort} from '../lib/pg-stability-r3-runtime.mjs';
test('FIX-10 owned startup handle is cleaned when startup never resolves',async()=>disposable(async tmp=>{
 const clock=advanceClock(),seen=[];const r=await clock.drive(runPgDiagnosticR2(correctedBinding(),{dependencies:correctedDeps(tmp,{...clock,startCluster:async(_id,_permit,opts)=>{const h={config:{},stop:async o=>{seen.push(o.cleanupDeadlineEpochMs);return{stopped:true,listenerAbsent:true};}};opts.onOwnedCluster(h);return new Promise(()=>{});}})}));assert.equal(r.classification,'inconclusive');assert.equal(seen.length,1);assert.equal(seen[0],r.cleanupDeadlineEpochMs);assert.equal(r.clusterCleanup.stopped,true);
}));
test('FIX-11 abort explicitly joins tracked workers and retains unverified termination',async()=>{
 const b=correctedBinding(),c=correctedContext(b);const good={exited:false,async terminate(){this.exited=true;}},bad={exited:false,async terminate(){throw Error('TERMINATION_FAILED');}};c.workers.add(good);c.workers.add(bad);const p=await correctedAbort(b,{cleanupDeadlineEpochMs:ORIGIN+5000});assert.equal(p.cleanupComplete,false);assert.equal(p.workers.length,2);assert.equal(c.workers.has(good),false);assert.equal(c.workers.has(bad),true);assert.equal(p.noOwnedResources,false);
});

import {startPgDiagnosticClusterV2} from '../lib/pg-stability-r2v2-native.mjs';
test('FIX-12 aborted pg_ctl cannot certify cleanup while its server may still start',async()=>{
 const workspace='C:\\fake\\work',files=new Map(),dirs=new Set([workspace]),calls=[],controller=new AbortController();let startupPending=false,owned;
 const fakeFs={mkdirSync:p=>dirs.add(p),realpathSync:p=>p,existsSync:p=>files.has(p)||dirs.has(p),writeFileSync:(p,bytes)=>files.set(p,bytes),readFileSync:p=>files.get(p)};
 const fakeExec=async(exe,args)=>{const name=path.basename(exe);calls.push([name,...args]);if(name==='initdb.exe'){dirs.add(args[1]);return{};}if(name==='pg_ctl.exe'&&args.includes('start')){startupPending=true;controller.abort();throw Object.assign(new Error('aborted pg_ctl'),{name:'AbortError'});}return{};};
 const start=Function('fs','path','exec','workspace','ensure','PG_STABILITY_SHA','PG_BIN','PG_DATABASE','portFree','ownedRuntimeDirectory','epoch','return ('+startPgDiagnosticClusterV2.toString()+');')(fakeFs,path,fakeExec,workspace,(v,m)=>{if(!v)throw Error(m);},'sha','C:\\fake\\bin',{},async()=>true,(base,id)=>path.join(base,id),()=>1000);
 await assert.rejects(start('pg-stability-r3-fake',{proposalSha256:'sha',measurementExecution:'explicitly_authorized'},{signal:controller.signal,onOwnedCluster:h=>{owned=h;}}),/aborted pg_ctl/);assert.equal(startupPending,true);assert(owned);await assert.rejects(owned.stop({cleanupDeadlineEpochMs:6000}),/START_UNRESOLVED/);assert.equal(calls.some(args=>args.includes('stop')),false);
});

import {collectPgR2Cell} from '../lib/pg-stability-r3-runtime.mjs';
test('FIX-13 production periodic wrapper aborts and preserves a failed helper sample',async()=>{
 const good={valid:true,cleanupComplete:true,acPower:true,reasons:[],availableMiB:4096,logicalCpus:12},bad={...good,valid:false,acPower:null,reasons:['HELPER_NONZERO_EXIT']};let n=0,caught=false;
 class Sampler{async start(){}async sampleHost(){return n++===0?good:bad;}async close(){return{cleanupComplete:true};}}
 const c={testOnly:false,receipt:{},workers:new Set(),createPacer:()=>({async start(){},async close(){return{cleanupComplete:true};},setTimer(){},clearTimer(){}}),registerPacer(){},unregisterPacer(){}};
 class Endpoint{constructor(){this.exited=true;}}
 const actual=Function('getPgR2Context','ensure','loadPacket','performance','PgR2BrokerHostSampler','PgR2NonEarlyTimerAdapter','PgWorkerEndpoint','collectPgCell','enforcePgR2HostSample','return ('+collectPgR2Cell.toString()+');')(()=>c,(v,m)=>{if(!v)throw Error(m);},loadPacket,performance,Sampler,PgR2NonEarlyTimerAdapter,Endpoint,async(_p,opts)=>{try{await opts.sampleHost();}catch(error){caught=true;assert.equal(error.hostSample,bad);assert(opts.signal.aborted);}return{cleanupComplete:true};},enforcePgR2HostSample);
 const raw=await actual({}, {cell:{position:1,repetition:1}},{runId:'pg-stability-r3-fake',database:{}});assert.equal(caught,true);assert.deepEqual(raw.hostSampleFailures,[bad]);assert.equal(raw.cleanupComplete,false);assert.match(raw.collectorFailure,/PERIODIC_HOST_INVALID/);
});

import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {PgDiagnosticPool as TimestampPool} from '../lib/pg-stability-pool-v2.mjs';
import {PgDiagnosticPool as LegacyTimestampPool} from '../lib/pg-stability-pool.mjs';
import {FakePool,rawFixture} from './pg-stability.synthetic.mjs';
import {validateCell} from '../lib/pg-stability-core.mjs';
import {PgWorkerEndpoint as TimestampEndpoint} from '../lib/pg-stability-collector-v2.mjs';

test('STAMP-1 one acquisition event and query use the identical advancing-clock instant',()=>{
 const cell=loadPacket().workload.order[0];for(const[Pool,corrected]of [[LegacyTimestampPool,false],[TimestampPool,true]]){let ticks=0;const pool=new EventEmitter(),events=[];const p=new Pool({pool,cell,runId:'synthetic-stamp',generation:'g1',now:()=>++ticks/1000,emit:e=>events.push(e)}),client={};pool.emit('acquire',client);assert.equal(p.info(client).acquiredAt===events[0].atWorker,corrected);if(corrected)assert.equal(ticks,1);}
});
test('STAMP-2 queued synchronous handoffs preserve per-acquisition sequence and exact timestamp equality',async()=>{
 let t=0;const pool=new FakePool(),messages=[];const instrument=new TimestampPool({pool,cell:loadPacket().workload.order[0],runId:'synthetic-stamp',generation:'g1',now:()=>t+=0.001,emit:m=>messages.push(m)});await instrument.prewarm();for(let id=0;id<16;id++)instrument.accept({rootId:id,jobId:'r'+id});await instrument.close();const records=messages.filter(m=>m.type==='query-terminal').map(m=>m.record);assert.equal(records.length,16);
 for(const q of records){assert.equal(q.outcome,'success');const e=messages.filter(e=>e.type==='acquire'&&e.connectionId===q.connectionId&&e.acquisitionSequence===q.acquisitionSequence);assert.equal(e.length,1);assert.equal(e[0].atWorker,q.poolAcquireEventWorker);assert(q.acquireBeginWorker<=q.poolAcquireEventWorker&&q.poolAcquireEventWorker<=q.acquireEndWorker);const release=messages.find(e=>e.type==='release'&&e.connectionId===q.connectionId&&e.acquisitionSequence===q.acquisitionSequence);assert(release.atWorker>=q.releaseBeginWorker&&release.atWorker<=q.releaseEndWorker);}
});
test('STAMP-3 actual pool instrumentation yields a validator-valid full cell under an advancing clock',async()=>{
 const p=plans(loadPacket())[0],raw=rawFixture(p);raw.events=[];raw.queries=[];raw.admitted=[];let t=1;const pool=new FakePool(),instrument=new TimestampPool({pool,cell:p.cell,runId:raw.runId,generation:raw.workerGeneration,now:()=>t+=0.0001,emit:m=>{
  if(m.type==='query-terminal'){const q={...m.record},c=raw.clients[q.rootId];q.doneParent=c.sentParent+(q.releaseEndWorker-q.receivedWorker)+0.01;c.clientTerminalParent=q.doneParent;raw.queries.push(q);}else if(m.type==='admitted')raw.admitted.push(m.rootId);else raw.events.push(m);
 }});raw.prewarm=await instrument.prewarm();
 for(const r of p.roots){t=Math.max(t,2000+r.scheduledMs+0.1);assert(instrument.accept({rootId:r.id,jobId:'r'+r.id}));await Promise.all([...instrument.active.values()]);}
 const closed=await instrument.close();raw.workerClockEnd=closed.workerClockEnd;raw.openJobs=closed.openJobs;raw.poolErrors=closed.poolErrors;raw.admittedPeak=closed.admittedPeak;const result=validateCell(raw,p);assert.equal(result.valid,true,result.reasons.join(','));assert(result.samples.length>=200);
 const bad=structuredClone(raw);bad.events.find(e=>e.type==='acquire'&&e.phase==='collection').atWorker+=0.00001;assert.equal(validateCell(bad,p).valid,false,'validator still requires exact lineage');
});
test('STAMP-4 worker/endpoint source chain uses corrected pool while retaining the frozen collector',()=>{
 const source=fs.readFileSync(new URL('../lib/pg-stability-worker-v2.mjs',import.meta.url),'utf8');assert.match(source,/from '\.\/pg-stability-pool-v2\.mjs'/);assert(!source.includes("from './pg-stability-pool.mjs'"));assert.match(TimestampEndpoint.prototype.start.toString(),/pg-stability-worker-v2\.mjs/);
});
test('STAMP-5 cancellation fencing cannot masquerade as byte drift; actual changes still fail',async()=>disposable(async tmp=>{
 const packet=loadPacket(),sourcePins=pgStabilityR3ExpectedInventory(ROOT),runId='pg-stability-r3-stamp-binding';const pkg={format:'stressforge-pg-stability-r3-measurement-v1',executable:false,nativeExecutionAuthorized:false,attemptsAuthorized:0,noGlobalTimerMutation:true,automaticRetry:false,runId,parentProposalSha256:PG_STABILITY_SHA,validity:packet.validity,workload:packet.workload,plans:plans(packet),namespace:PG_R2_NAMESPACE,frozenNativeBinaries:FROZEN_PG_R2_BINARIES,preservedArtifacts:PRESERVED_PG_R2_ARTIFACTS,postgresBinaries:{directory:PG_BIN,sha256:pgBinaryHashes(PG_BIN)},sourcePins,inventorySha256:hash(sourcePins),runtime:{platform:process.platform,arch:process.arch,node:process.version,nodeExecutableSha256:fileHashForFixture(process.execPath),osRelease:os.release()}};
 const put=(p,v)=>{const f=path.join(tmp,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,Buffer.isBuffer(v)?v:JSON.stringify(v));};for(const p of Object.keys(sourcePins))put(p,fs.readFileSync(path.join(ROOT,p)));put(PG_R2_NAMESPACE.packet,pkg);const packageSha=fileHashForFixture(path.join(tmp,PG_R2_NAMESPACE.packet)),[helper,broker,pacer]=Object.values(FROZEN_PG_R2_BINARIES);
 put(PG_R2_NAMESPACE.receipt,{format:'stressforge-pg-stability-r3-approval-v1',proposalSha256:PG_STABILITY_SHA,measurementExecution:'explicitly_authorized',attemptsAuthorized:1,attemptConsumed:false,automaticRetry:false,pgStabilityR3:true,m3V3FrozenRuntimeAuthorized:true,noGlobalTimerMutation:true,powerHelperV2Sha256:helper,brokerV5Sha256:broker,highResPacerV1Sha256:pacer,packageSha256:packageSha,approvedRunId:runId,finalSourceInventorySha256:pkg.inventorySha256});put(PG_R2_NAMESPACE.registration,{format:'stressforge-pg-stability-r3-registration-v1',state:'independently-reviewed',packageSha256:packageSha,approvedRunId:runId,sourceInventorySha256:pkg.inventorySha256});
 const context=correctedContext(preparePgR2PhysicalBinding({root:tmp}));context.assertEvidencePins();context.abortFence();assert.throws(()=>context.assertPins(),/CAMPAIGN_FENCED/);assert.doesNotThrow(()=>context.assertEvidencePins());fs.appendFileSync(path.join(tmp,'calibration/region-lab/lib/pg-stability-pool-v2.mjs'),'\n// actual drift\n');assert.throws(()=>context.assertEvidencePins(),/PIN|DRIFT/);
}));
