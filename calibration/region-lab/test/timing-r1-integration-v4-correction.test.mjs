import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {MessageChannel} from 'node:worker_threads';
import {TimingBrokerSessionV4,ResourceBrokerProxyV4,boundedResourceDeadlineV4} from '../lib/timing-r1-integration-v4.mjs';
import {collectTimingCellV4,closeAfterBrokerLockV4} from '../lib/timing-r1-harness-v4.mjs';
import {Win32JobBrokerClientV2} from '../lib/timing-r1-win32-broker-adapter-v2.mjs';
import {createOwnedChildScopeV3,GuardedHostSamplerV3} from '../lib/timing-r1-native-v3.mjs';
import {powerQuerySpec} from '../lib/timing-r1-host-sampler.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'));
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt=read('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');
const proof={ok:true,exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]};
const spec=()=>powerQuerySpec(process.env.SystemRoot??'C:/Windows');
function fixture(overrides={}){
 let seq=0;const calls=[];
 const broker=Object.create(Win32JobBrokerClientV2.prototype);
 Object.assign(broker,{now:()=>performance.now(),timeOrigin:performance.timeOrigin,pid:98765,start(){},async hello(){return {ok:true};},
  async launch(){return {ok:true,state:'suspended',jobId:'job-'+(++seq),pid:12000+seq,identityToken:'tok-'+seq,preExecutionBound:true,survivesWorkerTermination:true};},
  async resume(){return {ok:true,state:'running'};},async waitJobExit(){return {exitCode:0,stdout:'Online\n',stderr:'',outputBytes:7,outputBudgetExceeded:false};},
  async terminate(){calls.push('terminate');return {ok:true,inBudget:true};},async verify(id){calls.push('verify:'+id);return {...proof};},
  computeRemainingBudget(){return {cutoffExpired:false};},async setCleanupCutoff(){return {ok:true};},async shutdown(){return {ok:true,inBudgetVerified:true};},destroyStdinForEof(){},...overrides});
 const session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'correction',brokerFactory:()=>broker});
 return {session,broker,calls};
}
async function channel(session){await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);return new ResourceBrokerProxyV4({port:port2});}
async function finish(session,proxy){proxy?.close();await session.close();}
function parentLaunch(session,scopeId){return createOwnedChildScopeV3(spec(),()=>{},{kind:'synthetic',receipt,synthetic:true,scopeId,platform:'win32',systemRoot:process.env.SystemRoot??'C:/Windows',containment:session.backend,coordinator:session.coordinator});}

