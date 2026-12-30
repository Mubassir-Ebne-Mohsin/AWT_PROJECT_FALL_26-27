import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import assert from 'node:assert/strict';import EventEmitter from 'node:events';import test from 'node:test';import {fileURLToPath} from 'node:url';
import {TIMING_R2_SHA} from '../lib/timing-r2-core.mjs';
import {Win32JobBrokerClientV4} from '../lib/timing-r2-win32-broker-client-v4.mjs';
import {LowPerturbationBrokerClientR2,LP1_LIMITS} from '../lib/timing-r2-low-perturbation-observer.mjs';
import {runLowPerturbationPhase1R2} from '../lib/timing-r2-low-perturbation-phase1.mjs';
import {runStageBPhase1SequentialR2} from '../lib/timing-r2-stage-b-runner.mjs';
import {verifyLP1EngineeringSource,executeLP1EngineeringCli,LP1_CONTRACT} from '../timing-feasibility-r2-low-perturbation-diag.mjs';
const DISPOSABLE_STAGE_A_RECEIPT=Object.freeze({proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true,stageBCompilationAndNativeAuthorized:false,stageCPhysicalMeasurementAuthorized:false});
const FROZEN_HELPER_SHA='f515a59e89febb1f1b77d66579a52bd26ce1be597cbee2331bed9d59606deb94';
const TIME_ORIGIN=1_796_224_292_343.893;
function createVirtualClock(startMs = 688.6) {
  let nowMs = startMs;
  let nextId = 0;
  let pumping = false;
  const timers = new Map();

  const pump = () => {
    if (pumping) return;
    pumping = true;
    queueMicrotask(async () => {
      try {
        while (timers.size > 0) {
          await new Promise((r) => setImmediate(r));
          if (timers.size === 0) break;
          let earliest = null;
          for (const t of timers.values()) {
            if (!earliest || t.dueAt < earliest.dueAt || (t.dueAt === earliest.dueAt && t.id < earliest.id)) {
              earliest = t;
            }
          }
          if (!earliest) break;
          timers.delete(earliest.id);
          if (earliest.dueAt > nowMs) nowMs = earliest.dueAt;
          earliest.fn();
        }
      } finally {
        pumping = false;
        if (timers.size > 0) pump();
      }
    });
  };

  return {
    now: () => nowMs,
    advance: (ms) => {
      nowMs += ms;
    },
    setTimer: (fn, ms) => {
      const id = ++nextId;
      const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
      timers.set(id, { id, dueAt: nowMs + delay, fn });
      pump();
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
  };
}

function createFakeBrokerV4Process({
  mode = 'power-status-v2',
  helperSha = FROZEN_HELPER_SHA,
  advanceClock,
  sampleBehavior = () => ({}),
  chunkSize = null,
  wireSuffix = '\n',
  padJsonWhitespace = false,
  emitRawHook = null,
}) {
  const child = new EventEmitter();
  child.pid = 74100;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  const activeJobs = new Map();
  let jobSeq = 0;
  let closed = false;
  let rx = '';
  const helloTick = 100_000;
  const freq = 10_000_000;

  const serializeObj = (obj) => {
    if (!padJsonWhitespace) return JSON.stringify(obj);
    const json=JSON.stringify(obj);let quoted=false,escaped=false,result='';
    for(const ch of json){
      if(quoted){result+=ch;if(escaped)escaped=false;else if(ch==='\\')escaped=true;else if(ch==='"')quoted=false;}
      else if(ch==='"'){quoted=true;result+=ch;}
      else result+=ch===','||ch===':'?' '+ch+' ':ch;
    }return result;
  };

  const emitRawBytes = (buf) => {
    if (closed) return;
    queueMicrotask(() => {
      if (closed) return;
      if (Number.isSafeInteger(chunkSize) && chunkSize > 0 && buf.length > chunkSize) {
        for (let i = 0; i < buf.length; i += chunkSize) {
          child.stdout.emit('data', buf.subarray(i, Math.min(buf.length, i + chunkSize)));
        }
      } else {
        child.stdout.emit('data', buf);
      }
    });
  };

  const emitObj = (obj, customSuffix = wireSuffix) => {
    const rawStr = serializeObj(obj) + customSuffix;
    emitRawBytes(Buffer.from(rawStr, 'utf8'));
  };

  const handleLine = (line) => {
    const msg = JSON.parse(line);
    if (typeof emitRawHook === 'function') {
      const handled = emitRawHook({ msg, emitRawBytes, emitObj, activeJobs, child });
      if (handled === true) return;
    }

    if (msg.type === 'hello') {
      advanceClock(0.4);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        type: 'hello-ack',
        protocolVersion: 5,
        brokerVersion: 4,
        emergencyCleanupProofSupported: true,
        mode,
        pinnedHelperSha256: helperSha,
        sessionId: msg.sessionId,
        brokerPid: child.pid,
        brokerHelloTick: helloTick,
        brokerTickFrequency: freq,
      });
      return;
    }

    if (msg.type === 'set-cleanup-cutoff') {
      advanceClock(0.2);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        expiredBeforeReceipt: false,
        brokerCutoffTicks: helloTick + freq * 5,
      });
      return;
    }

    if (msg.type === 'launch') {
      const sampleIdx = jobSeq;
      const jobId = `job-${++jobSeq}`;
      const pid = 9100 + jobSeq;
      activeJobs.set(jobId, {
        jobId,
        sampleIdx,
        pid,
        scopeId: msg.scopeId,
        verifyCalls: 0,
      });
      advanceClock(sampleIdx === 0 ? 50.0 : 2.5);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        state: 'suspended',
        jobId,
        scopeId: msg.scopeId,
        pid,
        identityToken: `stageb-p1-session:${jobId}:${pid}`,
        preExecutionBound: true,
        survivesWorkerTermination: true,
      });
      return;
    }

    if (msg.type === 'resume') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({ reqId: msg.reqId, ok: false, reason: 'UNKNOWN_OR_CLOSED_JOB' });
        return;
      }
      advanceClock(job.sampleIdx === 0 ? 10.6 : 1.4);
      emitObj({ reqId: msg.reqId, ok: true, state: 'running', jobId: msg.jobId, pid: job.pid });

      const behavior = sampleBehavior(job.sampleIdx, job) ?? {};
      if (behavior.hangJobExit === true) {
        return; // never emit job-exited to exercise HOST_QUERY_TIMEOUT!
      }
      queueMicrotask(() => {
        advanceClock(behavior.execMs ?? 34.2);
        const stdout = behavior.stdout ?? 'Online\n';
        const stderr = behavior.stderr ?? '';
        const ev = {
          type: 'job-exited',
          jobId: job.jobId,
          scopeId: job.scopeId,
          pid: job.pid,
          exitCode: behavior.exitCode ?? 0,
          stdout,
          stderr,
          outputBytes: Buffer.byteLength(stdout + stderr, 'utf8'),
          outputBudgetExceeded: behavior.outputBudgetExceeded === true,
        };
        emitObj(ev);
        if (behavior.emitDuplicateJobExited === true) {
          emitObj(ev);
        }
      });
      return;
    }

    if (msg.type === 'terminate') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({ reqId: msg.reqId, ok: true, jobId: msg.jobId, alreadyClosed: true });
        return;
      }
      advanceClock(0.8);
      emitObj({ reqId: msg.reqId, ok: true, jobId: msg.jobId, terminated: true, inBudget: true });
      return;
    }

    if (msg.type === 'verify') {
      const job = activeJobs.get(msg.jobId);
      if (!job) {
        emitObj({
          reqId: msg.reqId,
          ok: false,
          exited: false,
          verified: false,
          descendantsChecked: false,
          rootExited: false,
          remainingPids: [],
          reason: 'UNKNOWN_OR_CLOSED_JOB',
        });
        return;
      }
      job.verifyCalls += 1;
      const behavior = sampleBehavior(job.sampleIdx, job) ?? {};
      const custom = typeof behavior.onVerify === 'function' ? behavior.onVerify({ reqId: msg.reqId, job }) : null;
      if (custom) {
        if (custom.hangVerify === true) return; // never reply to exercise verify timeout!
        advanceClock(custom.delayMs ?? 0.8);
        if (custom.closeJob === true) activeJobs.delete(msg.jobId);
        if (typeof custom.rawBuffer !== 'undefined') {
          emitRawBytes(custom.rawBuffer);
        } else {
          emitObj(custom.reply);
        }
        return;
      }
      advanceClock(0.8);
      activeJobs.delete(msg.jobId);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        jobId: msg.jobId,
        exited: true,
        verified: true,
        descendantsChecked: true,
        rootExited: true,
        assignedCount: 0,
        remainingPids: [],
        reason: null,
      });
      return;
    }

    if (msg.type === 'shutdown') {
      const unresolved = activeJobs.size;
      const empty = unresolved === 0;
      activeJobs.clear();
      advanceClock(1.0);
      emitObj({
        reqId: msg.reqId,
        ok: true,
        shutdown: true,
        expiredBeforeOrDuringShutdown: false,
        inBudgetVerified: empty,
        allVerifiedEmpty: empty,
        unresolvedCount: unresolved,
      });
      queueMicrotask(() => {
        if (!closed) {
          closed = true;
          child.emit('close', 0, null);
        }
      });
    }
  };

  child.stdin = {
    write(chunk) {
      if (closed) return;
      rx += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      let nl;
      while ((nl = rx.indexOf('\n')) !== -1) {
        const line = rx.slice(0, nl).replace(/\r$/, '');
        rx = rx.slice(nl + 1);
        if (line.length > 0) handleLine(line);
      }
    },
    end() {
      if (!closed) {
        closed = true;
        queueMicrotask(() => child.emit('close', 0, null));
      }
    },
    destroy() {
      this.end();
    },
  };

  return child;
}

