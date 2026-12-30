import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import EventEmitter from 'node:events';
import {ROOT,BASELINE,BASELINE_SHA,NEW_SOURCES,BOUNDS,NAMESPACE,REGISTRATION,RUN,sha,createLP1TestEngine,getLP1Context,claimLP1BrokerStart,safePath} from '../lib/timing-r2-lp1-native-binding.mjs';
import {LP1NativeObserver} from '../lib/timing-r2-lp1-native-observer.mjs';
import {runLP1NativePhase1} from '../lib/timing-r2-lp1-native-phase1.mjs';
import {writeEvidence,verifyEvidence} from '../lib/timing-r2-lp1-native-persist-worker.mjs';
import {boundedEvidenceWorker,summarizeLP1} from '../lib/timing-r2-lp1-native-persistence.mjs';
import {executeLP1NativeCli} from '../timing-feasibility-r2-lp1-native.mjs';
import {Win32JobBrokerClientV4} from '../lib/timing-r2-win32-broker-client-v4.mjs';
import {runStageBPhase1SequentialR2} from '../lib/timing-r2-stage-b-runner.mjs';
import {LowPerturbationBrokerClientR2} from '../lib/timing-r2-low-perturbation-observer.mjs';
import {TIMING_R2_SHA} from '../lib/timing-r2-core.mjs';
import {createVirtualClock,createFakeBrokerV4Process} from './lp1-native-fixtures.mjs';
const read=(root,p)=>fs.readFileSync(path.join(root,p));
function fixture({memory=()=>({availableMiB:4096,logicalCpus:12}),behavior=()=>({}),rawHook=null,signal=null,childError=false,invalidPid=false}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'sf-lp1-native-test-'));
 const base=JSON.parse(read(ROOT,BASELINE)),contract=JSON.parse(read(ROOT,base.contractFile));
 const pins={...base.sourcePins,...contract.baseline.preservedHistoryPins,[BASELINE]:BASELINE_SHA,[base.contractFile]:base.contractSha256};
 for(const b of Object.values(contract.baseline.reusedFrozenBinaries).filter(b=>b&&typeof b==='object'&&b.file)){pins[b.file]=b.sha256;pins[b.sourceFile]=b.sourceSha256;pins[b.buildProvenanceFile]=b.buildProvenanceSha256;}
 for(const p of [...Object.keys(pins),...NEW_SOURCES]){const dst=path.join(root,p);fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(path.join(ROOT,p),dst);}
 const sourcePins=Object.fromEntries([...Object.keys(base.sourcePins),...NEW_SOURCES].map(p=>[p,sha(read(root,p))]));
 const runtime={platform:'win32',arch:'x64',node:'test-only',nodeExecutableSha256:'f'.repeat(64),osRelease:'test-only'};
 const packet={format:'stressforge-lp1-native-packet-v1',runId:RUN,executable:false,nativeExecutionAuthorized:false,attemptsAuthorized:0,bounds:BOUNDS,namespace:NAMESPACE,extraNativeQueries:false,phases2And3:false,rebuild:false,automaticRetry:false,sourcePins,sourceInventorySha256:sha(Buffer.from(JSON.stringify(Object.entries(sourcePins).sort(([a],[b])=>a.localeCompare(b))))),binaries:{powerStatusHelperExe:contract.baseline.reusedFrozenBinaries.powerStatusHelperExe,jobBrokerV4Exe:contract.baseline.reusedFrozenBinaries.jobBrokerV4Exe},runtime};
 const save=(p,obj)=>fs.writeFileSync(path.join(root,p),JSON.stringify(obj));
 const activate=()=>{save(NAMESPACE.packet,packet);const packetHash=sha(read(root,NAMESPACE.packet));save(REGISTRATION,{format:'stressforge-lp1-native-registration-v1',state:'independently-reviewed',packetSha256:packetHash,runId:RUN});save(NAMESPACE.receipt,{format:'stressforge-lp1-native-owner-receipt-v1',runId:RUN,packetSha256:packetHash,sourceInventorySha256:packet.sourceInventorySha256,nativeExecutionAuthorized:true,attemptsAuthorized:1,automaticRetry:false,rebuildAuthorized:false});};activate();
 const clock=createVirtualClock(),rpc=[];let starts=0,child;
 const transportFactory=()=>{starts++;assert(fs.existsSync(path.join(root,NAMESPACE.output,NAMESPACE.marker)),'marker before spawn');child=createFakeBrokerV4Process({advanceClock:clock.advance,sampleBehavior:behavior,emitRawHook:ctx=>rawHook?.({...ctx,clock})});const write=child.stdin.write;child.stdin.write=function(b,...args){rpc.push(JSON.parse(Buffer.from(b).toString()));return Reflect.apply(write,this,[b,...args]);};if(invalidPid)child.pid=undefined;if(childError)queueMicrotask(()=>child.emit('error',new Error('injected startup failure')));return child;};
 const engine=createLP1TestEngine({root,readMemory:memory,runtime:()=>runtime,transportFactory,now:clock.now,timeOrigin:1796224292343.893,setTimer:clock.setTimer,clearTimer:clock.clearTimer,abortSignal:signal});
 const cleanup=()=>{assert(root.startsWith(path.join(os.tmpdir(),'sf-lp1-native-test-')));fs.rmSync(root,{recursive:true,force:true});};
 return {root,packet,engine,clock,rpc,save,activate,cleanup,get starts(){return starts;},get child(){return child;}};
}
test('NI01 production CLI remains disabled; caller flags and forged binding cannot enable native',async()=>{
 const before=fs.existsSync(path.join(ROOT,NAMESPACE.output));
 assert.match((await executeLP1NativeCli(['--run'])).error,/REGISTRATION_PENDING/);
 assert.match((await executeLP1NativeCli(['--run','--synthetic'])).error,/EXACT_CLI/);
 assert.throws(()=>new LP1NativeObserver({nativeAuthorized:true}),/BINDING/);
 await assert.rejects(runLP1NativePhase1({}),/BINDING/);assert.equal(fs.existsSync(path.join(ROOT,NAMESPACE.output)),before);
});
test('NI02 exact registration,receipt,packet,source,binary,runtime and closure gates',()=>{
 const cases=[f=>f.save(REGISTRATION,{state:'pending'}),f=>f.save(NAMESPACE.receipt,{nativeExecutionAuthorized:true}),f=>{f.packet.bounds={...BOUNDS,maxSamples:31};f.activate();},f=>{f.packet.runtime={...f.packet.runtime,node:'wrong'};f.activate();},f=>{delete f.packet.sourcePins[NEW_SOURCES[0]];f.activate();},f=>fs.appendFileSync(path.join(f.root,NEW_SOURCES[0]),'changed'),f=>fs.appendFileSync(path.join(f.root,f.packet.binaries.jobBrokerV4Exe.file),'changed'),f=>{f.packet.extraNativeQueries=true;f.activate();}];
 for(const mutate of cases){const f=fixture();try{mutate(f);assert.throws(()=>f.engine.verify(),/LP1_/);assert.equal(f.starts,0);assert(!fs.existsSync(path.join(f.root,NAMESPACE.output)));}finally{f.cleanup();}}
});
test('NI03 host and source are rechecked before exclusive consumption; no spawn on rejection',()=>{
 let ready=true;const f=fixture({memory:()=>({availableMiB:ready?4096:1535,logicalCpus:12})});
 try{const b=f.engine.verify();ready=false;assert.throws(()=>claimLP1BrokerStart(b),/HOST_NOT_READY/);assert.equal(f.starts,0);assert(!fs.existsSync(path.join(f.root,NAMESPACE.output)));ready=true;fs.appendFileSync(path.join(f.root,NEW_SOURCES[0]),'changed');assert.throws(()=>claimLP1BrokerStart(b),/SOURCE_PIN/);assert.equal(f.starts,0);}finally{f.cleanup();}
});
test('NI04 one-shot marker precedes start; second binding/concurrent attempt cannot reuse output',()=>{
 const f=fixture();try{const a=f.engine.verify(),b=f.engine.verify();const one=claimLP1BrokerStart(a);assert(fs.existsSync(path.join(one.output,NAMESPACE.marker)));assert.throws(()=>claimLP1BrokerStart(a),/CONSUMED/);assert.throws(()=>claimLP1BrokerStart(b),/OUTPUT_EXISTS/);assert.equal(f.starts,0);one.transport();assert.equal(f.starts,1);assert.throws(()=>one.transport(),/TRANSPORT_ALREADY_USED/);f.child.stdin.end();}finally{f.cleanup();}
});
test('NI05 native driver with injected transport executes exactly 30 anchored calls and verified teardown',async()=>{
 const f=fixture();try{const b=f.engine.verify(),r=await runLP1NativePhase1(b);assert.equal(r.exitCode,0,JSON.stringify(r.evidence));assert.equal(f.starts,1);assert.equal(r.phase.completedCount,30);assert(r.phase.samples.every(s=>s.valid&&s.cleanupComplete&&s.acPower===true));assert.deepEqual(r.phase.samples.map(s=>s.plannedTickOffsetMs),Array.from({length:30},(_,i)=>i*1000));assert.equal(r.phase.cleanupProof.unresolvedContainers,0);assert.equal(r.evidence.summary.outcome,'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');assert.equal(r.evidence.summary.stage8Accepted,false);assert.equal(f.rpc.filter(x=>x.type==='launch').length,30);assert.equal(f.rpc.filter(x=>x.type==='shutdown').length,1);assert(verifyEvidence(path.join(f.root,NAMESPACE.output)).verified);}finally{f.cleanup();}
});
test('NI06 first non-affirmative initial proof retains failure/raw bytes and stops after existing teardown',async()=>{
 const f=fixture({behavior:i=>i!==1?{}:{onVerify:({reqId,job})=>job.verifyCalls!==1?null:{reply:{reqId,ok:true,jobId:job.jobId,exited:false,verified:false,descendantsChecked:false,rootExited:false,remainingPids:[job.pid],reason:'JOB_QUERY_FAILED'}}}});
 try{const r=await runLP1NativePhase1(f.engine.verify());assert.equal(r.exitCode,0);assert.equal(r.phase.completedCount,2);assert.equal(r.evidence.summary.outcome,'H3_JOB_QUERY_FAILED_OBSERVED');assert.equal(f.rpc.filter(x=>x.type==='launch').length,2);assert.equal(f.rpc.filter(x=>x.type==='terminate').length,1);const raw=JSON.parse(read(f.root,NAMESPACE.output+'/capture.json'));assert(raw.wire.length>0);assert(raw.wire.some(e=>Buffer.from(e.bytesBase64,'base64').toString().includes('JOB_QUERY_FAILED')));assert(r.phase.cleanupProof.cleanupComplete);}finally{f.cleanup();}
});
test('NI07 host rejection consumes zero; Offline sample consumes once and fences further launches',async()=>{
 const low=fixture({memory:()=>({availableMiB:2047,logicalCpus:12})});try{const r=await runLP1NativePhase1(low.engine.verify());assert.equal(r.attemptConsumed,false);assert.equal(low.starts,0);assert(!fs.existsSync(path.join(low.root,NAMESPACE.output)));}finally{low.cleanup();}
 const f=fixture({behavior:()=>({stdout:'Offline\n'})});try{const r=await runLP1NativePhase1(f.engine.verify());assert.equal(f.starts,1);assert.equal(f.rpc.filter(x=>x.type==='launch').length,1);assert.equal(r.evidence.summary.stage8Accepted,false);}finally{f.cleanup();}
});
test('NI08 persistence failure/partial writes and tampering never verify as clean evidence',()=>{
 const f=fixture();try{claimLP1BrokerStart(f.engine.verify());const output=path.join(f.root,NAMESPACE.output);assert.throws(()=>verifyEvidence(output),/FILE_SET/);assert.throws(()=>writeEvidence({output,phase:{x:'x'.repeat(25165825)},capture:{},summary:{},packetHash:'x',runId:RUN}),/ARTIFACT_LIMIT/);assert.throws(()=>verifyEvidence(output),/FILE_SET/);}finally{f.cleanup();}
});
test('NI09 bounded writer terminates hung worker and treats early exit as incomplete',async()=>{
 class Hung extends EventEmitter{constructor(){super();}async terminate(){this.terminated=true;return 0;}}
 let fire;const p=boundedEvidenceWorker({}, {WorkerClass:Hung,setTimer:fn=>(fire=fn,1),clearTimer:()=>{}});fire();assert.equal((await p).error,'LP1_PERSISTENCE_TIMEOUT');
 class Exited extends Hung{constructor(){super();queueMicrotask(()=>this.emit('exit',1));}}
 assert.match((await boundedEvidenceWorker({},{WorkerClass:Exited})).error,/PERSISTENCE_EXIT/);
});
test('NI10 cleanup debt overrides clean-looking observation and forged path is rejected',()=>{
 assert.equal(summarizeLP1({cleanupProof:{cleanupComplete:false,unresolvedContainers:1},observation:{classification:{classification:'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES'}}}).outcome,'FAILED_UNRESOLVED_OWNERSHIP');
 for(const p of ['../x','a/../b','/tmp/x','C:/x','a\\b'])assert.throws(()=>safePath(ROOT,p,{allowMissing:true}),/PATH/);
});
test('NI11 saved byte hashes catch modified/truncated/missing evidence',async()=>{
 const f=fixture();try{await runLP1NativePhase1(f.engine.verify());const output=path.join(f.root,NAMESPACE.output);const captureFile=path.join(output,'capture.json'),bytes=fs.readFileSync(captureFile);const original=Buffer.from(bytes);bytes[20]=bytes[20]===65?66:65;fs.writeFileSync(captureFile,bytes);assert.throws(()=>verifyEvidence(output),/ARTIFACT_HASH/);fs.writeFileSync(captureFile,original);fs.appendFileSync(captureFile,' ');assert.throws(()=>verifyEvidence(output),/ARTIFACT_HASH/);fs.unlinkSync(path.join(output,'capture.json'));assert.throws(()=>verifyEvidence(output),/FILE_SET/);}finally{f.cleanup();}
});
test('NI12 baseline 40-source freeze and pending production registration remain intact',()=>{
 assert.equal(sha(read(ROOT,BASELINE)),BASELINE_SHA);const b=JSON.parse(read(ROOT,BASELINE));for(const[p,h]of Object.entries(b.sourcePins))assert.equal(sha(read(ROOT,p)),h,p);assert.equal(JSON.parse(read(ROOT,REGISTRATION)).nativeExecutionAuthorized,false);
});

