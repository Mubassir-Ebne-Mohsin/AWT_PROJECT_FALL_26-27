import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {MessageChannel} from 'node:worker_threads';
import {createVirtualClock,createFakeBrokerV4Process} from './lp1-native-fixtures.mjs';
import {Win32JobBrokerClientV5} from '../lib/timing-r2-win32-broker-client-v5.mjs';
import {createM3TestBinding,prepareM3PhysicalBinding,FROZEN_M3_BINARIES,getM3Context,M3_NAMESPACE,ROOT} from '../lib/timing-r2-m3-binding.mjs';
import {M3BrokerSession} from '../lib/timing-r2-m3-session.mjs';import {M3ResourceProxy} from '../lib/timing-r2-m3-proxy.mjs';
import {OwnedHostSamplerR2,powerStatusQuerySpecR2} from '../lib/timing-r2-host-sampler.mjs';
import {makePlansR2,packetR2,TIMING_R2_SHA} from '../lib/timing-r2-core.mjs';
import {collectTimingCellV3,validateTimingCellV3} from '../lib/timing-r2-m3-collector.mjs';
import {SyntheticWorkerEndpointV3,createResourceWorkerHandlerV3,createEchoWorkerHandlerV3} from '../lib/timing-r2-m3-workers.mjs';
import {runM3Campaign} from '../lib/timing-r2-m3-campaign.mjs';
import {executeM3Cli} from '../timing-feasibility-r2-m3.mjs';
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
async function collectSynthetic(mode){
 const clock=createVirtualClock(20000),receipt={proposalSha256:TIMING_R2_SHA,stageAEngineeringAuthorized:true},generation='resource-synthetic',echoGeneration='echo-synthetic';
 const makeSampler=()=>({mode:'synthetic',generation,sample:async({tickOffsetMs})=>({callStart:clock.now(),callEnd:clock.now(),memoryCapturedAt:clock.now(),availableMiB:4096,logicalCpus:12,acPower:true,valid:true,cleanupComplete:true,reasons:[]}),close:async()=>({closed:true,cleanupComplete:true,unresolvedScopeIds:[],faults:[],unverifiedQueries:0})});
 let resource,echo;const common=makeSampler();resource=new SyntheticWorkerEndpointV3({role:'resource',generation,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,handler:createResourceWorkerHandlerV3({generation,sampler:common,now:clock.now,timeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,send:m=>resource.emit(m)})});
 echo=new SyntheticWorkerEndpointV3({role:'echo',generation:echoGeneration,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,handler:createEchoWorkerHandlerV3({generation:echoGeneration,now:clock.now,timeOrigin:ORIGIN,send:m=>echo.emit(m)})});
 const p=makePlansR2().find(p=>p.cell.mode===mode&&p.cell.rps===40),parent=mode==='baseline'?null:{...makeSampler(),generation:'parent-synthetic'};
 const raw=await collectTimingCellV3(p,{runId:'timing-r2-m3-synthetic',receipt,kind:'synthetic',workers:{resource,echo},parentSampler:parent,now:clock.now,parentTimeOrigin:ORIGIN,setTimer:clock.setTimer,clearTimer:clock.clearTimer,readProcessRssMiB:()=>100,eventLoopUtilization:()=>({utilization:0})});return {raw,plan:p,validation:validateTimingCellV3(p,raw,{sourceStable:true})};
}
test('M3-06 all three modes use R2 seed/plans with complete timer,resource and cleanup evidence',async()=>{
 for(const mode of ['baseline','monitoring','messaging']){const r=await collectSynthetic(mode);assert.equal(r.raw.proposalSha256,TIMING_R2_SHA);assert.equal(r.plan.cell.seed,9209);assert.equal(r.validation.operationalValid,true,mode+':'+JSON.stringify(r.validation.reasons));assert.equal(r.raw.commonResources.length,15);assert.equal(r.raw.parentResources.length,mode==='baseline'?0:15);assert(r.raw.cleanupComplete);assert.equal(r.validation.stage8Complete,false);}
});
test('M3-07 validator rejects altered raw chronology,power,timer traces and cleanup',async()=>{
 const r=await collectSynthetic('baseline');for(const mutate of [raw=>raw.roots[0].sentParent=raw.roots[0].scheduledParent-1,raw=>raw.commonResources[0].acPower=null,raw=>raw.cleanupComplete=false,raw=>raw.roots[0].callbacks=[]]){const copy=structuredClone(r.raw);mutate(copy);assert.equal(validateTimingCellV3(r.plan,copy,{sourceStable:true}).operationalValid,false);}
});
test('M3-08 campaign preflight failure consumes once before its callback and preserves all unexecuted cells',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));try{const binding=createM3TestBinding({createBroker:()=>{throw new Error('NO_BROKER_IN_CAMPAIGN_TEST');}});let preflights=0;const r=await runM3Campaign(binding,{dependencies:{output:dir,root:dir,runId:'timing-r2-m3-test',packageSha:'a'.repeat(64),inventory:'b'.repeat(64),readHost:memory,now:()=>0,sourceStable:()=>true,pause:async()=>{},collect:async()=>{throw new Error('MUST_NOT_COLLECT');},preflight:async()=>{preflights++;assert(fs.existsSync(path.join(dir,M3_NAMESPACE.ledger)));return {valid:false,acPower:null,cleanupComplete:true};}}});assert.equal(preflights,1);assert.equal(r.attemptConsumed,true);assert.equal(r.artifacts.filter(x=>x.notExecuted).length,9);assert.equal(r.classification,'inconclusive');assert(fs.existsSync(path.join(r.runDirectory,'report.json')));}finally{assert(dir.startsWith(path.join(os.tmpdir(),'sf-m3-test-')));fs.rmSync(dir,{recursive:true,force:true});}
});
test('M3-09 insufficient RAM consumes no attempt and changes no real ledger',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sf-m3-test-'));try{const b=createM3TestBinding({createBroker:()=>{throw new Error('NO_NATIVE');}});const r=await runM3Campaign(b,{dependencies:{readHost:()=>({availableMiB:2047,logicalCpus:12}),sourceStable:()=>true,preflight:async()=>{},collect:async()=>{},output:dir}});assert.equal(r.attemptConsumed,false);assert.equal(fs.readdirSync(dir).length,0);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
export {setup,collectSynthetic};
