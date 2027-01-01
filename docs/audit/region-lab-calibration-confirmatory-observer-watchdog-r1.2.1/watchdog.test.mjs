import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { PACKET_SHA, makeControllableClock, createTemplateFixture, makeCont, priorEv,
  createSyntheticProtectedPinFixture, createConfirmatoryStore, createSyntheticTestObserver } from './fixtures.mjs';
import { makeSlotClock, observeOwnedRole } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/parent-watchdog.mjs';
import { RULES, EXPECTED_V6_JOB_LIMITS, QUALIFIED_V6_DLL_SHA256, CONFIRMATORY_LIMITS as L, loadAndVerifyConfirmatoryDesign } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/contract.mjs';
import { buildConfirmatoryPhysicalPlan } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/planner.mjs';
import { runConfirmatoryOfflineSlot, runConfirmatoryPhysicalBatch, runSupervisedOfflineSlot, validateV6OutcomeAndCleanup } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/runner.mjs';
import { runV6ContainedCase } from '../../../calibration/region-lab/pilots/service-variability-confirmatory-r1-p13-r1.2.1/v6-host-adapter.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const work = 45000;
function fake({ clk = makeControllableClock(0), liveChild = false, kill = true, close = true,
  assigned = true, badLimit = false, finalVerify = true, resume = true, launchFault = false } = {}) {
  let receive, token, ended = false, verifies = 0, killed = 0, released = 0;
  const alarms = [], calls = [];
  const scheduler = {
    syntheticOnly: true,
    at(end, callback) {
      const alarm = { end, callback, active: true };
      alarms.push(alarm);
      return () => { alarm.active = false; };
    },
  };
  const port = {
    syntheticOnly: true,
    verify() { if (++verifies === 2 && !finalVerify) throw new Error('DRIFT'); return true; },
    openSuspended(req) {
      if (launchFault) throw new Error('NO_READY');
      token = req.token;
      return {
        token, assignedBeforeResume: assigned, killOnClose: true, dllSha256: QUALIFIED_V6_DLL_SHA256,
        limits: { ...EXPECTED_V6_JOB_LIMITS, ...(badLimit ? { flags: 0 } : {}) },
        resume(fn) { calls.push('resume'); receive = fn; return resume; },
        terminateTree() { killed++; ended = !liveChild; return kill; },
        snapshot() {
          return { rootExited: ended, active: liveChild ? 1 : 0, pids: liveChild ? [14] : [],
            jobEmptyVerified: !liveChild, tempRemoved: ended && !liveChild };
        },
        release() { released++; return close; },
      };
    },
  };
  return {
    clk, port, scheduler, calls, alarms,
    counts: () => [verifies, killed, released],
    trigger(t) { clk.setMs(t); alarms.findLast(a => a.active).callback(); },
    event(t, changes = {}) {
      clk.setMs(t);
      ended = true;
      receive({ token, kind: 'exit', exitCode: 0, signal: null, timedOut: false, terminationError: 0,
        frame: JSON.stringify({ status: 'ERROR', errorCode: 'ENGINE_ERROR' }), ...changes });
    },
    empty(t) { liveChild = false; this.event(t, { kind: 'tree-change' }); },
    start() { return observeOwnedRole({ port, scheduler, clock: makeSlotClock(clk), request: { token: 'inv/fake' } }); },
  };
}

test('W01. Silent worker, early wake, progress and stale results cannot extend the parent deadline', async () => {
  assert.equal(RULES.maxEngineWallMs, work);
  const f = fake(), done = f.start();
  assert.equal(f.alarms[0].end, work);
  f.trigger(100);
  assert.deepEqual(f.counts(), [1, 0, 0]);
  assert.equal(f.alarms.at(-1).end, work);
  f.event(200, { kind: 'progress' });
  f.event(40000, { token: 'other' });
  f.trigger(work);
  f.event(work, { frame: JSON.stringify({status:'SUCCESS'}) });
  const r = await done;
  assert.equal(r.reason, 'ENGINE_WALL_EXCEEDED');
  assert.equal(r.clean, true);
  assert.equal(r.result, null);
  assert.deepEqual(f.counts(), [2, 1, 1]);
});

test('W02. Trusted receipt order decides equality, delayed timers and late/duplicate success', async () => {
  for (const ms of [44999, 45000, 45000.001, 45001]) {
    const f = fake(), task = f.start();
    f.event(ms, { frame: '{"status":"SUCCESS"}' });
    f.alarms[0].callback();
    f.event(ms, { kind: 'crash' });
    const r = await task;
    assert.equal(r.ok, ms <= work);
    assert.equal(r.reason, ms > work ? 'ENGINE_WALL_EXCEEDED' : null);
    assert.equal(f.counts()[2], 1);
  }
  const f = fake({liveChild:true}), task = f.start();
  f.trigger(46200);
  assert.equal(f.alarms.at(-1).end, 75000);
  f.event(46201);
  f.empty(75001);
  assert.equal((await task).clean, false);
});