test('NI13 native adapter preserves baseline RPCs and all original sample/cleanup fields',async()=>{
 const f=fixture();try{
  const native=await runLP1NativePhase1(f.engine.verify()),clock=createVirtualClock(),rpc=[];
  const base=await runStageBPhase1SequentialR2({receipt:{proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true,stageBCompilationAndNativeAuthorized:false},helperBinarySha256:f.packet.binaries.powerStatusHelperExe.sha256,createBrokerClient:opts=>new Win32JobBrokerClientV4({...opts,syntheticTransport:true,now:clock.now,timeOrigin:1796224292343.893,setTimer:clock.setTimer,clearTimer:clock.clearTimer,transportFactory:()=>createFakeBrokerV4Process({advanceClock:clock.advance,emitRawHook:({msg})=>{rpc.push(structuredClone(msg));}})}),readMemory:()=>({availableMiB:4096,logicalCpus:12}),now:clock.now,timeOrigin:1796224292343.893,setTimer:clock.setTimer,clearTimer:clock.clearTimer,samplerKind:'synthetic'});
  const actual=structuredClone(native.phase);delete actual.observation;assert.deepEqual(actual,base);assert.deepEqual(f.rpc,rpc);
 }finally{f.cleanup();}
});
test('NI14 cancellation during suspended/running ownership fences new calls and preserves cutoff',async()=>{
 for(const state of ['suspended','running']){
  const controller=new AbortController();let cancelled=false,cutoff;
  const f=fixture({signal:controller.signal,rawHook:({msg,emitObj,activeJobs,clock})=>{
   if(msg.type==='resume'&&!cancelled){cancelled=true;assert.equal(activeJobs.size,1);if(state==='running'){const job=activeJobs.get(msg.jobId);emitObj({reqId:msg.reqId,ok:true,state:'running',jobId:msg.jobId,pid:job.pid});}queueMicrotask(()=>{cutoff=clock.now()+5000;controller.abort();});return true;}
  }});
  try{const r=await runLP1NativePhase1(f.engine.verify());assert(cancelled);assert.equal(f.rpc.filter(x=>x.type==='launch').length,1);assert.equal(r.phase.cleanupProof.cleanupDeadlineAt,cutoff);assert.equal(r.phase.brokerShutdown.exited,true);assert.equal(r.evidence.summary.stage8Accepted,false);assert.notEqual(r.evidence.summary.outcome,'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');}finally{f.cleanup();}
 }
});
test('NI15 Unknown power and malformed capture remain unaccepted; host loss stops before next launch',async()=>{
 const unknown=fixture({behavior:()=>({stdout:'Unknown\n'})});try{const r=await runLP1NativePhase1(unknown.engine.verify());assert.equal(unknown.rpc.filter(x=>x.type==='launch').length,1);assert.equal(r.evidence.summary.outcome,'INCOMPLETE_HOST_GATE');}finally{unknown.cleanup();}
 let reads=0;const f=fixture({memory:()=>({availableMiB:++reads<4?4096:1535,logicalCpus:12})});try{const r=await runLP1NativePhase1(f.engine.verify());assert(f.rpc.filter(x=>x.type==='launch').length<=1);assert.notEqual(r.evidence.summary?.outcome,'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');}finally{f.cleanup();}
});
test('NI16 raw overflow accounts dropped bytes; even small inline fallback preserves bounded raw buffer',()=>{
 const f=fixture();try{const broker=new LP1NativeObserver(f.engine.verify());broker.capture('in',Buffer.alloc(1048576,32));broker.capture('in',Buffer.alloc(4));assert.equal(broker.lpBytes,1048576);assert.equal(broker.lp1DroppedBytes,4);assert.equal(broker.lpFault.reason,'LP1_RAW_BYTE_LIMIT');broker.lpLimits.serializedBytes=190;const r=broker.finalizeObservation({cleanupProof:{cleanupComplete:true,unresolvedContainers:0},samples:[],abortedReason:null});assert(Buffer.byteLength(JSON.stringify(r))<=190);assert.equal(broker.rawWire().length,1);}finally{f.cleanup();}
});

