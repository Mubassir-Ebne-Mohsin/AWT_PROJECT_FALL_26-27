import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
import {MessageChannel} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {TimingBrokerSessionV4,ResourceBrokerProxyV4} from '../lib/timing-r1-integration-v4.mjs';
import {Win32JobBrokerClientV2} from '../lib/timing-r1-win32-broker-adapter-v2.mjs';
import {powerQuerySpec} from '../lib/timing-r1-host-sampler.mjs';
import {physicalPreflightV4,runTimingCampaignV4,includeBrokerCleanupV4,timingSourcesV4,TIMING_SOURCE_ALLOWLIST_V4,collectTimingCellV4} from '../lib/timing-r1-harness-v4.mjs';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const read=f=>JSON.parse(fs.readFileSync(path.join(repo,f),'utf8'));
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');
const containmentReceipt=read('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json');
const proof={exited:true,verified:true,descendantsChecked:true,rootExited:true,remainingPids:[]};
function fixture(){
 let session;const log=[];let seq=0;
 const broker=Object.create(Win32JobBrokerClientV2.prototype);
 Object.assign(broker,{now:()=>performance.now(),timeOrigin:performance.timeOrigin,unresolvedRollbacks:[],pid:98765,
  start(){log.push('start');},async hello(){log.push('hello');return {ok:true};},
  async launch(){log.push('launch-suspended');return {ok:true,state:'suspended',jobId:'job-'+(++seq),pid:10000+seq,identityToken:'fixture-'+seq,preExecutionBound:true,survivesWorkerTermination:true};},
  async resume(jobId){assert.ok([...session.coordinator.containers.values()].some(e=>e.containerId===jobId),'registration must precede resume');log.push('resume');return {ok:true,state:'running'};},
  async waitJobExit(){return {exitCode:0,stdout:'Online\n',stderr:'',outputBytes:7};},
  async terminate(){log.push('terminate');return {ok:true,inBudget:true};},async verify(){log.push('verify');return {...proof,ok:true};},
  computeRemainingBudget(){return {cutoffExpired:false};},
  async setCleanupCutoff(){log.push('lock');return {ok:true};},
  async shutdown(){log.push('shutdown');return {ok:true,inBudgetVerified:true};},destroyStdinForEof(){log.push('eof');},
 });
 session=new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'test-v4',brokerFactory:()=>broker});
 return {session,broker,log};
}
async function dispose(session){session.coordinator.containers.clear();await session.close();}