function makeClient(clock,extra={}){return new LowPerturbationBrokerClientR2({receipt:DISPOSABLE_STAGE_A_RECEIPT,mode:'power-status-v2',expectedHelperBinarySha256:FROZEN_HELPER_SHA,syntheticTransport:true,transportFactory:()=>{throw new Error("TEST_TRANSPORT_NOT_STARTED");},now:clock.now,timeOrigin:TIME_ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,...extra});}
async function run(options={}){
 const clock=createVirtualClock(),rpc=[];let broker;
 const createBrokerClient=()=>{
  const C=options.baseline?Win32JobBrokerClientV4:LowPerturbationBrokerClientR2;
  broker=new C({receipt:DISPOSABLE_STAGE_A_RECEIPT,mode:'power-status-v2',expectedHelperBinarySha256:FROZEN_HELPER_SHA,syntheticTransport:true,now:clock.now,timeOrigin:TIME_ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,observationLimits:options.limits,
    transportFactory:()=>createFakeBrokerV4Process({advanceClock:clock.advance,sampleBehavior:options.behavior,chunkSize:options.chunkSize,wireSuffix:options.suffix,padJsonWhitespace:options.pad,emitRawHook:ctx=>{rpc.push(structuredClone(ctx.msg));return options.rawHook?.({...ctx,broker,clock});}})});
  if(!options.baseline&&options.beforeInterpret){const original=broker.afterSampleObservation;broker.afterSampleObservation=function(ctx){options.beforeInterpret({...ctx,broker});return Reflect.apply(original,this,[ctx]);};}
  return broker;
 };
 const fn=options.baseline?runStageBPhase1SequentialR2:runLowPerturbationPhase1R2;
 const phase=await fn({receipt:DISPOSABLE_STAGE_A_RECEIPT,helperBinarySha256:FROZEN_HELPER_SHA,createBrokerClient,readMemory:options.readMemory??(()=>({availableMiB:3000,logicalCpus:12})),now:clock.now,timeOrigin:TIME_ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,samplerKind:'synthetic',afterSampleHook:ctx=>options.hook?.({...ctx,clock}),abortSignal:options.signal,sharedCleanupDeadlineAt:options.cleanupCutoff?()=>options.cleanupCutoff(clock):null});
 return {phase,broker,rpc,clock};
}
const shape=(r)=>{const copy=structuredClone(r.phase);delete copy.observation;return copy;};
function failure(kind,index=1){return i=>i!==index?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:kind!=='H3',descendantsChecked:kind!=='H3',rootExited:kind!=='H3',...(kind==='H3'?{}:{assignedCount:kind==='H2'?2:1}),remainingPids:kind==='H2'?[job.pid,job.pid+1]:[job.pid],reason:kind==='H3'?'JOB_QUERY_FAILED':'OWNED_TREE_REMAINS'}}};}
let cleanPromise;const clean=()=>cleanPromise??=run();
const cls=r=>r.phase.observation.classification.classification;
const closed=r=>{assert.equal(r.phase.unresolvedContainers,0);assert.equal(r.phase.cleanupProof.cleanupComplete,true);assert.equal(r.phase.brokerShutdown.exitCode,0);};

