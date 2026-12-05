// V2 (additive) derived from frozen test/timing-r2-m3-integration.test.mjs; see docs/REGION-LAB-M3-CLEANUP-PROOF-V2-2026-12-03.md. Only the listed identity/import lines differ.
import {verifyM3SavedRun,assertM3SavedPackageIdentity} from '../lib/timing-r2-m3-verifier-v2.mjs';
import EventEmitter from 'node:events';import {computeLocalImportClosureR2} from '../lib/timing-r2-harness.mjs';import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {MessageChannel} from 'node:worker_threads';
import {createVirtualClock,createFakeBrokerV4Process} from './lp1-native-fixtures.mjs';
import {Win32JobBrokerClientV5} from '../lib/timing-r2-win32-broker-client-v5.mjs';
import {createM3TestBinding,prepareM3PhysicalBinding,FROZEN_M3_BINARIES,M3_PROVENANCE,getM3Context,M3_NAMESPACE,ROOT,M3_ENTRIES,V8_PACKET,validateM3Proposal,m3ExpectedInventory,verifyM3Engineering} from '../lib/timing-r2-m3-binding-v2.mjs';
import {M3BrokerSession} from '../lib/timing-r2-m3-session-v2.mjs';import {M3ResourceProxy} from '../lib/timing-r2-m3-proxy.mjs';
import {OwnedHostSamplerR2,powerStatusQuerySpecR2} from '../lib/timing-r2-host-sampler.mjs';
import {makePlansR2,packetR2,TIMING_R2_SHA,hashR2} from '../lib/timing-r2-core.mjs';
import {collectTimingCellV3} from '../lib/timing-r2-m3-collector.mjs';import {validateTimingCellV3CleanupV2 as validateTimingCellV3} from '../lib/timing-r2-m3-cleanup-proof-v2.mjs';
import {SyntheticWorkerEndpointV3,createResourceWorkerHandlerV3,createEchoWorkerHandlerV3} from '../lib/timing-r2-m3-workers.mjs';
import {runM3Campaign} from '../lib/timing-r2-m3-campaign-v2.mjs';
import {executeM3Cli} from '../timing-feasibility-r2-m3-v2.mjs';
const ORIGIN=1796224292343.893,helperSha=Object.values(FROZEN_M3_BINARIES)[0],memory=()=>({availableMiB:4096,logicalCpus:12});
function manualClock(){let t=20000,id=0;const timers=new Map();return {now:()=>t,advance:ms=>{t+=ms;},setTimer:(fn,ms)=>{const n=++id;timers.set(n,{fn,at:t+Math.max(0,ms)});return n;},clearTimer:n=>timers.delete(n),async drive(p){let settled=false,value,error;p.then(v=>{settled=true;value=v;},e=>{settled=true;error=e;});for(let i=0;i<20000&&!settled;i++){for(let j=0;j<8;j++)await new Promise(r=>setImmediate(r));if(settled)break;let best;for(const [n,v]of timers)if(!best||v.at<best.v.at)best={n,v};if(!best)break;timers.delete(best.n);t=Math.max(t,best.v.at);best.v.fn();}assert(settled,'manual clock did not settle');if(error)throw error;return value;}};}
function setup({behavior=()=>({}),manual=false}={}){
 const clock=manual?manualClock():createVirtualClock(20000),rpc=[];let child,starts=0;
 const receipt={proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true,stageBCompilationAndNativeAuthorized:false};
 const binding=createM3TestBinding({helperSha,createBroker:opts=>new Win32JobBrokerClientV5({...opts,receipt,syntheticTransport:true,mode:'power-status-v2',expectedHelperBinarySha256:helperSha,transportFactory:()=>{starts++;child=createFakeBrokerV4Process({helperSha,advanceClock:clock.advance,sampleBehavior:behavior,emitRawHook:({msg})=>{rpc.push(structuredClone(msg));}});const emit=child.stdout.emit;child.stdout.emit=function(type,bytes){if(type==='data'){const msg=JSON.parse(Buffer.from(bytes).toString());if(msg.type==='hello-ack'){msg.protocolVersion=6;msg.brokerVersion=5;msg.helperDetachedNoConsoleLaunch=true;msg.remainingProcessImageTelemetrySupported=true;bytes=Buffer.from(JSON.stringify(msg)+'\n');}}return Reflect.apply(emit,this,[type,bytes]);};return child;}})});
 const session=new M3BrokerSession(binding,{generation:'m3-test',resourceGeneration:'resource-test',now:clock.now,timeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer});
 return {clock,binding,session,rpc,get starts(){return starts;}};
}
test('M3-01 production path refuses pending registration before any physical action',async()=>{
 assert.throws(()=>prepareM3PhysicalBinding(),/REGISTRATION_PENDING/);assert.throws(()=>new M3BrokerSession({},{generation:'fake'}),/PRIVATE_BINDING/);
 const r=await executeM3Cli(['--measure']);assert.equal(r.exitCode,2);assert(!fs.existsSync(path.join(ROOT,M3_NAMESPACE.output,M3_NAMESPACE.ledger)));
});
test('M3-02 one parent V5 broker,shared immutable cutoff and no worker broker',async()=>{
 const f=setup();await Promise.all([f.session.start(),f.session.start()]);const cut=ORIGIN+f.clock.now()+5000;await f.session.beginCleanup(cut);await f.session.beginCleanup(cut);await assert.rejects(f.session.beginCleanup(cut+1),/IMMUTABLE/);const close=await f.session.close(cut);assert.equal(f.starts,1);assert.equal(close.processInventory.resourceWorkerBrokerCount,0);assert.equal(close.cleanupComplete,true);assert.equal(f.rpc.filter(x=>x.type==='set-cleanup-cutoff').length,1);
});
test('M3-03 Owned R2 parent sampler enforces frozen power workload and strong empty exit proof',async()=>{
 const f=setup();await f.session.start();const s=f.session.sampler({role:'parent',generation:'parent-test',readMemory:memory});const r=await s.sample({tickOffsetMs:0,preflight:true});assert(r.valid,JSON.stringify(r.reasons));assert.equal(r.acPower,true);assert.equal(f.session.scopes.size,0);const cut=ORIGIN+f.clock.now()+5000;await f.session.beginCleanup(cut);assert((await s.close({cleanupDeadlineEpochMs:cut})).cleanupComplete);assert((await f.session.close(cut)).cleanupComplete);
});
test('M3-04 foreign/forged workload and closed sessions cannot launch a child',async()=>{
 const f=setup();await f.session.start();await assert.rejects(f.session.launch({role:'common',generation:'resource-test',spec:{profile:'shell'},deadlineEpoch:ORIGIN+f.clock.now()+5000}),/FIXED_SPEC/);await f.session.beginCleanup(ORIGIN+f.clock.now()+5000);await assert.rejects(f.session.launch({role:'parent',generation:'p',spec:powerStatusQuerySpecR2({helperBinarySha256:helperSha}),deadlineEpoch:ORIGIN+f.clock.now()+5000}),/FENCED/);assert.equal(f.rpc.filter(x=>x.type==='launch').length,0);await f.session.close();
});
test('M3-05 real MessageChannel proxy translates proof clocks and retains parent-owned containment',async()=>{
 const f=setup({manual:true});await f.session.start();const {port1,port2}=new MessageChannel();f.session.attachPort(port1);const workerOrigin=ORIGIN+10000,workerNow=()=>f.clock.now()-10000;
 const proxy=new M3ResourceProxy({port:port2,generation:'resource-test',now:workerNow,timeOrigin:workerOrigin,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer});
 const s=new OwnedHostSamplerR2({kind:'synthetic',receipt:getM3Context(f.binding).receipt,helperBinarySha256:helperSha,role:'common',generation:'resource-test',now:workerNow,timeOrigin:workerOrigin,setTimer:f.clock.setTimer,clearTimer:f.clock.clearTimer,dependencies:{synthetic:true,readMemory:memory,startOwnedQuery:(...args)=>proxy.startOwnedQuery(...args)}});
 try{const r=await f.clock.drive(s.sample({tickOffsetMs:0,preflight:true}));assert.equal(r.valid,true,JSON.stringify(r.reasons));assert.equal(f.starts,1);assert.equal(f.session.scopes.size,0);}finally{const cut=ORIGIN+f.clock.now()+5000;await f.session.beginCleanup(cut);await s.close({cleanupDeadlineEpochMs:cut});proxy.close();await f.session.close(cut);}
});
async function collectSynthetic(mode,rps=40){
 const clock=createVirtualClock(20000),receipt={proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true},generation='resource-synthetic',echoGeneration='echo-synthetic';
 let fakeQuery=0;const makeSampler=()=>({mode:'synthetic',generation,sample:async({tickOffsetMs})=>({callStart:clock.now(),callEnd:clock.now(),memoryCapturedAt:clock.now(),queryLaunchRequestedAt:clock.now(),brokerResumeAckAt:clock.now(),queryCompletedAt:clock.now(),cleanupCompletedAt:clock.now(),scopeId:'synthetic-q'+(++fakeQuery),pid:10000+fakeQuery,availableMiB:4096,logicalCpus:12,acPower:true,valid:true,cleanupComplete:true,reasons:[]}),close:async()=>({closed:true,cleanupComplete:true,unresolvedScopeIds:[],faults:[],unverifiedQueries:0})});
 let resource,echo;const common=makeSampler();resource=new SyntheticWorkerEndpointV3({role:'resource',generation,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,handler:createResourceWorkerHandlerV3({generation,sampler:common,now:clock.now,timeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,send:m=>resource.emit(m)})});
 echo=new SyntheticWorkerEndpointV3({role:'echo',generation:echoGeneration,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,handler:createEchoWorkerHandlerV3({generation:echoGeneration,now:clock.now,timeOrigin:ORIGIN,send:m=>echo.emit(m)})});
 const p=makePlansR2().find(p=>p.cell.mode===mode&&p.cell.rps===rps),parent=mode==='baseline'?null:{...makeSampler(),generation:'parent-synthetic'};
 const raw=await collectTimingCellV3(p,{runId:'timing-r2-m3-synthetic',receipt,kind:'synthetic',workers:{resource,echo},parentSampler:parent,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,readProcessRssMiB:()=>100,eventLoopUtilization:()=>({utilization:0})});return {raw,plan:p,validation:validateTimingCellV3(p,raw,{sourceStable:true})};
}
test('M3-06 all three modes use R2 seed/plans with complete timer,resource and cleanup evidence',async()=>{
 for(const mode of ['baseline','monitoring','messaging']){const r=await collectSynthetic(mode);assert.equal(r.raw.proposalSha256,TIMING_R2_SHA);assert.equal(r.plan.cell.seed,9209);assert.equal(r.validation.operationalValid,true,mode+':'+JSON.stringify(r.validation.reasons));assert.equal(r.raw.commonResources.length,15);assert.equal(r.raw.parentResources.length,mode==='baseline'?0:15);assert(r.raw.cleanupComplete);assert.equal(r.validation.stage8Complete,false);}
});
test('M3-07 validator rejects altered raw chronology,power,timer traces and cleanup',async()=>{
 const r=await collectSynthetic('baseline');for(const mutate of [raw=>raw.roots[0].sentParent=raw.roots[0].scheduledParent-1,raw=>raw.commonResources[0].acPower=null,raw=>raw.cleanupComplete=false,raw=>raw.roots[0].callbacks=[]]){const copy=structuredClone(r.raw);mutate(copy);assert.equal(validateTimingCellV3(r.plan,copy,{sourceStable:true}).operationalValid,false);}
});
test('M3-08 campaign preflight failure consumes once before its callback and preserves all unexecuted cells',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));try{const binding=createM3TestBinding({createBroker:()=>{throw new Error('NO_BROKER_IN_CAMPAIGN_TEST');}});let preflights=0;const r=await runM3Campaign(binding,{dependencies:{output:dir,root:dir,runId:'timing-r2-m3-test',packageSha:'a'.repeat(64),inventory:'b'.repeat(64),readHost:memory,now:()=>0,sourceStable:()=>true,pause:async()=>{},collect:async()=>{throw new Error('MUST_NOT_COLLECT');},abortCleanup:async()=>({cleanupComplete:true,noOwnedResources:true}),preflight:async()=>{preflights++;assert(fs.existsSync(path.join(dir,M3_NAMESPACE.ledger)));return {valid:false,acPower:null,cleanupComplete:true};}}});assert.equal(preflights,1);assert.equal(r.attemptConsumed,true);assert.equal(r.artifacts.filter(x=>x.notExecuted).length,9);assert.equal(r.classification,'inconclusive');assert(fs.existsSync(path.join(r.runDirectory,'report.json')));}finally{assert(dir.startsWith(path.join(os.tmpdir(),'sf-m3-test-')));fs.rmSync(dir,{recursive:true,force:true});}
});
test('M3-09 insufficient RAM consumes no attempt and changes no real ledger',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});const r=await runM3Campaign(b,{dependencies:{readHost:()=>({availableMiB:2047,logicalCpus:12}),sourceStable:()=>true,abortCleanup:async()=>({cleanupComplete:true}),now:()=>0,pause:async()=>{},preflight:async()=>{},collect:async()=>{},output:dir}});assert.equal(r.attemptConsumed,false);assert.equal(fs.readdirSync(dir).length,0);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
export {setup,collectSynthetic};
test('M3-10 review R1 exact proposal closure includes every executing M3 module',()=>{
 const v8=JSON.parse(fs.readFileSync(path.join(ROOT,V8_PACKET))),base=v8.pinnedStageBExecutableHarness.stageBSourceClosurePins;
 const closure=computeLocalImportClosureR2(M3_ENTRIES,ROOT),keys=[...new Set([...Object.keys(base),...Object.keys(FROZEN_M3_BINARIES),...Object.keys(M3_PROVENANCE),...M3_ENTRIES,...closure])].sort();
 const sourcePins=Object.fromEntries(keys.map(p=>[p,hashR2(fs.readFileSync(path.join(ROOT,p)))]));
 const pkg={format:'stressforge-timing-r2-m3-measurement-v2',executable:false,nativeExecutionAuthorized:false,attemptsAuthorized:0,proposalSha256:TIMING_R2_SHA,limits:packetR2().limits,plans:makePlansR2(),namespace:M3_NAMESPACE,frozenBinaries:FROZEN_M3_BINARIES,frozenProvenance:M3_PROVENANCE,sourcePins,inventorySha256:hashR2(sourcePins),runId:'timing-r2-m3-proposal'};
 assert.equal(validateM3Proposal(pkg).verified,true);
 const missing=structuredClone(pkg);delete missing.sourcePins['calibration/region-lab/lib/timing-r2-m3-campaign-v2.mjs'];missing.inventorySha256=hashR2(missing.sourcePins);assert.throws(()=>validateM3Proposal(missing),/COMPLETE_EXECUTION_CLOSURE/);
 const wrong=structuredClone(pkg);wrong.limits.maxSendLatenessP99Ms=6;assert.throws(()=>validateM3Proposal(wrong),/METHOD_CHANGED/);
});
test('M3-11 review R2 failed cutoff still invokes bounded shutdown and retains failure',async()=>{
 const f=setup();await f.session.start();let shutdown=0;const original=f.session.broker.shutdown.bind(f.session.broker);f.session.broker.setCleanupCutoff=async()=>{throw new Error('injected cutoff failure');};f.session.broker.shutdown=async opts=>{shutdown++;return original(opts);};const r=await f.session.close(ORIGIN+f.clock.now()+5000);assert.equal(shutdown,1);assert.equal(r.cleanupComplete,false);assert(r.faults.some(x=>x.includes('injected cutoff failure')));
});
test('M3-12 review R3 raw subphase identity is persisted and validator rejects omissions',async()=>{
 const r=await collectSynthetic('monitoring');for(const s of [...r.raw.commonResources,...r.raw.parentResources])for(const k of ['queryLaunchRequestedAt','brokerResumeAckAt','queryCompletedAt','cleanupCompletedAt','scopeId','pid'])assert.notEqual(s[k],undefined,k);
 for(const k of ['queryLaunchRequestedAt','brokerResumeAckAt','queryCompletedAt','cleanupCompletedAt','scopeId','pid']){const raw=structuredClone(r.raw);delete raw.commonResources[0][k];assert.equal(validateTimingCellV3(r.plan,raw,{sourceStable:true}).operationalValid,false,k);}
});
test('M3-13 review R4 campaign deadline races a hung preflight and cleanup itself is bounded',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-')),clock=manualClock();let preflightStarted=false,cleanupEpoch;
 try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});const r=await clock.drive(runM3Campaign(b,{dependencies:{output:dir,runId:'timing-r2-m3-watchdog',packageSha:'a',inventory:'b',readHost:memory,now:clock.now,timeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,sourceStable:()=>true,pause:async()=>{},collect:async()=>{},preflight:async()=>{preflightStarted=true;return new Promise(()=>{});},abortCleanup:async opts=>{cleanupEpoch=opts.cleanupDeadlineEpochMs;return new Promise(()=>{});}}}));assert(preflightStarted);assert.equal(r.reason,'M3_CAMPAIGN_WATCHDOG');assert.equal(cleanupEpoch,ORIGIN+20000+packetR2().limits.campaignWatchdogMs+5000);assert.equal(r.abortProof.cleanupComplete,false);assert.equal(r.artifacts.length,9);assert(r.artifacts.every(a=>a.notExecuted));}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('M3-14 review R5 IPC exhaustion fences once and bounds retained diagnostics',async()=>{
 const f=setup();await f.session.start();class FakePort extends EventEmitter{postMessage(){}start(){}close(){this.wasClosed=true;}}const p=new FakePort();f.session.attachPort(p);
 for(let i=1;i<=4096;i++)p.emit('message',{reqId:i,type:'forbidden',generation:'resource-test'});
 await new Promise(r=>setImmediate(r));assert.equal(f.session.closing,true);assert.equal(p.wasClosed,true);assert(f.session.faults.length<=64);assert.equal(f.session.faults.filter(x=>x==='M3_PORT_RECORD_LIMIT').length,1);await f.session.close();
});
test('M3-15 review R6 source-check throw keeps executed raw file manifested',async()=>{
 const saved=await collectSynthetic('baseline'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));let collected=false;
 try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});const r=await runM3Campaign(b,{dependencies:{output:dir,runId:'timing-r2-m3-drift',packageSha:'a',inventory:'b',readHost:memory,now:()=>0,sourceStable:()=>{if(collected)throw new Error('injected source drift');return true;},pause:async()=>{},preflight:async()=>({valid:true,acPower:true,cleanupComplete:true}),abortCleanup:async()=>({cleanupComplete:true,noOwnedResources:true}),collect:async(p,{runId})=>{collected=true;return {...saved.raw,runId};}}});const entry=r.artifacts.find(x=>x.cellId===saved.plan.cell.cellId);assert.equal(entry.executed,true);assert.notEqual(entry.notExecuted,true);assert(entry.file);assert.match(entry.invalidReason,/SOURCE_CHECK_FAILED/);const manifest=JSON.parse(fs.readFileSync(path.join(r.runDirectory,'manifest.json')));assert(manifest.files[entry.file]);assert.equal(r.classification,'inconclusive');}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('M3-16 full nine-cell injected campaign verifies offline without claiming physical success',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});let preflights=0,cells=0;
  const r=await runM3Campaign(b,{dependencies:{output:dir,runId:'timing-r2-m3-allcells',packageSha:'a',inventory:'b',readHost:memory,now:()=>0,sourceStable:()=>true,preflight:async()=>{preflights++;return {valid:true,acPower:true,cleanupComplete:true};},pause:async()=>{},abortCleanup:async()=>({cleanupComplete:true}),collect:async(p,{runId})=>{cells++;const value=await collectSynthetic(p.cell.mode,p.cell.rps);return {...value.raw,runId};}}});
  assert.equal(preflights,1);assert.equal(cells,9);assert.equal(r.classification,'synthetic_timing_screen_passed');assert.equal(r.acceptance,false);assert.equal(r.stage8Complete,false);assert.equal(verifyM3SavedRun(r.runDirectory).verified,true);
  const first=r.artifacts.find(a=>a.file),file=path.join(r.runDirectory,first.file);fs.appendFileSync(file,' ');assert.throws(()=>verifyM3SavedRun(r.runDirectory),/ARTIFACT_HASH/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('M3-17 endpoint ownership survives failed worker termination despite clean broker proof',async()=>{
 const f=setup();await f.session.start();let closes=0;const endpoint={worker:{},exited:false,close:async()=>{closes++;return {closed:true,exited:false,timedOut:true,unresolvedRpc:0};}};
 f.session.trackEndpoints([endpoint],['echo-thread']);const r=await f.session.close();assert.equal(closes,1);assert.equal(r.cleanupComplete,false);assert.equal(r.unresolvedContainers,1);assert.equal(getM3Context(f.binding).sessions.has(f.session),true);assert.equal(r.endpointCleanup[0].cleanupComplete,false);
});
test('M3-18 concurrent endpoint close shares exact promise and never refreshes cutoff',async()=>{
 const clock=createVirtualClock(20000);let closes=0,terminations=0,resource;resource=new SyntheticWorkerEndpointV3({role:'resource',generation:'close-test',now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,onTerminate:async()=>{terminations++;},handler:async m=>{if(m.type==='init')resource.emit({type:'ready',generation:'close-test'});if(m.type==='close'){closes++;resource.emit({type:'closed',rpcId:m.rpcId,generation:'close-test',cleanup:{cleanupComplete:true}});}}});await resource.start();const cutoff=ORIGIN+clock.now()+5000;const a=resource.close({deadlineAt:clock.now()+5000,cleanupDeadlineEpochMs:cutoff}),b=resource.close({deadlineAt:clock.now()+10000,cleanupDeadlineEpochMs:cutoff+5000});assert.equal(a,b);await Promise.all([a,b]);assert.equal(closes,1);assert.equal(terminations,1);
});
test('M3-19 explicit owner abort before start consumes nothing',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-')),controller=new AbortController();controller.abort();try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});await assert.rejects(runM3Campaign(b,{signal:controller.signal,dependencies:{output:dir,readHost:memory,now:()=>0,sourceStable:()=>true,preflight:async()=>{},collect:async()=>{},pause:async()=>{},abortCleanup:async()=>{}}}),/ABORTED_BEFORE_CONSUMPTION/);assert.equal(fs.readdirSync(dir).length,0);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('M3-20 raw from a different run is retained but can never pass campaign validation',async()=>{
 const saved=await collectSynthetic('baseline'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});const r=await runM3Campaign(b,{dependencies:{output:dir,runId:'timing-r2-m3-lineage',packageSha:'a',inventory:'b',readHost:memory,now:()=>0,sourceStable:()=>true,preflight:async()=>({valid:true,acPower:true,cleanupComplete:true}),collect:async()=>saved.raw,pause:async()=>{},abortCleanup:async()=>({cleanupComplete:true})}});assert.match(r.reason,/RAW_LINEAGE/);assert.equal(r.classification,'inconclusive');assert(r.artifacts[0].file);assert.throws(()=>verifyM3SavedRun(r.runDirectory),/RAW_LINEAGE/);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('M3-21 engineering verifier rejects empty or partial inventories',()=>{const pins=m3ExpectedInventory(),m={format:'stressforge-r2-m3-engineering-v2',nativeExecutionAuthorized:false,attemptsAuthorized:0,sourcePins:pins,sourceInventorySha256:hashR2(pins)};assert.equal(verifyM3Engineering(m).verified,true);assert.throws(()=>verifyM3Engineering({...m,sourcePins:{},sourceInventorySha256:hashR2({})}),/ENGINEERING_CLOSURE/);const broken=structuredClone(m);broken.sourcePins['calibration/region-lab/lib/timing-r2-m3-campaign-v2.mjs']='0'.repeat(64);assert.throws(()=>verifyM3Engineering(broken),/ENGINEERING_PIN/);});
async function savedPartialFixture(){
 const saved=await collectSynthetic('baseline'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));let collected=false;
 const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});
 const r=await runM3Campaign(b,{dependencies:{output:dir,runId:'timing-r2-m3-offline',packageSha:'a',inventory:'b',readHost:memory,now:()=>0,sourceStable:()=>{if(collected)throw new Error('source drift');return true;},preflight:async()=>({valid:true,acPower:true,cleanupComplete:true}),pause:async()=>{},abortCleanup:async()=>({cleanupComplete:true}),collect:async(p,{runId})=>{collected=true;return {...saved.raw,runId};}}});
 return {dir,r,change(file,fn){const f=path.join(r.runDirectory,file),value=JSON.parse(fs.readFileSync(f));fn(value);fs.writeFileSync(f,JSON.stringify(value));const mp=path.join(r.runDirectory,'manifest.json'),m=JSON.parse(fs.readFileSync(mp));m.files[file]=hashR2(fs.readFileSync(f));fs.writeFileSync(mp,JSON.stringify(m));}};
}
test('M3-22 review verifier cannot promote synthetic evidence into physical mode',async()=>{
 const f=await savedPartialFixture();try{assert(verifyM3SavedRun(f.r.runDirectory).verified);f.change('report.json',r=>{r.testOnly=false;});assert.throws(()=>verifyM3SavedRun(f.r.runDirectory),/KIND_PROVENANCE/);f.change('registration.json',r=>{r.testOnly=false;});assert.throws(()=>verifyM3SavedRun(f.r.runDirectory),/RAW_KIND_PROVENANCE/);}finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test('M3-23 review verifier rejects contradictory standalone/report preflight even with correct hashes',async()=>{
 const f=await savedPartialFixture();try{assert(verifyM3SavedRun(f.r.runDirectory).verified);f.change('preflight.json',p=>{p.valid=false;p.acPower=null;});assert.throws(()=>verifyM3SavedRun(f.r.runDirectory),/PREFLIGHT_COPY_DISAGREEMENT/);}finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('M3-24 review physical evidence cannot mix proposal run/inventory identities',()=>{const pkg={runId:'timing-r2-a',inventorySha256:'a'},reg={inventorySha256:'a'},report={runId:'timing-r2-a'};assert.equal(assertM3SavedPackageIdentity(pkg,reg,report),true);assert.throws(()=>assertM3SavedPackageIdentity(pkg,reg,{runId:'timing-r2-b'}),/SAVED_IDENTITY/);assert.throws(()=>assertM3SavedPackageIdentity(pkg,{inventorySha256:'b'},report),/SAVED_IDENTITY/);});

// ===================== CLEANUP-PROOF V2 (new, additive) =====================
import {validateTimingCellV3 as validateFrozenV1} from '../lib/timing-r2-m3-collector.mjs';
import {cleanupProofReasonsV2} from '../lib/timing-r2-m3-cleanup-proof-v2.mjs';
/** Legit evidence. physical=true runs the REAL M3BrokerSession close/endpoint-tracking over the fake V5 broker. */
async function collectLegit(mode,{physical=false}={}){
 const f=physical?setup():null,clock=physical?f.clock:createVirtualClock(20000),receipt={proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true},generation='resource-synthetic',echoGeneration='echo-synthetic';
 let fakeQuery=0;const makeSampler=()=>({mode:'synthetic',generation,sample:async()=>({callStart:clock.now(),callEnd:clock.now(),memoryCapturedAt:clock.now(),queryLaunchRequestedAt:clock.now(),brokerResumeAckAt:clock.now(),queryCompletedAt:clock.now(),cleanupCompletedAt:clock.now(),scopeId:'synthetic-q'+(++fakeQuery),pid:10000+fakeQuery,availableMiB:4096,logicalCpus:12,acPower:true,valid:true,cleanupComplete:true,reasons:[]}),close:async()=>({closed:true,cleanupComplete:true,unresolvedScopeIds:[],faults:[],unverifiedQueries:0})});
 let resource,echo;const common=makeSampler();resource=new SyntheticWorkerEndpointV3({role:'resource',generation,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,handler:createResourceWorkerHandlerV3({generation,sampler:common,now:clock.now,timeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,send:m=>resource.emit(m)})});
 echo=new SyntheticWorkerEndpointV3({role:'echo',generation:echoGeneration,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,handler:createEchoWorkerHandlerV3({generation:echoGeneration,now:clock.now,timeOrigin:ORIGIN,send:m=>echo.emit(m)})});
 const p=makePlansR2().find(p=>p.cell.mode===mode&&p.cell.rps===40),parent=mode==='baseline'?null:{...makeSampler(),generation:'parent-synthetic'};
 let containmentCoordinator;
 if(physical){
  await f.session.start();const endpoints=[resource,echo,...(parent?[parent]:[])];f.session.trackEndpoints(endpoints,['resource-thread','echo-thread',...(parent?['sampler']:[])]);
  for(const e of endpoints){const original=e.close;e.close=async opts=>{await f.session.beginCleanup(opts.cleanupDeadlineEpochMs);return original.call(e,opts);};}
  containmentCoordinator=f.session.coordinator;
 }
 const raw=await collectTimingCellV3(p,{runId:'timing-r2-m3-synthetic',receipt,kind:'synthetic',workers:{resource,echo},parentSampler:parent,containmentCoordinator,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,readProcessRssMiB:()=>100,eventLoopUtilization:()=>({utilization:0})});
 if(physical){
  raw.kind='physical-timing-feasibility-r2';raw.broker=await f.session.close(f.session.cutoff);const finished=clock.now();raw.cleanup.finishedParent=finished;raw.cleanup.durationMs=finished-raw.cleanup.startedParent;raw.cleanup.deadlineExceeded ||= finished>=raw.cleanup.deadlineParent;
 }
 return {raw,plan:p};
}
const v2=(plan,raw)=>validateTimingCellV3(plan,raw,{sourceStable:true}),clone=x=>JSON.parse(JSON.stringify(x));
test('CV2-01 legitimate synthetic and physical-shaped cleanup evidence stays operationally valid for all three modes',async()=>{
 for(const mode of ['baseline','monitoring','messaging'])for(const physical of [false,true]){
  const {raw,plan}=await collectLegit(mode,{physical});const v=v2(plan,raw);
  assert.equal(raw.kind,physical?'physical-timing-feasibility-r2':'synthetic-timing-feasibility-r2');
  if(physical){assert.equal(raw.broker.cleanupComplete,true);assert.equal(raw.broker.shutdown.reply.allVerifiedEmpty,true);assert.equal(raw.broker.endpointCleanup.length,mode==='baseline'?2:3);assert.equal(raw.broker.processInventory.parentOwnedBrokerCount,1);}
  assert.deepEqual(cleanupProofReasonsV2(plan,raw),[],mode+physical);assert.equal(v.operationalValid,true,mode+':'+physical+':'+JSON.stringify(v.reasons));assert.equal(v.cleanupProofV2.valid,true);assert.equal(v.stage8Complete,false);
  assert.equal(validateFrozenV1(plan,raw,{sourceStable:true}).operationalValid,true);
 }
});
test('CV2-02 the four reviewed counterexamples (accepted by frozen V1) are rejected by V2',async()=>{
 const {raw,plan}=await collectLegit('baseline');
 const cases=[
  ['physical raw with no broker proof','broker cleanup proof missing',r=>{r.kind='physical-timing-feasibility-r2';delete r.broker;}],
  ['physical raw, failed broker cleanup and unresolved ownership','broker cleanup incomplete',r=>{r.kind='physical-timing-feasibility-r2';r.broker={cleanupComplete:false,unresolvedContainers:1,shutdown:{cleanupComplete:false,inBudgetVerified:false},processInventory:{parentOwnedBrokerCount:1,resourceWorkerBrokerCount:1}};}],
  ['echo cleanup reporting exited:false','echo worker did not exit',r=>{r.cleanup.echo.exited=false;}],
  ['resource sampler cleanupComplete:false with unverified query','resource worker sampler cleanup incomplete',r=>{r.cleanup.resource.reply.cleanup.cleanupComplete=false;r.cleanup.resource.reply.cleanup.unverifiedQueries=1;}],
 ];
 for(const [label,fragment,mutate] of cases){
  const copy=clone(raw);mutate(copy);
  const v1=validateFrozenV1(plan,copy,{sourceStable:true});assert.equal(v1.operationalValid,true,'frozen V1 gap must remain reproducible: '+label);assert.deepEqual(v1.reasons,[]);
  const v=v2(plan,copy);assert.equal(v.operationalValid,false,label);assert.equal(v.timingPass,false);assert.equal(v.lifecycleValid,false);assert(v.reasons.some(r=>r.includes(fragment)),label+':'+JSON.stringify(v.reasons));
 }
 const bad=clone(raw);bad.kind='physical-timing-feasibility-r2';bad.broker={cleanupComplete:false,unresolvedContainers:1,shutdown:{cleanupComplete:false,inBudgetVerified:false},processInventory:{parentOwnedBrokerCount:1,resourceWorkerBrokerCount:1}};
 const reasons=v2(plan,bad).reasons;for(const f of ['broker ownership debt','broker process inventory','broker shutdown not in budget','broker shutdown cleanup incomplete'])assert(reasons.some(r=>r.includes(f)),f);
});
const physicalMutations=[
 ['broker missing','broker cleanup proof missing',r=>{delete r.broker;}],
 ['broker aggregate false','broker cleanup incomplete',r=>{r.broker.cleanupComplete=false;}],
 ['broker cutoff shifted','broker cutoff mismatch',r=>{r.broker.cutoffEpoch+=1000;}],
 ['broker cutoff absent','broker cutoff mismatch',r=>{delete r.broker.cutoffEpoch;}],
 ['broker shutdown absent','broker shutdown proof missing',r=>{delete r.broker.shutdown;}],
 ['broker not exited','broker did not exit cleanly',r=>{r.broker.shutdown.exited=false;}],
 ['broker nonzero exit','broker did not exit cleanly',r=>{r.broker.shutdown.exitCode=1;}],
 ['broker out of budget','broker shutdown not in budget',r=>{r.broker.shutdown.inBudgetVerified=false;}],
 ['broker shutdown cleanup false','broker shutdown cleanup incomplete',r=>{r.broker.shutdown.cleanupComplete=false;}],
 ['broker unresolved job','broker unresolved jobs',r=>{r.broker.shutdown.unresolvedJobIds=['job-1'];}],
 ['broker protocol fault','broker protocol fault',r=>{r.broker.shutdown.protocolFault='X';}],
 ['broker reply absent','broker shutdown reply not affirmative',r=>{r.broker.shutdown.reply=null;}],
 ['broker reply not verified empty','broker shutdown reply not affirmative',r=>{r.broker.shutdown.reply.allVerifiedEmpty=false;}],
 ['broker reply unresolved count','broker shutdown reply not affirmative',r=>{r.broker.shutdown.reply.unresolvedCount=1;}],
 ['broker reply expired','broker shutdown reply not affirmative',r=>{r.broker.shutdown.reply.expiredBeforeOrDuringShutdown=true;}],
 ['broker ownership debt','broker ownership debt',r=>{r.broker.unresolvedContainers=1;}],
 ['broker pending requests','broker pending requests',r=>{r.broker.pendingRequests=1;}],
 ['broker faults','broker faults',r=>{r.broker.faults=['M3_X'];}],
 ['inventory no broker','broker process inventory',r=>{r.broker.processInventory.parentOwnedBrokerCount=0;}],
 ['inventory extra broker','broker process inventory',r=>{r.broker.processInventory.resourceWorkerBrokerCount=1;}],
 ['inventory missing','broker process inventory',r=>{delete r.broker.processInventory;}],
 ['endpoint list truncated','broker endpoint inventory',r=>{r.broker.endpointCleanup.pop();}],
 ['endpoint kind swapped','broker endpoint inventory',r=>{r.broker.endpointCleanup.reverse();}],
 ['endpoint incomplete','broker endpoint resource-thread incomplete',r=>{r.broker.endpointCleanup[0].cleanupComplete=false;}],
 ['endpoint error recorded','broker endpoint echo-thread incomplete',r=>{r.broker.endpointCleanup[1].error='X';}],
 ['endpoint proof disagrees','proof disagreement',r=>{r.broker.endpointCleanup[1].proof.lateMessages=7;}],
];
const sharedMutations=[
 ['echo not exited','echo worker did not exit',r=>{r.cleanup.echo.exited=false;}],
 ['echo not closed','echo worker not closed',r=>{r.cleanup.echo.closed=false;}],
 ['echo timed out','echo worker close timed out',r=>{r.cleanup.echo.timedOut=true;}],
 ['echo unresolved rpc','echo worker unresolved rpc',r=>{r.cleanup.echo.unresolvedRpc=1;}],
 ['echo late messages','echo worker late messages',r=>{r.cleanup.echo.lateMessages=1;}],
 ['echo failure','echo worker close failure',r=>{r.cleanup.echo.failure='X';}],
 ['echo reply missing','echo worker close reply missing',r=>{r.cleanup.echo.reply=null;}],
 ['echo reply foreign generation','echo worker close reply generation',r=>{r.cleanup.echo.reply.generation='other';}],
 ['resource not exited','resource worker did not exit',r=>{r.cleanup.resource.exited=false;}],
 ['resource reply missing','resource worker close reply missing',r=>{r.cleanup.resource.reply=null;}],
 ['resource sampler incomplete','resource worker sampler cleanup incomplete',r=>{r.cleanup.resource.reply.cleanup.cleanupComplete=false;}],
 ['resource sampler unverified','resource worker sampler unverified query',r=>{r.cleanup.resource.reply.cleanup.unverifiedQueries=2;}],
 ['resource sampler unresolved scope','resource worker sampler unresolved scopes',r=>{r.cleanup.resource.reply.cleanup.unresolvedScopeIds=['q1'];}],
 ['resource sampler fault','resource worker sampler faults',r=>{r.cleanup.resource.reply.cleanup.faults=['x'];}],
 ['resource sampler cleanup absent','resource worker sampler cleanup proof missing',r=>{delete r.cleanup.resource.reply.cleanup;}],
 ['containment incomplete','containment cleanup incomplete',r=>{r.cleanup.containment.cleanupComplete=false;}],
 ['containment unresolved scope','containment unresolved scopes',r=>{r.cleanup.containment.unresolvedScopeIds=['q1'];}],
 ['containment quarantined','containment quarantined',r=>{r.cleanup.containment.quarantined=['q1'];}],
 ['containment timed out','containment timed out',r=>{r.cleanup.containment.timedOut=true;}],
 ['containment cutoff mismatch','containment cutoff mismatch',r=>{r.cleanup.containment.cleanupDeadlineEpochMs+=1;}],
 ['containment absent','containment cleanup proof missing',r=>{delete r.cleanup.containment;}],
 ['finish before start','finish before start',r=>{r.cleanup.finishedParent=r.cleanup.startedParent-5;r.cleanup.durationMs=-5;}],
 ['duration disagrees','duration mismatch',r=>{r.cleanup.durationMs=r.cleanup.durationMs+10;}],
 ['finished after cutoff','finished after cutoff',r=>{r.cleanup.finishedParent=r.cleanup.deadlineParent+1;r.cleanup.durationMs=r.cleanup.finishedParent-r.cleanup.startedParent;}],
 ['deadline flag absent','deadline not affirmatively met',r=>{delete r.cleanup.deadlineExceeded;}],
 ['unresolved rpc aggregate','unresolved rpc count',r=>{r.unresolvedRpcCount=1;}],
 ['parent sampler incomplete','parent cleanup incomplete',r=>{r.cleanup.parentSampler.cleanupComplete=false;}],
 ['parent sampler unverified','parent unverified query',r=>{r.cleanup.parentSampler.unverifiedQueries=1;}],
 ['parent sampler absent','parent cleanup proof missing',r=>{delete r.cleanup.parentSampler;}],
];
test('CV2-03 physical-shaped raw: every missing, contradictory or unresolved detailed proof is rejected',async()=>{
 const {raw,plan}=await collectLegit('monitoring',{physical:true});assert.equal(v2(plan,raw).operationalValid,true);
 for(const [label,fragment,mutate] of [...physicalMutations,...sharedMutations]){const copy=clone(raw);mutate(copy);const v=v2(plan,copy);assert.equal(v.operationalValid,false,label);assert(v.reasons.some(r=>r.includes(fragment)),label+':'+JSON.stringify(v.reasons));}
});
test('CV2-04 synthetic raw: shared proofs are enforced and a broker proof may not be attached',async()=>{
 const {raw,plan}=await collectLegit('baseline');
 for(const [label,fragment,mutate] of sharedMutations.filter(([l])=>!l.startsWith('parent sampler absent'))){const copy=clone(raw);mutate(copy);const v=v2(plan,copy);assert.equal(v.operationalValid,false,label);assert(v.reasons.some(r=>r.includes(fragment)),label+':'+JSON.stringify(v.reasons));}
 const copy=clone(raw);copy.broker={cleanupComplete:true};assert.equal(v2(plan,copy).operationalValid,false);assert(v2(plan,copy).reasons.includes('synthetic raw must not carry broker proof'));
 const foreign=clone(raw);foreign.kind='forged';assert.equal(v2(plan,foreign).operationalValid,false);
});
test('CV2-05 monitoring and baseline shapes differ: baseline has no parent sampler endpoint, monitoring requires it',async()=>{
 const base=await collectLegit('baseline',{physical:true}),mon=await collectLegit('monitoring',{physical:true});
 const extra=clone(base.raw);extra.broker.endpointCleanup.push(clone(mon.raw.broker.endpointCleanup[2]));assert(v2(base.plan,extra).reasons.includes('broker endpoint inventory'));
 const short=clone(mon.raw);short.broker.endpointCleanup.pop();assert(v2(mon.plan,short).reasons.includes('broker endpoint inventory'));
});
test('CV2-06 saved-run verifier rejects a persisted cleanup contradiction even when hashes are repaired',async()=>{
 const f=await savedPartialFixture();try{
  assert(verifyM3SavedRun(f.r.runDirectory).verified);
  const rawFile=fs.readdirSync(path.join(f.r.runDirectory,'raw')).find(n=>n.endsWith('.json'));assert(rawFile);
  f.change('raw/'+rawFile,r=>{r.cleanup.echo.exited=false;});f.change('report.json',r=>{const a=r.artifacts.find(x=>x.file==='raw/'+rawFile);a.sha256=hashR2(fs.readFileSync(path.join(f.r.runDirectory,'raw',rawFile)));});
  assert.throws(()=>verifyM3SavedRun(f.r.runDirectory),/SAVED_VALIDATION_DISAGREEMENT/);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test('CV2-07 cleanup reconciliation never throws and rejects malformed or absent evidence',async()=>{
 const {plan}=await collectLegit('baseline');
 for(const raw of [null,undefined,42,'x',[],{},{kind:'synthetic-timing-feasibility-r2'},{kind:'physical-timing-feasibility-r2',cleanup:'x'},{kind:'physical-timing-feasibility-r2',cleanup:{},broker:7},{kind:'synthetic-timing-feasibility-r2',parentTimeOrigin:1,cleanup:{startedParent:1,deadlineParent:2,cleanupDeadlineEpochMs:3,finishedParent:1,durationMs:0,deadlineExceeded:false,resource:null,echo:[],parentSampler:7,containment:'x'}}]){const r=cleanupProofReasonsV2(plan,raw);assert(Array.isArray(r)&&r.length>0,JSON.stringify(raw));}
});
test('CV2-08 an internal fault while reading evidence is a rejection, not a throw',async()=>{
 const {raw,plan}=await collectLegit('baseline');const bad=clone(raw);Object.defineProperty(bad.cleanup,'echo',{get(){throw new Error('boom');},enumerable:true});
 assert.deepEqual(cleanupProofReasonsV2(plan,bad),['cleanup proof: malformed evidence']);
});