test('W03. Surviving descendants, exact cleanup boundary and unverified handle ownership', async () => {
  for (const ms of [74999,75000,75001]) {
    const f = fake({liveChild:true}), task = f.start();
    f.trigger(work);
    f.empty(ms);
    assert.equal((await task).clean, ms <= 75000);
    assert.equal(f.counts()[1], 1);
  }
  const hung = fake({liveChild:true}), wait = hung.start();
  hung.trigger(work);
  hung.trigger(75000);
  assert.equal((await wait).clean, false);
  const tree = fake({liveChild:true}), exit = tree.start();
  tree.event(4);
  tree.empty(9);
  assert.equal((await exit).ok, false);
  assert.deepEqual(tree.counts(), [2,1,1]);
  for (const opt of [{kill:false},{close:false},{badLimit:true},{assigned:false},{resume:false},{launchFault:true}]) {
    const f = fake(opt), workTask = f.start();
    if (opt.badLimit || opt.assigned === false) assert.deepEqual(f.calls, []);
    if (opt.kill === false) f.trigger(work);
    if (opt.close === false) f.event(4);
    const r = await workTask;
    assert.equal(r.clean, false);
    assert.equal(r.ok, false);
  }
});

test('W04. Invalid time, observer failure, oversize, crash and final integrity veto', async () => {
  for (const instant of [-1, NaN, Infinity]) {
    const f = fake(), task = f.start();
    f.trigger(instant);
    assert.equal((await task).clean, false);
    assert.equal(f.counts()[1],1);
  }
  for (const [event, reason] of [
    [{kind:'crash'},'WORKER_EXIT_UNVERIFIED'], [{timedOut:true},'WORKER_EXIT_UNVERIFIED'],
    [{terminationError:5},'WORKER_EXIT_UNVERIFIED'], [{frame:'z'.repeat(RULES.maxResultBytes+1)},'WORKER_FRAME_INVALID'],
  ]) {
    const f = fake(), task = f.start();
    f.event(42, event);
    assert.equal((await task).reason, reason);
    assert.deepEqual(f.counts(), [2,1,1]);
  }
  const g = fake({ finalVerify:false }), resp = g.start();
  g.event(1, {frame:'{"status":"SUCCESS"}'});
  assert.equal((await resp).reason, 'FINAL_BINDING_FAILED');
});

test('W05. Physical outcome and qualified host require explicit finite exit and cleanup proof', async () => {
  const good = {
    v6DllSha256:QUALIFIED_V6_DLL_SHA256, limitsFlags:'0x'+EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes:EXPECTED_V6_JOB_LIMITS.jobCommitBytes, activeProcessLimit:2, minDuringAvailableMiB:2800,
    maxMonitorGapMs:1000, workDurationMs:L.maxSingleWorkMs, cleanupDurationMs:30000,
    timedOut:false, terminationError:0, rootExited:true, jobEmptyVerified:true,
    exitCode:0, signal:null, activeAfter:0, pidsAfter:0, tempRemoved:true,
  };
  validateV6OutcomeAndCleanup(good);
  for (const key of ['maxMonitorGapMs','cleanupDurationMs','workDurationMs']) {
    for (const value of [-1, NaN, Infinity, undefined, '0']) {
      assert.throws(() => validateV6OutcomeAndCleanup({...good,[key]:value}));
    }
  }
  for (const delta of [{timedOut:true},{timedOut:undefined},{terminationError:5},{terminationError:undefined},
    {cleanupDurationMs:30001},{rootExited:false},{jobEmptyVerified:false},{pidsAfter:1}]) {
    assert.throws(()=>validateV6OutcomeAndCleanup({...good,...delta}));
  }
  const syntheticCase = (duration, max, mods = {}) => runV6ContainedCase({
    plan: {caseId:'c1'}, clock: {nowNs:()=>1000n}, timeouts:{workMs:45000,cleanupMs:max},
    hostLauncher: async()=>({
      exitCode:0,timedOut:false,terminationError:0,handshakeEndParentNs:'2000',
      limitsReadback: EXPECTED_V6_JOB_LIMITS,
      cleanupProof:{rootExited:true,exitCode:0,signal:null,activeProcesses:0,jobEmptyVerified:true,tempRemoved:true,cleanupDurationMs:duration},
      stdoutText:[JSON.stringify({type:'handshake_ack',childOriginNs:'1500',childHandshakeNs:'1500'}),
        JSON.stringify({type:'capture',rows:[]})].join('\n'),...mods,
    }),
  });
  await syntheticCase(30000,30000);
  await assert.rejects(syntheticCase(30001,30000),/CLEANUP_DURATION_INVALID/);
  await assert.rejects(syntheticCase(30000,29999),/CLEANUP_DURATION_INVALID/);
  await assert.rejects(syntheticCase(30001,30001),/CLEANUP_BUDGET_INVALID/);
  await assert.rejects(syntheticCase(2,30000,{terminationError:undefined}),/TERMINATION_ERROR/);
  await assert.rejects(syntheticCase(2,30000,{timedOut:undefined}),/CASE_WALL_TIMEOUT/);
});