test('LP01 exact baseline RPC/sample equivalence: Online plus H1/H2/H3 and malformed proof',async()=>{
 for(const kind of ['Online','H1','H2','H3','malformed']){
  const behavior=kind==='Online'?undefined:kind==='malformed'?i=>i!==1?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:'bad',descendantsChecked:true,rootExited:true,assignedCount:1,remainingPids:[job.pid],reason:'OWNED_TREE_REMAINS'}}}:failure(kind);
  const base=await run({baseline:true,behavior}),lp=kind==='Online'?await clean():await run({behavior});
  assert.deepEqual(lp.rpc,base.rpc,kind);assert.deepEqual(shape(lp),shape(base),kind);closed(lp);
  if(kind==='Online')assert.equal(cls(lp),'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');
  else if(kind==='malformed')assert.equal(cls(lp),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
  else assert.equal(cls(lp),`${kind==='H1'?'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT':kind==='H2'?'H2_NON_ROOT_PROCESS_OBSERVED':'H3_JOB_QUERY_FAILED_OBSERVED'}`);
 }
});
test('LP02 only baseline JSON parsing before forwarding; no interpretation before cleanup; write semantics',()=>{
 const clock=createVirtualClock(),lp=makeClient(clock),base=new Win32JobBrokerClientV4({receipt:DISPOSABLE_STAGE_A_RECEIPT,mode:'power-status-v2',expectedHelperBinarySha256:FROZEN_HELPER_SHA,syntheticTransport:true,transportFactory:()=>{throw new Error('TEST_TRANSPORT_NOT_STARTED');},now:clock.now});
 const original=JSON.parse;let count=0;JSON.parse=(...args)=>{count++;return original(...args);};
 try{base.onStdoutData(Buffer.from('{"reqId":99,"ok":true}\n'));const expected=count;count=0;lp.onStdoutData(Buffer.from('{"reqId":99,"ok":true}\n'));assert.equal(count,expected);assert.equal(count,1);assert.equal(lp.lpFrames.length,0);assert.equal(lp.lpInterpretations,0);}finally{JSON.parse=original;}
 const stream={write(...args){assert.equal(this,stream);assert.equal(args[0],buffer);assert.equal(args[1],callback);return false;}},buffer=Buffer.from('x'),callback=()=>{};
 const owner=makeClient(clock,{transportFactory:()=>{const child=new EventEmitter();child.pid=72001;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=stream;return child;}});owner.start();assert.equal(stream.write(buffer,callback),false);
 const marker=new Error('writer-error');const broken=makeClient(clock,{transportFactory:()=>{const child=new EventEmitter();child.pid=72002;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin={write(){throw marker;}};return child;}});broken.start();assert.throws(()=>broken.child.stdin.write(buffer),e=>e===marker);
});
test('LP03 exact bytes: split UTF8/CRLF,coalesced frames,copied buffer immunity and fragmented real protocol',async()=>{
 const lp=makeClient(createVirtualClock());const out=Buffer.from('{"reqId":1,"type":"hello","sessionId":"s","label":"গ্রাহক"}\r\n{"reqId":2,"type":"set-cleanup-cutoff"}\n');const incoming=Buffer.from('{"reqId":1,"ok":true,"sessionId":"s"}\r\n{"reqId":2,"ok":true}\n');
 for(let i=0;i<out.length;i++)lp.capture('out',out.subarray(i,i+1));for(let i=0;i<incoming.length;i+=3)lp.capture('in',incoming.subarray(i,i+3));const savedOut=Buffer.from(out);out.fill(0);lp.interpret();assert.equal(lp.lpFault,null);assert.deepEqual(Buffer.concat(lp.lpEntries.filter(e=>e.direction==='out').map(e=>e.bytes)),savedOut);assert.equal(lp.lpFrames.length,4);assert.equal(lp.lpBytes,savedOut.length+incoming.length);
 const fragmented=await run({chunkSize:19,suffix:'\r\n',pad:true});assert.equal(cls(fragmented),'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');closed(fragmented);
});
test('LP04 cumulative byte/metadata caps fence launches but preserve cleanup and shutdown traffic',async()=>{
 for(const limits of [{rawBytes:900},{metadataRecords:1}]){const r=await run({limits});assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert(r.rpc.filter(x=>x.type==='launch').length<=1);assert(r.rpc.some(x=>x.type==='shutdown'));closed(r);await assert.rejects(r.broker.launchContainedQuery({}),/LP1_/);}
 const forced=await run({behavior:failure('H1',0),rawHook:({msg,broker})=>{if(msg.type==='verify'&&msg.reqId===4)broker.lpLimits.rawBytes=broker.lpBytes;}});assert.equal(cls(forced),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert(forced.rpc.some(x=>x.type==='terminate'));closed(forced);
 const ending=await run({rawHook:({msg,broker})=>{if(msg.type==='shutdown')broker.lpLimits.rawBytes=broker.lpBytes;}});assert.equal(ending.phase.samples.length,30);assert.equal(cls(ending),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');closed(ending);
});
test('LP05 strict Online and honest no-query power provenance stop before next launch',async()=>{
 for(const [name,behavior,n]of [['Offline',()=>({stdout:'Offline\n'}),1],['Unknown',()=>({stdout:'Unknown\n'}),1],['transition',i=>({stdout:i<2?'Online\n':'Unknown\n'}),3]]){const r=await run({behavior});assert.equal(r.rpc.filter(x=>x.type==='launch').length,n,name);assert.equal(cls(r),'HOST_OR_POWER_STOP_WITH_OBSERVATION_PROVENANCE');closed(r);}
 let reads=0;const r=await run({readMemory:()=>({availableMiB:++reads<4?3000:1400,logicalCpus:12})});const last=r.phase.observation.samples.at(-1);assert.equal(last.launched,false);assert.equal(last.acPower,null);assert.equal(last.powerObservation,'unobserved-no-query');assert.equal(cls(r),'HOST_OR_POWER_STOP_WITH_OBSERVATION_PROVENANCE');closed(r);
});
test('LP06 hook occurs after cleanup,retains sample time and charges actual overrun to original schedule',async()=>{
 const r=await run({hook:({rawSample,broker,clock})=>{assert.equal(rawSample.cleanupComplete,true);assert.equal(broker.activeJobIds.size,0);assert(broker.lpInterpretations>0);clock.advance(1001);}});assert.equal(r.rpc.filter(x=>x.type==='launch').length,1);assert.equal(r.phase.abortedReason,'SAMPLER_OVERLAP');assert.equal(r.phase.overlaps,1);assert(r.phase.samples[0].callEnd<r.clock.now());closed(r);
 const late=await run({hook:({clock})=>clock.advance(61000)});assert.equal(late.rpc.filter(x=>x.type==='launch').length,1);assert.equal(cls(late),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');
});
test('LP07 raw schema,unbound identities and replay are fail-closed',async()=>{
 const duplicate=await run({behavior:i=>i===0?{emitDuplicateJobExited:true}:{}});assert.equal(cls(duplicate),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(duplicate.rpc.filter(x=>x.type==='launch').length,1);closed(duplicate);
 const wrong=await run({behavior:i=>i!==0?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:'foreign',exited:true,verified:true,descendantsChecked:true,rootExited:true,assignedCount:0,remainingPids:[],reason:null}}}});assert.equal(cls(wrong),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(wrong.broker.lpFault?.reason,'LP1_REPLY_JOB_IDENTITY');
 const missingFinal=await run({behavior:failure('H1',0),beforeInterpret:({broker})=>{const index=broker.lpEntries.findIndex(e=>e.direction==='in'&&JSON.parse(e.bytes.toString()).reqId===6);assert(index>=0);const [removed]=broker.lpEntries.splice(index,1);broker.lpBytes-=removed.bytes.length;}});assert.equal(cls(missingFinal),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(missingFinal.broker.lpFault?.reason,'LP1_MISSING_SAMPLE_REPLY_OR_FINAL_PROOF');closed(missingFinal);
 const lp=makeClient(createVirtualClock());lp.capture('in',Buffer.from('{"reqId":55,"ok":true}\n'));lp.interpret();assert.equal(lp.lpFault.reason,'LP1_REPLY_IDENTITY_OR_REPLAY');
});
test('LP08 forced cleanup order and original failure semantics preserved without grace/retry',async()=>{
 const r=await run({behavior:failure('H1',0)});assert.deepEqual(r.rpc.filter(x=>['verify','terminate'].includes(x.type)).map(x=>x.type),['verify','terminate','verify']);assert.deepEqual(r.phase.samples[0].reasons,['OWNED_QUERY_TERMINATED']);assert.equal(cls(r),'H1_COMPATIBLE_ROOT_ONLY_SNAPSHOT');closed(r);
});
test('LP09 timeout,EOF,abort and immutable cleanup remain bounded and honestly classified',async()=>{
 const timeout=await run({behavior:()=>({hangJobExit:true})});assert.equal(cls(timeout),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert(timeout.phase.samples[0].reasons.length>0);assert(timeout.phase.cleanupProof.cleanupDeadlineAt-timeout.phase.cleanupProof.cleanupCompletedAt<=5000);
 let cutoff=null;const controller=new AbortController();const abort=await run({signal:controller.signal,cleanupCutoff:()=>cutoff,hook:({clock})=>{cutoff??=clock.now()+5000;controller.abort();}});assert.equal(abort.phase.cleanupProof.cleanupDeadlineAt,cutoff);closed(abort);assert.equal(abort.rpc.filter(x=>x.type==='launch').length,1);
 const suspended=await run({rawHook:({msg,emitObj})=>{if(msg.type==='resume'){emitObj({reqId:msg.reqId,ok:false,jobId:msg.jobId,reason:'TEST_RESUME_DENIED'});return true;}}});assert.equal(cls(suspended),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert(suspended.rpc.some(x=>x.type==='terminate'));closed(suspended);
 const eof=await run({rawHook:({msg,child})=>{if(msg.type==='verify'){child.stdin.end();return true;}}});assert.equal(cls(eof),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert(eof.phase.cleanupProof);assert.equal(eof.phase.brokerShutdown.exited,true);
});
test('LP10 parsing forbidden while owned;malformed or partial capture never becomes success',async()=>{
 const lp=makeClient(createVirtualClock());lp.capture('in',Buffer.from('{bad json}\n'));lp.activeJobIds.add('owned');assert.throws(()=>lp.interpret(),/INTERPRET_BEFORE_OWNED_CLEANUP/);assert.equal(lp.lpInterpretations,0);lp.activeJobIds.clear();lp.interpret();assert.equal(lp.lpFault.reason,'LP1_FRAME_PARSE_ERROR');
 const partial=makeClient(createVirtualClock());partial.capture('in',Buffer.from('{"reqId":1'));partial.interpret();assert.equal(partial.lpFault.reason,'LP1_INCOMPLETE_FRAME_AT_BOUNDARY');
 const late=await run({hook:({record,broker})=>{if(record.sampleIndex===0)broker.onStdoutData(Buffer.from('{"reqId":9999,"ok":true}\n'));}});assert.equal(late.rpc.filter(x=>x.type==='launch').length,1);assert.equal(cls(late),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');closed(late);
});
test('LP11 clean and H1 outcomes preserve uncertainty and missing-error provenance',async()=>{
 const r=await clean();assert.equal(cls(r),'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');for(const key of ['stageBPassed','performanceAcceptanceEvidence','provesSpontaneousDrain','claimsV7FailureVanished'])assert.equal(r.phase.observation.classification[key],false);
 for(const proof of r.phase.observation.proofs){assert.equal(proof.win32Error,null);assert.equal(proof.win32ErrorProvenance,'unavailable_in_frozen_broker_v4_wire');}
});
test('LP12 engineering CLI cannot activate or execute;full source freeze and old histories enforced',()=>{
 assert.equal(executeLP1EngineeringCli(['--run','anything']).error,'LP1_ENGINEERING_ONLY_NO_REGISTERED_PHYSICAL_PACKET');assert.throws(()=>new LowPerturbationBrokerClientR2({syntheticTransport:false}),/ENGINEERING_ONLY_NATIVE_NOT_REGISTERED/);
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..'),contract=JSON.parse(fs.readFileSync(path.join(root,LP1_CONTRACT))),hash=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
 const sourcePins={...contract.baseline.sourcePins,...Object.fromEntries(contract.newSourceScope.map(f=>[f,hash(path.join(root,f))]))};const manifest={format:'stressforge-lp1-engineering-source-v1',executable:false,nativeExecutionAuthorized:false,attemptsAuthorized:0,sourcePins};assert.equal(verifyLP1EngineeringSource({manifest,repoRoot:root}).pinnedFiles,40);assert.throws(()=>verifyLP1EngineeringSource({manifest:{...manifest,nativeExecutionAuthorized:true},repoRoot:root}),/ENGINEERING_ONLY/);
});
test('LP13 output and wire budgets bounded without eviction or hidden truncation',async()=>{
 const r=await run({limits:{serializedBytes:200}});assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(r.phase.observation.rawEvidenceRetained,true);assert(r.broker.rawWire().length>0);assert(r.broker.lpBytes<=LP1_LIMITS.rawBytes);
 const lp=makeClient(createVirtualClock(),{observationLimits:{rawBytes:4}});lp.capture('in',Buffer.from('1234'));lp.capture('in',Buffer.from('5'));assert.equal(lp.lpBytes,4);assert.equal(lp.lpEntries.length,1);const first=lp.lpFault;lp.capture('in',Buffer.from('more'));assert.equal(lp.lpFault,first);assert.equal(lp.lpEntries[0].bytes.toString(),'1234');
});
test('LP14 guard sensitivity: no interpretation before forwarding and irreversible stop fence',async()=>{
 const lp=makeClient(createVirtualClock());lp.lpStop='LP1_TEST_STOP';let writes=0;lp.child={stdin:{write(){writes++;}}};await assert.rejects(lp.launchContainedQuery({scopeId:'blocked'}),/LP1_TEST_STOP/);assert.equal(writes,0);
 const r=await clean();const bad=structuredClone(r.phase);bad.samples[0].acPower=null;assert.notEqual(r.broker.classify(bad).classification,'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');
});

test('LP15 regression: wrong,missing,string and nonpositive resume PID cannot classify clean',async()=>{
 for(const [label,pid]of [['wrong',999999],['missing',undefined],['string','9101'],['zero',0],['fraction',1.5]]){
  const r=await run({rawHook:({msg,child})=>{if(msg.type==='resume'){const emit=child.stdout.emit;child.stdout.emit=function(type,bytes,...rest){if(type==='data'){const raw=JSON.parse(bytes);if(raw.state==='running'){if(pid===undefined)delete raw.pid;else raw.pid=pid;bytes=Buffer.from(JSON.stringify(raw)+'\n');child.stdout.emit=emit;}}return Reflect.apply(emit,this,[type,bytes,...rest]);};}}});
  assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC',label);assert.equal(r.broker.lpFault?.reason,'LP1_RESUME_PID_IDENTITY',label);assert.equal(r.rpc.filter(x=>x.type==='launch').length,1);closed(r);
 }
});
test('LP16 regression: contradictory verify semantics invalidate H3 and complete-exit evidence',async()=>{
 const good=await run({behavior:failure('H3',0)});assert.equal(cls(good),'H3_JOB_QUERY_FAILED_OBSERVED');closed(good);
 for(const variant of [{ok:false},{exited:true},{rootExited:true},{assignedCount:0,remainingPids:[]}]){
  const r=await run({behavior:i=>i!==0?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[job.pid],reason:'JOB_QUERY_FAILED',...variant}}}});
  assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC',JSON.stringify(variant));assert.equal(r.broker.lpFault?.reason,'LP1_VERIFY_SEMANTICS');closed(r);
 }
});
test('LP17 regression: same-length raw/base mismatch rejected;original normalized promise identity retained',async()=>{
 const mismatch=await run({behavior:failure('H1',0),beforeInterpret:({broker})=>{for(const entry of broker.lpEntries){if(entry.direction!=='in')continue;const raw=JSON.parse(entry.bytes);if(raw.reason==='OWNED_TREE_REMAINS'){const size=entry.bytes.length;raw.remainingPids[0]++;entry.bytes=Buffer.from(JSON.stringify(raw)+'\n');assert.equal(entry.bytes.length,size);}}}});
 assert.equal(cls(mismatch),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(mismatch.broker.lpFault?.reason,'LP1_RAW_BASE_PROOF_DISAGREEMENT');closed(mismatch);
 const prototype=Win32JobBrokerClientV4.prototype,owned=Object.hasOwn(prototype,'verifyJob'),old=prototype.verifyJob,proof={ok:true,remainingPids:[]},promise=Promise.resolve(proof);prototype.verifyJob=function(){this.nextReqId++;return promise;};
 try{const observer=makeClient(createVirtualClock());assert.equal(observer.verifyJob('job-test'),promise);await promise;assert.equal(observer.lpNormalizedProofs[0].proof,proof);}finally{if(owned)prototype.verifyJob=old;else delete prototype.verifyJob;}
 const marker=new Error('verify-rejection'),rejected=Promise.reject(marker);prototype.verifyJob=function(){this.nextReqId++;return rejected;};
 try{const observer=makeClient(createVirtualClock()),result=observer.verifyJob('job-test');assert.equal(result,rejected);await assert.rejects(result,e=>e===marker);}finally{if(owned)prototype.verifyJob=old;else delete prototype.verifyJob;}
});
test('LP18 regression: every accepted serialized limit bounds even its failure envelope',async()=>{
 for(const cap of [200,201,255,1024]){const r=await run({limits:{serializedBytes:cap}});assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');assert.equal(r.phase.observation.rawEvidenceRetained,true);assert(Buffer.byteLength(JSON.stringify(r.phase.observation))<=cap,'fallback exceeds '+cap);assert(r.broker.rawWire().length>0);closed(r);}
 for(const cap of [1,16])assert.throws(()=>makeClient(createVirtualClock(),{observationLimits:{serializedBytes:cap}}),/LP1_INVALID_SERIALIZED_LIMIT/);
 assert.equal(LP1_LIMITS.serializedBytes,4194304);
});
test('LP19 regression: cancellation during running/suspended query matches frozen teardown/cutoff',async()=>{
 async function cancelCase(baseline,state){const controller=new AbortController();let cutoff=null,cancelled=false;const r=await run({baseline,signal:controller.signal,cleanupCutoff:()=>cutoff,rawHook:({msg,emitObj,activeJobs,clock})=>{if(msg.type==='resume'&&!cancelled){assert.equal(activeJobs.size,1);cancelled=true;if(state==='running'){const job=activeJobs.get(msg.jobId);emitObj({reqId:msg.reqId,ok:true,state:'running',jobId:msg.jobId,pid:job.pid});}queueMicrotask(()=>{cutoff=clock.now()+5000;controller.abort();});return true;}}});return {...r,cutoff,cancelled};}
 for(const state of ['running','suspended']){const base=await cancelCase(true,state),lp=await cancelCase(false,state);assert.equal(lp.cancelled,true);assert.deepEqual(lp.rpc,base.rpc,state);assert.equal(lp.rpc.filter(x=>x.type==='launch').length,1,state);assert.equal(lp.phase.cleanupProof.cleanupDeadlineAt,lp.cutoff,state);assert.equal(lp.phase.cleanupProof.cleanupDeadlineAt,base.phase.cleanupProof.cleanupDeadlineAt,state);assert.equal(lp.phase.brokerShutdown.exited,true,state);assert.equal(cls(lp),'INVALID_OR_INCOMPLETE_DIAGNOSTIC');if(lp.phase.cleanupProof.cleanupComplete)assert.equal(lp.phase.unresolvedContainers,0);else assert(lp.phase.unresolvedContainers>0||lp.phase.cleanupProof.timedOut||lp.phase.cleanupProof.reason==='CLEANUP_INCOMPLETE');}
});

test('LP20 regression: frozen non-exited branches never emit empty PID lists;root fallback stays valid',async()=>{
 function firstReply(variant){return i=>i!==0?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:true,descendantsChecked:true,rootExited:true,assignedCount:1,remainingPids:[job.pid],reason:'OWNED_TREE_REMAINS',...variant}}};}
 for(const variant of [{assignedCount:1,remainingPids:[]},{assignedCount:2,remainingPids:[]},{rootExited:false,assignedCount:0,remainingPids:[]},{rootExited:false,assignedCount:2,remainingPids:[]},{exited:true}]){const r=await run({behavior:firstReply(variant)});assert.equal(cls(r),'INVALID_OR_INCOMPLETE_DIAGNOSTIC',JSON.stringify(variant));assert.equal(r.broker.lpFault?.reason,'LP1_VERIFY_SEMANTICS');closed(r);}
 const behavior=firstReply({rootExited:false,assignedCount:0});const r=await run({behavior}),baseline=await run({baseline:true,behavior});assert.deepEqual(r.rpc,baseline.rpc);assert.deepEqual(shape(r),shape(baseline));assert.equal(r.broker.lpFault,null);assert.equal(cls(r),'OTHER_NON_AFFIRMATIVE_INITIAL_VERIFY');closed(r);
});