test('NI17 independent-review regression: stripped clean raw/proofs cannot be blessed by normal writer',async()=>{
 const f=fixture();try{const result=await runLP1NativePhase1(f.engine.verify()),output=path.join(f.root,NAMESPACE.output);const phase=JSON.parse(read(f.root,NAMESPACE.output+'/phase.json')),capture=JSON.parse(read(f.root,NAMESPACE.output+'/capture.json')),summary=result.evidence.summary;phase.observation.wire=[];phase.observation.proofs=[];phase.observation.frames=[];capture.wire=[];capture.capturedBytes=0;capture.normalizedProofs=[];
  for(const name of ['phase.json','capture.json','summary.json','manifest.json'])fs.unlinkSync(path.join(output,name));
  assert.throws(()=>writeEvidence({output,phase,capture,summary,packetHash:summary.packetSha256,runId:RUN}),/WIRE_/);
 }finally{f.cleanup();}
});
test('NI18 independent-review regression: asynchronous child error is caught,consumed and saved',async()=>{
 const f=fixture({childError:true});try{const r=await runLP1NativePhase1(f.engine.verify());assert.equal(f.starts,1);assert(fs.existsSync(path.join(f.root,NAMESPACE.output,NAMESPACE.marker)));assert.equal(r.evidence.verified,true);assert.match(JSON.stringify(r.phase),/LP1_CHILD_START_ERROR/);assert.notEqual(r.evidence.summary.outcome,'INCONCLUSIVE_NO_RECURRENCE_IN_30_SAMPLES');assert.equal(f.rpc.filter(x=>x.type==='launch').length,0);}finally{f.cleanup();}
});