test('authorization refuses physical integration before any broker factory/start',async()=>{
 assert.throws(()=>new TimingBrokerSessionV4({receipt,containmentReceipt,generation:'denied'}),/PHYSICAL_NOT_AUTHORIZED/);
 assert.throws(()=>new TimingBrokerSessionV4({receipt,containmentReceipt,kind:'synthetic',generation:'no-factory'}),/SYNTHETIC_BROKER_FACTORY_REQUIRED/);
 await assert.rejects(physicalPreflightV4(receipt,{containmentReceipt}),/PHYSICAL_NOT_AUTHORIZED/);
 await assert.rejects(runTimingCampaignV4({runId:'timing-r1-denied',receipt,containmentReceipt}),/PHYSICAL_NOT_AUTHORIZED/);
});
test('one parent broker starts exactly once and cutoff locks once',async()=>{
 const {session,log}=fixture();await Promise.all([session.start(),session.start()]);
 const epoch=performance.timeOrigin+performance.now()+4900;
 await session.beginCleanup(epoch);await session.beginCleanup(epoch);
 await session.close(epoch);await session.close(epoch);
 assert.equal(log.filter(x=>x==='start').length,1);assert.equal(log.filter(x=>x==='lock').length,1);assert.equal(log.filter(x=>x==='shutdown').length,1);
});
test('cleanup refuses changed cutoff rather than refreshing it',async()=>{
 const {session}=fixture();await session.start();const epoch=performance.timeOrigin+performance.now()+4900;
 await session.beginCleanup(epoch);assert.throws(()=>session.beginCleanup(epoch+1),/IMMUTABLE_SESSION_CUTOFF/);await session.close(epoch);
});
test('resource proxy uses real MessageChannel and parent registration precedes resume',async()=>{
 const {session,log}=fixture();await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);
 const proxy=new ResourceBrokerProxyV4({port:port2});
 try{
  let text='';const launched=await proxy.launchContained(powerQuerySpec(process.env.SystemRoot??'C:/Windows'),(_stream,b)=>{text+=b;},{scopeId:'common-q1'});
  const completed=await launched.completion;
  assert.equal(completed.exitCode,0);assert.equal(text,'Online\n');assert.equal(session.coordinator.unresolvedCount(),1);
  assert.equal((await proxy.verifyContainerExited(launched,{})).verified,true);
  assert.equal(session.coordinator.unresolvedCount(),0);assert.deepEqual(log.slice(0,4),['start','hello','launch-suspended','resume']);
 }finally{proxy.close();await dispose(session);}
});
test('common query cleanup does not lock the whole-cell cleanup deadline',async()=>{
 const {session,log}=fixture();await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);const proxy=new ResourceBrokerProxyV4({port:port2});
 try{
  const launch=await proxy.launchContained(powerQuerySpec(process.env.SystemRoot??'C:/Windows'),null,{scopeId:'common-q1'});
  await launch.completion;
  await proxy.verifyContainerExited(launch,{deadlineAt:performance.now()+500,timeOrigin:performance.timeOrigin});
  assert.equal(session.cutoffEpoch,null);assert.equal(log.includes('lock'),false);
 }finally{proxy.close();await dispose(session);}
});
test('resource cannot verify another sampler container',async()=>{
 const {session}=fixture();await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);const proxy=new ResourceBrokerProxyV4({port:port2});
 try{await assert.rejects(proxy.verifyContainerExited({scopeId:'parent-q1',containerId:'not-owned'},{}),/RESOURCE_NOT_OWNER/);}finally{proxy.close();await dispose(session);}
});
test('resource rejects arbitrary command/profile extensions',async()=>{
 const {session,log}=fixture();await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);const proxy=new ResourceBrokerProxyV4({port:port2});
 try{await assert.rejects(proxy.launchContained({executable:'cmd.exe',args:[]},null,{scopeId:'bad-q1'}));assert.equal(log.includes('resume'),false);}finally{proxy.close();await dispose(session);}
});
test('cleanup closes new resource launches before execution',async()=>{
 const {session,log}=fixture();await session.start();const {port1,port2}=new MessageChannel();session.attachWorkerPort(port1);const proxy=new ResourceBrokerProxyV4({port:port2});
 try{await session.beginCleanup(performance.timeOrigin+performance.now()+4900);await assert.rejects(proxy.launchContained(powerQuerySpec(),null,{scopeId:'late-q1'}),/CLOSED_OR_BUSY/);assert.equal(log.includes('resume'),false);}finally{proxy.close();await dispose(session);}
});
test('unverified or late broker cleanup cannot make an otherwise valid cell pass',()=>{
 const make=()=>({cleanupComplete:true,cleanup:{startedParent:100,deadlineParent:5100},roots:[]});
 assert.equal(includeBrokerCleanupV4(make(),{cleanupComplete:false},200).cleanupComplete,false);
 assert.equal(includeBrokerCleanupV4(make(),{cleanupComplete:true},5101).cleanupComplete,false);
 assert.equal(includeBrokerCleanupV4(make(),{cleanupComplete:true},200).cleanupComplete,true);
});
test('broker shutdown is required even with zero coordinator containers',async()=>{
 const {session,broker}=fixture();await session.start();broker.shutdown=async()=>({ok:false,inBudgetVerified:false});
 const result=await session.close();assert.equal(result.cleanupComplete,false);assert.equal(result.processInventory.resourceWorkerBrokerCount,0);
});
test('unresolved rollback invalidates session close',async()=>{
 const {session}=fixture();await session.start();session.backend.unresolvedRollbacks.push({rolledBack:false});
 assert.equal((await session.close()).cleanupComplete,false);
});
test('collector wrapper records broker exit within the same cleanup window',async()=>{
 const {session,log}=fixture();await session.start();const now=performance.now();const epoch=performance.timeOrigin+now+4900;
 const endpoint=()=>({async close(){return {closed:true};}});
 const workers={resource:endpoint(),echo:endpoint()};const original=workers.resource.close;
 const result=await collectTimingCellV4({}, {workers,containmentCoordinator:session.coordinator}, {collect:async(_plan,opts)=>{
  opts.containmentCoordinator.cleanupDeadlineEpochMs=epoch;
  await opts.workers.resource.close({cleanupDeadlineEpochMs:epoch});
  return {cleanupComplete:true,roots:[],cleanup:{cleanupDeadlineEpochMs:epoch,startedParent:now,deadlineParent:now+4900}};
 }});
 assert.equal(result.cleanupComplete,true);assert.equal(result.broker.cleanupComplete,true);assert.ok(log.indexOf('lock')<log.indexOf('shutdown'));assert.equal(workers.resource.close,original);
});
test('static V4 source inventory pins binary, proposal, adapter, worker and all V3 transitive dependencies',()=>{
 const sources=timingSourcesV4();assert.equal(Object.keys(sources).length,TIMING_SOURCE_ALLOWLIST_V4.length);
 assert.equal(sources['calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe'],'3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f');
 assert.ok(sources['calibration/region-lab/lib/timing-r1-resource-worker-v4.mjs']);
});
test('V4 CLI --measure with deferred receipt refuses without consumption',()=>{
 const run=spawnSync(process.execPath,['--max-old-space-size=192','calibration/region-lab/timing-feasibility-v4.mjs','--measure','timing-r1-v4-denied'],{cwd:repo,encoding:'utf8'});
 assert.equal(run.status,2);assert.match(run.stdout,/PHYSICAL_NOT_AUTHORIZED/);assert.equal(JSON.parse(run.stdout).attemptConsumed,false);
});