test('lock refusal still closes resource echo and parent while failing cell cleanup',async()=>{
 const {session}=fixture({async setCleanupCutoff(){return {ok:false};}});await session.start();
 const calls=[];const endpoint=name=>({async close(){calls.push(name);return {closed:true,exited:true,cleanupComplete:true};}});
 const result=await collectTimingCellV4({}, {workers:{resource:endpoint('resource'),echo:endpoint('echo')},parentSampler:endpoint('parent'),containmentCoordinator:session.coordinator}, {collect:async(_p,opts)=>{
  const start=performance.now(),epoch=performance.timeOrigin+start+5000;
  opts.containmentCoordinator.cleanupDeadlineEpochMs=epoch;
  await Promise.allSettled([opts.workers.resource.close({cleanupDeadlineEpochMs:epoch}),opts.workers.echo.close({cleanupDeadlineEpochMs:epoch}),opts.parentSampler.close({cleanupDeadlineEpochMs:epoch})]);
  return {cleanupComplete:true,roots:[],cleanup:{startedParent:start,deadlineParent:start+5000,cleanupDeadlineEpochMs:epoch}};
 }});
 assert.deepEqual(calls.sort(),['echo','parent','resource']);assert.equal(result.cleanupComplete,false);assert.equal(result.broker.cleanupComplete,false);
});
test('preflight shared close helper invokes sampler close despite broker rejection',async()=>{
 const {session}=fixture({async setCleanupCutoff(){throw new Error('BROKER_EXITED');}});await session.start();let called=0;
 await closeAfterBrokerLockV4(session,{async close(){called++;return {closed:true};}},{cleanupDeadlineEpochMs:performance.timeOrigin+performance.now()+4900});
 assert.equal(called,1);assert.equal((await session.close()).cleanupComplete,false);
});
test('collector exception closes all endpoints before restoring methods',async()=>{
 const {session}=fixture();await session.start();let calls=0;const endpoint=()=>({async close(){calls++;return {closed:true};}});
 await assert.rejects(collectTimingCellV4({}, {workers:{resource:endpoint(),echo:endpoint()},parentSampler:endpoint(),containmentCoordinator:session.coordinator},{collect:async()=>{throw new Error('COLLECT_FAILED');}}),/COLLECT_FAILED/);
 assert.equal(calls,3);
});
test('verified assign rollback releases busy slot for a later query',async()=>{
 let attempt=0;const {session}=fixture({async launch(){if(++attempt===1)return {ok:false,rolledBack:true,verified:true,rootExited:true,remainingPids:[],pid:1,reason:'ASSIGN_FAILED'};return {ok:true,state:'suspended',jobId:'job-2',pid:2,identityToken:'tok',preExecutionBound:true,survivesWorkerTermination:true};}});
 const proxy=await channel(session);
 try{await assert.rejects(proxy.launchContained(spec(),null,{scopeId:'q1'}),/ASSIGN_FAILED/);let next;await assert.doesNotReject(async()=>{next=await proxy.launchContained(spec(),null,{scopeId:'q2'});});await next.completion;assert.equal((await proxy.verifyContainerExited(next,{})).verified,true);assert.equal(attempt,2);}finally{await finish(session,proxy);}
});
test('unverified rollback preserves busy slot and unresolved ownership',async()=>{
 let attempts=0;const {session}=fixture({async launch(){attempts++;return {ok:false,rolledBack:false,verified:false,pid:1,reason:'UNPROVEN_ROLLBACK'};}});
 const proxy=await channel(session);
 try{await assert.rejects(proxy.launchContained(spec(),null,{scopeId:'q1'}),/UNPROVEN_ROLLBACK/);await assert.rejects(proxy.launchContained(spec(),null,{scopeId:'q2'}),/CLOSED_OR_BUSY/);assert.equal(attempts,1);assert.equal(session.backend.unresolvedRollbacks.length,1);assert.equal((await session.close()).cleanupComplete,false);}finally{await finish(session,proxy);}
});
test('resume rollback removes verified ghost on worker and parent paths',async()=>{
 for(const role of ['worker','parent']){
  const {session}=fixture({async resume(){return {ok:false,reason:'RESUME_REJECTED'};}});let proxy;
  try{if(role==='worker'){proxy=await channel(session);await assert.rejects(proxy.launchContained(spec(),null,{scopeId:'q1'}),/RESUME_REJECTED/);}else{await session.start();await assert.rejects(parentLaunch(session,'parent-q1'),/RESUME_REJECTED/);}
   assert.equal(session.coordinator.unresolvedCount(),0,role);assert.equal(session.backend.unresolvedRollbacks.length,0,role);assert.equal((await session.close()).cleanupComplete,true,role);
  }finally{await finish(session,proxy);}
 }
});
test('negative resume rollback proof cannot unregister owned container',async()=>{
 const {session}=fixture({async resume(){return {ok:false,reason:'RESUME_REJECTED'};},async verify(){return {ok:false,exited:false,verified:false};}});
 await session.start();await assert.rejects(parentLaunch(session,'parent-q1'),/RESUME_REJECTED/);assert.equal(session.coordinator.unresolvedCount(),1);assert.equal((await session.close()).cleanupComplete,false);
});
test('absolute per-query caps tolerate injected offset without refreshing delayed or cell deadlines',()=>{
 const state={timeOrigin:10000,now:()=>100,cutoffEpoch:null};
 assert.equal(boundedResourceDeadlineV4(15102,state),15100);
 assert.equal(boundedResourceDeadlineV4(15000,{...state,now:()=>200}),15000,'old absolute request stays fixed after delivery delay');
 assert.equal(boundedResourceDeadlineV4(15102,{...state,cutoffEpoch:10200}),10200,'immutable cell cutoff wins');
 assert.throws(()=>boundedResourceDeadlineV4(NaN,state),/RESOURCE_REQUEST_DEADLINE/);
 assert.throws(()=>boundedResourceDeadlineV4(10099,state),/DEADLINE_EXPIRED/);
});
test('clock offset resource verify succeeds and clears coordinator using conservative parent cap',async()=>{
 const {session}=fixture();const proxy=await channel(session);proxy.timeOrigin+=2;
 try{const job=await proxy.launchContained(spec(),null,{scopeId:'q1'});await job.completion;const value=await proxy.verifyContainerExited(job,{deadlineAt:performance.now()+5000});assert.equal(value.verified,true);assert.equal(session.coordinator.unresolvedCount(),0);}finally{await finish(session,proxy);}
});
test('truncated output invalidates worker and parent host samples',async()=>{
 for(const role of ['worker','parent']){
  const {session}=fixture({async waitJobExit(){return {exitCode:0,stdout:'Online\n',stderr:'e'.repeat(1017),outputBytes:1024,outputBudgetExceeded:true};}});let proxy;
  try{
   if(role==='worker')proxy=await channel(session);else await session.start();
   const sampler=new GuardedHostSamplerV3({kind:'synthetic',receipt,platform:'win32',systemRoot:process.env.SystemRoot??'C:/Windows',role:role==='worker'?'common':'parent',generation:role,
    dependencies:{synthetic:true,readMemory:()=>({availableMiB:4096,logicalCpus:8}),startOwnedQuery:(s,onChunk)=>createOwnedChildScopeV3(s,onChunk,{kind:'synthetic',receipt,synthetic:true,scopeId:role+'-q1',platform:'win32',systemRoot:process.env.SystemRoot??'C:/Windows',containment:proxy??session.backend,coordinator:role==='parent'?session.coordinator:null})}});
   const sample=await sampler.sample({tickOffsetMs:0,preflight:true});assert.equal(sample.valid,false,role);assert.ok(sample.reasons.some(r=>r.includes('QUERY_OUTPUT_BUDGET')),JSON.stringify(sample));assert.equal(session.coordinator.unresolvedCount(),0);
  }finally{await finish(session,proxy);}
 }
});
test('foreign container request with valid common binding is rejected before any backend verify',async()=>{
 const {session,calls}=fixture();const proxy=await channel(session);
 try{
  const parent=await parentLaunch(session,'parent-q1');await parent.completion;
  const common=await proxy.launchContained(spec(),null,{scopeId:'common-q1'});await common.completion;
  const before=calls.length;
  await assert.rejects(proxy.verifyContainerExited({...common,containerId:parent.containerId},{}),/RESOURCE_NOT_OWNER/);
  assert.equal(calls.length,before,'no backend operation on mismatched request');assert.equal(session.coordinator.unresolvedCount(),2);
  await proxy.verifyContainerExited(common,{});await parent.verifyExited({});
 }finally{await finish(session,proxy);}
});
test('oversized and cyclic worker messages fail fast and invalidate session',async()=>{
 for(const variant of ['oversized','cyclic']){
  const {session}=fixture();await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);
  try{
   const message={reqId:1,type:'broker-launch',padding:'x'.repeat(variant==='oversized'?9000:0)};if(variant==='cyclic')message.self=message;
   const closed=new Promise(resolve=>port2.once('close',resolve));port2.start();port2.postMessage(message);await closed;
   assert.ok(session.faults.includes('INVALID_WORKER_BROKER_MESSAGE'));assert.equal((await session.close()).cleanupComplete,false);
  }finally{port2.close();await finish(session);}
 }
});