test('NI19 partial startup with missing PID never fabricates verified cleanup',async()=>{
 const f=fixture({childError:true,invalidPid:true});try{const r=await runLP1NativePhase1(f.engine.verify());assert.equal(f.starts,1);assert.equal(r.evidence.verified,true);assert.equal(r.phase.cleanupProof.cleanupComplete,false);assert.equal(r.evidence.summary.outcome,'FAILED_UNRESOLVED_OWNERSHIP');assert.equal(f.rpc.filter(x=>x.type==='launch').length,0);}finally{f.cleanup();}
});
test('NI20 offline sample linkage and private factory isolation cannot be bypassed',async()=>{
 const f=fixture();try{const b=f.engine.verify();assert.equal(getLP1Context(b).transportFactory,undefined);assert.equal(getLP1Context(b).verify,undefined);const r=await runLP1NativePhase1(b),output=path.join(f.root,NAMESPACE.output),phase=JSON.parse(read(f.root,NAMESPACE.output+'/phase.json')),capture=JSON.parse(read(f.root,NAMESPACE.output+'/capture.json'));capture.sampleBindings.forEach(x=>{x.launched=false;});for(const name of ['phase.json','capture.json','summary.json','manifest.json'])fs.unlinkSync(path.join(output,name));assert.throws(()=>writeEvidence({output,phase,capture,summary:r.evidence.summary,packetHash:r.evidence.summary.packetSha256,runId:RUN}),/SAMPLE_BINDING/);}finally{f.cleanup();}
});