// Clone a single existing synthetic predecessor. These are local data-only
// fixtures built with injected captures, random test IDs and no host calls.
let template;
after(() => template?.dispose());
function slot(suffix) {
  template ??= createTemplateFixture(repo);
  const ctx = template, studyDir = ctx.clone('sf-r12-'+suffix);
  const pin = createSyntheticProtectedPinFixture({studyDir});
  const store = createConfirmatoryStore({studyDir,allowCreate:false,fsOps:pin.fsOps,collectionPinProvider:pin.collectionPinProvider});
  const clock = makeControllableClock(0);
  const fitIndex = Object.fromEntries([...ctx.fitsMap].map(([k,v])=>[k,v.fitHash]));
  const options = {
    slotId: 'offline-1',
      offlinePlan: ctx.offlinePlan,
      expectedOfflinePlan: ctx.offlinePlan,
      lockedFitC: ctx.ablC.fit4x,
      lockedFitV: ctx.ablV.fit4x,
      ablationFitHashes: ctx.ablationFitHashes,
      packetSha256: PACKET_SHA,
      receipt: ctx.receipt,
      continuationReceipt: makeCont('heldout-3', 'offline-1', ctx.h3),
      priorBatchEvidence: priorEv('heldout-3', ctx.h3),
      store: store,
      clock: clock,
      invocationId: 'inv-r12-off1-00001',
      completionObserver: createSyntheticTestObserver(clock),
      isDryRunForTestOnly: true,
  };
  const grant = path.join(studyDir,'process-evidence','offline-1.continuation-grant.json');
  const lock = path.join(studyDir,'study.lock.json');
  const exists = file => fs.existsSync(file);
  return {clock, store, options, grant, lock, studyDir, exists, fitIndex};
}
function blocked(result, study) {
  assert.equal(result.attemptConsumed,true,JSON.stringify(result).slice(0,230));
  assert.equal(result.eligibleForContinuation,false);
  assert.notEqual(result.status,'VERIFIED_COMPLETED');
  assert.equal(study.exists(study.grant),false);
}

test('W06. Supervised slot retains marker on worker deadline and prevents duplicate dispatch', async () => {
  const t = slot('timed');
  const f = fake({clk:t.clock});
  f.port.getFitBinding = () => ({fitHashesByTierFamily:t.fitIndex});
  const task = runSupervisedOfflineSlot({...t.options,port:f.port,scheduler:f.scheduler});
  assert.deepEqual(f.calls,['resume']);
  f.trigger(45000);
  f.event(45001,{frame:'{"status":"SUCCESS"}'});
  const record = await task;
  blocked(record,t);
  assert.equal(record.processedCount,0);
  assert.equal(record.unresolvedInterruptedCount,1);
  assert.equal(t.exists(t.lock),false);
  assert.match(record.error,/ENGINE_WALL_EXCEEDED/);
  assert.equal(fs.readdirSync(path.join(t.studyDir,'admitted')).length,1);
  const next = await runSupervisedOfflineSlot({...t.options, invocationId:'inv-r12-retry-blocked',port:f.port,scheduler:f.scheduler});
  assert.equal(next.attemptConsumed,false);
  assert.equal(next.status,'REJECTED_PREFLIGHT');
  assert.equal(f.calls.length,1);
});

test('W07. Unknown descendant cleanup retains lock, no grant, no retry', async () => {
  const t = slot('retained');
  const f = fake({clk:t.clock, liveChild:true});
  f.port.getFitBinding = () => ({fitHashesByTierFamily:t.fitIndex});
  const task = runSupervisedOfflineSlot({...t.options,port:f.port,scheduler:f.scheduler});
  assert.deepEqual(f.calls,['resume']);
  f.trigger(45000);
  f.trigger(75000);
  const rec = await task;
  blocked(rec,t);
  assert.equal(t.exists(t.lock),true);
  assert.equal(rec.unresolvedInterruptedCount,1);
  assert.equal(f.counts()[2],0);
  assert.throws(()=>t.store.acquireStudyLock({unitId:'offline-1',invocationId:'inv-r12-stale-0002',packetSha256:PACKET_SHA}));
  assert.equal(f.calls.length,1);
});