test('NI21 independent-review regression: wire Offline output cannot retain Online clean records',async()=>{
 const f=fixture();try{const r=await runLP1NativePhase1(f.engine.verify()),output=path.join(f.root,NAMESPACE.output),phase=JSON.parse(read(f.root,NAMESPACE.output+'/phase.json')),capture=JSON.parse(read(f.root,NAMESPACE.output+'/capture.json'));
  capture.wire.forEach(e=>{let text=Buffer.from(e.bytesBase64,'base64').toString().replaceAll('Online','Offline');if(e.direction==='in'){const msg=JSON.parse(text);if(msg.type==='job-exited'){msg.outputBytes=Buffer.byteLength(msg.stdout+msg.stderr,'utf8');text=JSON.stringify(msg)+'\n';}}e.bytesBase64=Buffer.from(text).toString('base64');});capture.capturedBytes=capture.wire.reduce((n,e)=>n+Buffer.from(e.bytesBase64,'base64').length,0);phase.observation.wire=capture.wire;phase.observation.capturedBytes=capture.capturedBytes;
  const replay=new LowPerturbationBrokerClientR2({receipt:{proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true},expectedHelperBinarySha256:f.packet.binaries.powerStatusHelperExe.sha256,syntheticTransport:true,transportFactory:()=>{throw new Error('OFFLINE_ONLY');},now:()=>0});replay.lpEntries=capture.wire.map(e=>({...e,bytes:Buffer.from(e.bytesBase64,'base64')}));replay.lpNormalizedProofs=capture.normalizedProofs;replay.interpret();assert.equal(replay.lpFault,null);phase.observation.frames=replay.lpFrames;
  for(const name of ['phase.json','capture.json','summary.json','manifest.json'])fs.unlinkSync(path.join(output,name));assert.throws(()=>writeEvidence({output,phase,capture,summary:r.evidence.summary,packetHash:r.evidence.summary.packetSha256,runId:RUN}),/WIRE_POWER/);
 }finally{f.cleanup();}
});