test('W08. Successful supervised synthetic dispatch, post-cleanup late result ignored, clean partial continuation', async () => {
  const t=slot('positive'), f=fake({clk:t.clock});
  f.port.getFitBinding=()=>({fitHashesByTierFamily:t.fitIndex});
  const endpoint=f.port.openSuspended;
  let calls=0;
  f.port.openSuspended=req=>{
    calls++;
    assert.equal(req.dispatchFitBinding.expectedProfileFitHash,t.fitIndex[req.entry.fitTier+'|'+req.entry.family]);
    assert.equal(req.dispatchFitBinding.expectedRateAnchorFitHash,t.fitIndex['fit-4x-pooled|'+req.entry.family]);
    const j = endpoint(req);
    return {...j,resume(fn){
      j.resume(fn);
      const frame=JSON.stringify({status:'SUCCESS',inputHash:'a'.repeat(64),
        profileFitHash:req.dispatchFitBinding.expectedProfileFitHash,
        rateAnchorFitHash:req.dispatchFitBinding.expectedRateAnchorFitHash,
        metrics:{offered:1500,successes:1500,failures:0,unresolved:0,throughputRps:7.5,errorRate:0,p50Ms:25,p95Ms:50}});
      queueMicrotask(()=>{ f.event(44999,{frame}); f.event(44999,{kind:'crash'}); });
      return true;
    }};
  };
  const wrapped = {...t.store,writeOfflineRecord(...args){
    const result=t.store.writeOfflineRecord(...args);
    t.clock.setMs(225001);
    return result;
  }};
  const result=await runSupervisedOfflineSlot({...t.options,store:wrapped,port:f.port,scheduler:f.scheduler});
  assert.equal(result.status,'VERIFIED_COMPLETED',JSON.stringify(result).slice(0,320));
  assert.equal(result.eligibleForContinuation,true);
  assert.equal(result.persistedSuccessCount,1);
  assert.equal(calls,1);
  assert.equal(t.exists(t.grant),true);
  assert.equal(t.exists(t.lock),false);
});

test('W09. Slot 304999 ms, slow final scan, clock regression, invalid time and exact deadline', () => {
  for (const moment of [304999,300001,-5000,NaN,Infinity,300000]) {
    const t = slot('slot');
    let calls=0;
    const enginePredict=()=>{
      calls++;
      t.clock.setMs(calls===1 ? 224999 : 225000);
      return {status:'ERROR',errorCode:'ENGINE_ERROR'};
    };
    const store = {...t.store,writeOfflineRecord(...args) {
      const persisted=t.store.writeOfflineRecord(...args);
      if(calls===2) t.clock.setMs(moment);
      return persisted;
    }};
    const rec=runConfirmatoryOfflineSlot({...t.options,store,enginePredict});
    assert.equal(calls,2);
    if (moment===300000) {
      assert.equal(rec.eligibleForContinuation,true);
      assert.equal(t.exists(t.grant),true);
    } else {
      blocked(rec,t);
      assert.match(rec.error,/OFFLINE_SLOT_DEADLINE|SLOT_CLOCK_INVALID/);
    }
  }
  for (const point of ['scanAndVerifyPersistedOfflineStore','writeContinuationGrant']) {
    const t=slot('persist');
    let wrote=false, tripped=false;
    const wrapped={...t.store,writeOfflineRecord(...a){
      wrote=true;
      t.clock.setMs(229999);
      return t.store.writeOfflineRecord(...a);
    },[point](...a) {
      if(wrote) { t.clock.setMs(300001); tripped=true; }
      return t.store[point](...a);
    }};
    const res=runConfirmatoryOfflineSlot({...t.options,store:wrapped,enginePredict:()=>({status:'ERROR',errorCode:'ENGINE_ERROR'})});
    assert(tripped,point);
    blocked(res,t);
  }
});

test('W10. A worker failure never becomes a clean partial batch or dispatches another role', async () => {
  const t=slot('crashed'), f=fake({clk:t.clock});
  f.port.getFitBinding=()=>({fitHashesByTierFamily:t.fitIndex});
  const task=runSupervisedOfflineSlot({...t.options,port:f.port,scheduler:f.scheduler});
  f.event(33,{kind:'crash'});
  // Even a broken driver returning to the work loop must finish deterministically.
  // The real driver stops on the crash; the mutant has no time left to dispatch.
  t.clock.setMs(225001);
  const result=await task;
  blocked(result,t);
  assert.deepEqual(f.counts(),[2,1,1]);
  assert.equal(result.unresolvedInterruptedCount,1);
  assert.match(result.error,/WORKER_EXIT_UNVERIFIED/);
  await assert.rejects(runSupervisedOfflineSlot({...t.options,isDryRunForTestOnly:false,port:f.port,scheduler:f.scheduler}),/R12_SYNTHETIC_ONLY/);
});

// Deliberately phase the fake clock after admission, never trust child timestamps.
test('W11. Invalid setup cannot resume; timer cancellation, final pin and transport faults fail closed', async () => {
  for (const opt of [{badLimit:true}, {assigned:false}, {launchFault:true}, {resume:false}]) {
    const f = fake(opt);
    const r = await f.start();
    assert.equal(r.ok, false);
    assert.equal(r.clean, false);
    if (!opt.resume && opt.resume !== false) assert.deepEqual(f.calls, []);
  }
  for (const stage of ['verify', 'readback', 'schedule', 'terminate', 'inspect', 'release', 'empty', 'missing']) {
    const f = fake();
    if(stage === 'verify') f.port.verify=()=>false;
    if(stage === 'schedule') f.scheduler.at=()=>undefined;
    const create=f.port.openSuspended;
    f.port.openSuspended=req=>{
      const job=create(req);
      if (stage === 'readback') job.killOnClose=false;
      if (stage === 'terminate') job.terminateTree=()=>{throw new Error('TERMINATE')};
      if (stage === 'inspect') job.snapshot=()=>{throw new Error('QUERY')};
      if (stage === 'release') job.release=()=>{throw new Error('CLOSE')};
      if (stage === 'empty' || stage === 'missing') job.snapshot=()=>stage==='empty'
        ? {rootExited:true,active:0,pids:[],jobEmptyVerified:false,tempRemoved:true}
        : {rootExited:true,active:0,pids:[],jobEmptyVerified:true};
      return job;
    };
    const task=f.start();
    if (f.calls.length) {
      f.event(5,{kind:stage==='terminate'?'crash':'exit'});
      if (f.alarms.some(a=>a.active)) f.trigger(30005);
    }
    const out=await task;
    assert.equal(out.clean,false, stage);
    assert.equal(out.ok,false,stage);
    if (['verify','readback','schedule'].includes(stage)) assert.equal(f.calls.length,0);
  }
});

test('W12. Stale token, stale alarm, timed-out receipt, observer veto and cleanup races', async () => {
  const f=fake({ liveChild:true }), task=f.start();
  f.event(1,{token:'stale',kind:'crash'});
  assert.equal(f.counts()[1],0);
  f.event(10,{kind:'crash'});
  f.alarms[0].callback();
  f.event(12,{frame:'{"status":"SUCCESS"}'});
  f.empty(39);
  const evidence=await task;
  assert.equal(evidence.ok,false);
  assert.equal(evidence.reason,'WORKER_EXIT_UNVERIFIED');
  assert.deepEqual(f.counts(),[2,1,1]);
  for (const changes of [{},{kind:'crash'},{timedOut:true},{frame:'z'.repeat(RULES.maxResultBytes+1)},{frame:'broken'}]) {
    const g=fake({finalVerify:false}), pending=g.start();
    g.event(5,changes);
    const result=await pending;
    assert.equal(result.reason,'FINAL_BINDING_FAILED');
    assert.equal(result.ok,false);
    assert.equal(result.result,null);
  }
  const late=fake(), awaiting=late.start();
  late.trigger(75001);
  assert.equal((await awaiting).clean,false);
  assert.equal(late.counts()[2],0);
});

test('W13. Invalid baseline and later regressions stay invalid; 300 s guard at pre-rename and ambiguous publication', () => {
  for (const initial of [-1,NaN,Infinity]) assert.throws(()=>makeSlotClock(makeControllableClock(initial)),/SLOT_CLOCK_INVALID/);
  const base=makeControllableClock(3), guarded=makeSlotClock(base);
  base.setMs(212);
  guarded.nowMs();
  base.setMs(211);
  assert.throws(()=>guarded.nowMs(),/SLOT_CLOCK_INVALID/);
  base.setMs(220);
  assert.throws(()=>guarded.nowMs(),/SLOT_CLOCK_INVALID/);
  for (const afterRename of [false,true]) {
    const t=slot('lateGrant');
    const wrapped={...t.store,writeContinuationGrant(...args) {
      const opts=args.at(-1);
      const checkRename=opts.preCommitDeadlineCheck;
      opts.preCommitDeadlineCheck=(...p)=>{
        if(!afterRename)t.clock.setMs(300000.25);
        checkRename(...p);
      };
      const granted=t.store.writeContinuationGrant(...args);
      if(afterRename)t.clock.setMs(300000.25);
      return granted;
    }};
    const out=runConfirmatoryOfflineSlot({...t.options,store:wrapped,enginePredict:()=>{
      t.clock.setMs(299999);
      return {status:'ERROR',errorCode:'ENGINE_ERROR'};
    }});
    assert.equal(out.eligibleForContinuation,false);
    assert.equal(out.attemptConsumed,true);
    assert.equal(t.exists(t.grant),afterRename);
    assert.equal(t.exists(t.lock),true);
    const reopened=createConfirmatoryStore({studyDir:t.studyDir,allowCreate:false});
    assert.throws(()=>reopened.verifyAuthoritativeUnitCompletion('offline-1',{
      expectedPacketSha256:PACKET_SHA,isDryRunForTestOnly:true,requiredOnDisk:true,
    }),/PREDECESSOR_STUDY_LOCK_UNRESOLVED/);
  }
});

test('W14. Preflight fit mismatch and invalid initial clock spend no attempt and start no worker', async () => {
  const t=slot('fitPreflight'), f=fake({clk:t.clock});
  f.port.getFitBinding=()=>({fitHashesByTierFamily:{...t.fitIndex,'fit-4x-pooled|C':'b'.repeat(64)}});
  const out=await runSupervisedOfflineSlot({...t.options,port:f.port,scheduler:f.scheduler});
  assert.equal(out.attemptConsumed,false);
  assert.match(out.error,/PREFLIGHT_ADAPTER_FIT_MISMATCH/);
  assert.equal(f.calls.length,0);
  assert(!t.exists(t.lock));
  t.clock.setMs(NaN);
  await assert.rejects(runSupervisedOfflineSlot({...t.options,port:f.port,scheduler:f.scheduler}),/SLOT_CLOCK_INVALID/);
  assert.equal(f.calls.length,0);
});

test('W15. The supervised route never dispatches in a depleted slot and rejects non-synthetic ports', async()=>{
  const t=slot('latePre'), f=fake({clk:t.clock});
  f.port.getFitBinding=()=>{ t.clock.setMs(300001); return {fitHashesByTierFamily:t.fitIndex}; };
  await assert.rejects(runSupervisedOfflineSlot({...t.options,port:f.port,scheduler:f.scheduler}),/OFFLINE_SLOT_DEADLINE/);
  assert.equal(f.calls.length,0);
  assert(!t.exists(t.lock));
  await assert.rejects(runSupervisedOfflineSlot({...t.options,port:{...f.port,syntheticOnly:false},scheduler:f.scheduler}),/R12_SYNTHETIC_ONLY/);
});

test('W16. Readiness, transport and long persistence count against the original dispatch budget', async () => {
  const f=fake();
  const create=f.port.openSuspended;
  f.port.openSuspended=req=>{
    assert.equal(req.deadlineByPhase.roleMs,45000);
    assert.equal(req.deadlineByPhase.cleanupMs,30000);
    const j=create(req);
    f.clk.setMs(45000);
    return j;
  };
  const res=await f.start();
  assert.equal(res.ok,false);
  assert.equal(res.clean,false);
  assert.equal(f.calls.length,0);
  const t=slot('reserve'), slow=fake({clk:t.clock});
  slow.port.getFitBinding=()=>({fitHashesByTierFamily:t.fitIndex});
  const store={...t.store,writeAdmittedRoleMarker(...args) {
    const marker=t.store.writeAdmittedRoleMarker(...args);
    t.clock.setMs(225001);
    return marker;
  }};
  const pending=runSupervisedOfflineSlot({...t.options,store,port:slow.port,scheduler:slow.scheduler});
  if (slow.calls.length) slow.event(225002,{kind:'crash'});
  const record=await pending;
  blocked(record,t);
  assert.equal(slow.calls.length,0);
  assert.equal(record.unresolvedInterruptedCount,1);
  assert.match(record.error,/INSUFFICIENT_DISPATCH_RESERVE/);
});

test('W17. Last known good evidence survives a failed store write and no retry can redispatch', async()=>{
  const t=slot('failure'), f=fake({clk:t.clock});
  f.port.getFitBinding=()=>({fitHashesByTierFamily:t.fitIndex});
  let writes=0;
  const store={...t.store,writeOfflineRecord(...args) {
    if (++writes===2) throw new Error('SIMULATED_STORE_FAILURE');
    return t.store.writeOfflineRecord(...args);
  }};
  const endpoint=f.port.openSuspended;
  f.port.openSuspended=req=>{
    const job=endpoint(req);
    return {...job,resume(fn){
      job.resume(fn);
      queueMicrotask(()=>f.event((writes+1)*10));
      return true;
    }};
  };
  const args={...t.options,store,port:f.port,scheduler:f.scheduler};
  const rec=await runSupervisedOfflineSlot(args);
  blocked(rec,t);
  assert.equal(rec.persistedTotalCount,1);
  assert.equal(rec.unresolvedInterruptedCount,1);
  assert.match(rec.error,/SIMULATED_STORE_FAILURE/);
  const retry=await runSupervisedOfflineSlot({...args,invocationId:'inv-r12-no-retry-002'});
  assert.equal(retry.attemptConsumed,false);
  assert.equal(f.calls.length,2);
  assert.equal(fs.readdirSync(path.join(t.studyDir,'records')).length,1);
});

test('W18. A delayed event loop cannot create a new cleanup window, accept stale tokens or skip the exact timeout', async()=>{
  const quiet=fake({liveChild:true}), pending=quiet.start();
  quiet.event(22000,{kind:'progress'});
  quiet.trigger(45000.25);
  assert.equal(quiet.alarms.at(-1).end,75000);
  quiet.event(45001,{kind:'exit',frame:'{"status":"SUCCESS"}'});
  quiet.empty(74999);
  assert.equal((await pending).ok,false);
  const g=fake(), workPending=g.start();
  g.event(2,{token:'stale'});
  assert.equal(g.counts()[2],0);
  g.trigger(45000);
  assert.equal((await workPending).reason,'ENGINE_WALL_EXCEEDED');
  const unauth=fake();
  unauth.port.syntheticOnly=false;
  assert.throws(()=>unauth.start(),/SYNTHETIC_PORT_REQUIRED/);
  const cv=makeControllableClock(5500);
  const observedClock=makeSlotClock(cv);
  cv.setMs(305500);
  assert.equal(observedClock.assertOpen(),305500);
  cv.setMs(305500.01);
  assert.throws(()=>observedClock.assertOpen(),/OFFLINE_SLOT_DEADLINE/);
});

test('W19. Physical monotonic clock guard, finite RAM/CPU checks, and preflight reserve rejected transcript', () => {
  const design = loadAndVerifyConfirmatoryDesign(repo).design;
  const phys = buildConfirmatoryPhysicalPlan(design);
  const receipt = {
    format: 'RL_SV_CONFIRMATORY_APPROVAL_R1',
    packetSha256: PACKET_SHA,
    authorized: true,
    authorizedBatches: ['fit-1'],
    automaticRetry: false,
    releasePromotionAuthorized: false,
    productionPromotionAuthorized: false,
    gateChangesAuthorized: false,
    syntheticTestOnly: true,
  };
  const row = {
    id: 0, scheduledMs: 1, targetMs: 20, stubTargetMs: 5,
    dispatchMs: 1, serviceStartMs: 1, serviceEndMs: 21,
    stubStartMs: 21, stubEndMs: 26, appReleaseMs: 26, terminalMs: 26,
    outcome: 'SUCCESS',
  };
  const physDirs = [];
  const makePhysDir = name => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), `sf-r121-w19-${name}-`));
    physDirs.push(d);
    const pin = createSyntheticProtectedPinFixture({ studyDir: d });
    const s = createConfirmatoryStore({ studyDir: d, allowCreate: true, fsOps: pin.fsOps, collectionPinProvider: pin.collectionPinProvider });
    return { d, s };
  };
  const makeWorker = (s, onRun) => u => {
    onRun?.();
    const w = s.createBoundedStdoutWriter(u.unitId, { expectedRootCount: 1 });
    w.writeRow(row);
    w.close();
    return {
      v6DllSha256: QUALIFIED_V6_DLL_SHA256,
      limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
      jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
      activeProcessLimit: EXPECTED_V6_JOB_LIMITS.activeProcessLimit,
      minDuringAvailableMiB: 3000, maxMonitorGapMs: 500, exitCode: 0, signal: null,
      workDurationMs: 1000, cleanupDurationMs: 100, timedOut: false, terminationError: 0,
      rootExited: true, jobEmptyVerified: true, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
      collection: { unitId: u.unitId, cellId: u.unitId, phase: u.phase, family: u.family, packetSha256: PACKET_SHA, rows: [row] },
      stdoutWriter: w,
    };
  };

  try {
  // F1a: Invalid initial clock throws before acquiring lock or consuming attempt
  for (const initial of [-1, NaN, Infinity]) {
    const { d, s } = makePhysDir('init');
    const c = makeControllableClock(initial);
    assert.throws(
      () => runConfirmatoryPhysicalBatch({
        batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design,
        packetSha256: PACKET_SHA, receipt, store: s,
        hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
        workerLauncher: makeWorker(s), clock: c, invocationId: 'inv-w19-init-0001',
        completionObserver: createSyntheticTestObserver(c), isDryRunForTestOnly: true,
      }),
      /PHYSICAL_CLOCK_INVALID/
    );
    assert.equal(fs.existsSync(path.join(d, 'study.lock.json')), false);
    assert.equal(fs.existsSync(path.join(d, 'attempts', 'attempt.fit-1.json')), false);
  }

  // F1b: Backward (5000 -> 1000) and NaN clocks inside workerLauncher fail closed & retain lock
  for (const bad of [1000, NaN]) {
    const { d, s } = makePhysDir(`bad-${String(bad)}`);
    const c = makeControllableClock(5000);
    const out = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design,
      packetSha256: PACKET_SHA, receipt, store: s,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: makeWorker(s, () => c.setMs(bad)), clock: c, invocationId: 'inv-w19-bad-0001',
      completionObserver: createSyntheticTestObserver(c), isDryRunForTestOnly: true,
    });
    assert.equal(out.status, 'FAILED');
    assert.equal(out.eligibleForContinuation, false);
    assert.equal(out.attemptConsumed, true);
    assert.equal(out.error, 'PHYSICAL_CLOCK_INVALID');
    assert.equal(fs.existsSync(path.join(d, 'process-evidence', 'fit-1.continuation-grant.json')), false);
    assert.equal(fs.existsSync(path.join(d, 'study.lock.json')), true);
    const reopened = createConfirmatoryStore({ studyDir: d, allowCreate: false });
    assert.throws(
      () => reopened.verifyAuthoritativeUnitCompletion('fit-1', { expectedPacketSha256: PACKET_SHA, isDryRunForTestOnly: true, requiredOnDisk: true }),
      /PREDECESSOR_STUDY_LOCK_UNRESOLVED/
    );
  }

  // F1c: Backward clock immediately after grant rename still returns FAILED & retains lock
  {
    const { d, s } = makePhysDir('post-grant');
    const c = makeControllableClock(5000);
    const wrapped = {
      ...s,
      writeContinuationGrant(...args) {
        const res = s.writeContinuationGrant(...args);
        c.setMs(4999);
        return res;
      },
    };
    const out = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design,
      packetSha256: PACKET_SHA, receipt, store: wrapped,
      hostProbe: () => ({ availableMiB: 4096, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: makeWorker(s), clock: c, invocationId: 'inv-w19-pgr-0001',
      completionObserver: createSyntheticTestObserver(c), isDryRunForTestOnly: true,
    });
    assert.equal(out.status, 'FAILED');
    assert.equal(out.eligibleForContinuation, false);
    assert.equal(out.error, 'PHYSICAL_CLOCK_INVALID');
    assert.equal(fs.existsSync(path.join(d, 'study.lock.json')), true);
  }

  // F2: Finite RAM & safe-integer CPU checks
  const goodOut = {
    v6DllSha256: QUALIFIED_V6_DLL_SHA256,
    limitsFlags: '0x' + EXPECTED_V6_JOB_LIMITS.flags.toString(16),
    jobCommitBytes: EXPECTED_V6_JOB_LIMITS.jobCommitBytes,
    activeProcessLimit: 2,
    minDuringAvailableMiB: 3000,
    maxMonitorGapMs: 500, workDurationMs: 1000, cleanupDurationMs: 100,
    timedOut: false, terminationError: 0, rootExited: true, jobEmptyVerified: true,
    exitCode: 0, signal: null, activeAfter: 0, pidsAfter: 0, tempRemoved: true,
  };
  for (const badRam of [Infinity, NaN, '3000', -1]) {
    assert.throws(() => validateV6OutcomeAndCleanup({ ...goodOut, minDuringAvailableMiB: badRam }), /DURING_RAM_BELOW_1536/);
  }
  {
    const { d, s } = makePhysDir('inf-host');
    const c = makeControllableClock(1000);
    const rej = runConfirmatoryPhysicalBatch({
      batchId: 'fit-1', units: phys.fitUnits.filter(u => u.batchId === 'fit-1'), design,
      packetSha256: PACKET_SHA, receipt, store: s,
      hostProbe: () => ({ availableMiB: Infinity, logicalCpus: 12, acStatus: 'Online' }),
      workerLauncher: () => { throw new Error('MUST_NOT_RUN'); }, clock: c, invocationId: 'inv-w19-inf-0001',
      completionObserver: createSyntheticTestObserver(c), isDryRunForTestOnly: true,
    });
    assert.equal(rej.status, 'REJECTED_PREFLIGHT');
    assert.equal(rej.attemptConsumed, false);
    assert.match(rej.error, /PRELAUNCH_RAM_BELOW_2048/);
    assert.equal(fs.existsSync(path.join(d, 'attempts', 'attempt.fit-1.json')), false);
  }

  // N1: SLOT_PREFLIGHT_RESERVE_EXHAUSTED persists a rejected preflight transcript
  {
    const t = slot('n1-reserve');
    const wrapped = {
      ...t.store,
      scanAndVerifyPersistedOfflineStore(...args) {
        const res = t.store.scanAndVerifyPersistedOfflineStore(...args);
        t.clock.setMs(225001);
        return res;
      },
    };
    const rej = runConfirmatoryOfflineSlot({
      ...t.options,
      store: wrapped,
      enginePredict: () => { throw new Error('MUST_NOT_DISPATCH'); },
      invocationId: 'inv-w19-n1-0001',
    });
    assert.equal(rej.status, 'REJECTED_PREFLIGHT');
    assert.equal(rej.attemptConsumed, false);
    assert.equal(rej.error, 'SLOT_PREFLIGHT_RESERVE_EXHAUSTED');
    assert.match(rej.rejectedTranscriptSha256 ?? '', /^[a-f0-9]{64}$/);
    const rejPath = path.join(t.studyDir, 'process-evidence', 'rejected', 'offline-1.rejected-inv-w19-n1-0001.json');
    assert.equal(fs.existsSync(rejPath), true);
    assert.equal(fs.existsSync(path.join(t.studyDir, 'attempts', 'attempt.offline-1.json')), false);
  }
  } finally {
    for (const dir of physDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
