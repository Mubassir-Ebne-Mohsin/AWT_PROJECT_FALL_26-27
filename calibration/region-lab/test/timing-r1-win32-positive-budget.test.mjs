import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {fileURLToPath} from 'node:url';
import {Win32JobBrokerClientV2,Win32JobContainmentBackendV2} from '../lib/timing-r1-win32-broker-adapter-v2.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../..');
const p=f=>path.join(root,f);
const hash=f=>crypto.createHash('sha256').update(fs.readFileSync(p(f))).digest('hex');
const output=process.env.STRESSFORGE_POSITIVE_BUDGET_EVIDENCE;
assert.ok(output,'Use an exclusive evidence path through STRESSFORGE_POSITIVE_BUDGET_EVIDENCE');
assert.equal(fs.existsSync(output),false,'Evidence must never be overwritten');
const sourceFile='calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs';
const binaryFile='calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe';
const auditFile='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-native-checks.json';
const sourceSha='145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8';
const binarySha='3981d195e3ed88c73f900cfab19536951a8c390ea6a48b751d62d1e97b7e256f';
const priorAuditSha='f650c91951fc9f3e927fc7da1babeb2488d06004618d153a34d2a789f111cc97';
const receipt=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json'),'utf8'));
const evidence={kind:'win32-broker-v2-positive-budget-native-regression',date:'2026-11-30',
 workload:'two existing test_slow_exit_for_cutoff jobs',cleanupWindowMs:250,
 sourceSha256:sourceSha,binarySha256:binarySha,priorAuditSha256:priorAuditSha,
 native:{status:'not_executed',shutdownWrites:[],shutdownReply:null,ownedPids:[],cleanup:[]},
 validatorFaults:[],nativeSourceClampingFault:null,physicalTimingCampaignExecuted:false,stage8Complete:false};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function alive(pid){try{process.kill(pid,0);return true;}catch(error){return error.code==='EPERM';}}
async function waitDead(pid){const end=performance.now()+4000;while(alive(pid)&&performance.now()<end)await sleep(20);return !alive(pid);}
function assertPositiveBudgetProof(record){
 assert.equal(record.twoJobsAliveBeforeShutdown,true,'two real jobs must be alive');
 assert.equal(record.shutdownWrites.length,1,'must send one actual native shutdown RPC');
 assert.ok(record.shutdownWrites[0].remainingMs>0&&record.shutdownWrites[0].remainingMs<=250,'write must occur within positive tight remaining budget');
 assert.ok(record.shutdownWrites[0].atMs<record.parentDeadlineMs,'dispatch after cutoff is invalid');
 assert.equal(record.shutdownReply.ok,true,'native reply missing/negative');
 assert.equal(record.shutdownReply.shutdown,true,'must be native shutdown acknowledgment');
 assert.equal(record.shutdownReply.expiredBeforeOrDuringShutdown,false,'broker must verify before its own cutoff');
 assert.equal(record.shutdownReply.inBudgetVerified,true,'native proof must be in budget');
 assert.equal(record.shutdownReply.allVerifiedEmpty,true,'all jobs must be proven empty');
 assert.equal(record.shutdownReply.unresolvedCount,0,'unresolved jobs invalidate proof');
 assert.ok(record.replyAtMs<record.parentDeadlineMs,'late receipt invalidates proof');
 assert.ok(record.completedAtMs<record.parentDeadlineMs,'late process exit invalidates proof');
 assert.equal(record.result.ok,true);
 assert.equal(record.result.inBudgetVerified,true);
}
function assertNativeClamping(source){
 const begin=source.indexOf('private static void HandleShutdown(');
 const end=source.indexOf('private static void EmergencyCleanupAllJobs(',begin);
 assert.ok(begin>=0&&end>begin);
 const body=source.slice(begin,end);
 assert.ok(body.includes('uint waitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs);'),'shutdown wait must use remaining shared budget');
 assert.ok(body.includes('WaitForSingleObject(job.ProcessHandle, waitMs)'));
 assert.ok((body.match(/IsCutoffExpiredLocked\(\)/g)||[]).length>=4,'loop/proof checks required');
 assert.ok(body.includes('bool inBudgetVerified = !expired && allVerifiedEmpty;'));
 const waitBegin=source.indexOf('private static uint GetRemainingWaitMsLocked(');
 const waitEnd=source.indexOf('private static bool HandleCommandLine(',waitBegin);
 const helper=source.slice(waitBegin,waitEnd);
 assert.ok(helper.includes('_cutoffTicks - Stopwatch.GetTimestamp()'));
 assert.ok(helper.includes('Math.Floor'));
 assert.ok(helper.includes('return (uint)remMs;'));
}

test('native shutdown enters with positive <=250ms budget and two live jobs, verifies empty in budget',{timeout:25000},async()=>{
 assert.equal(hash(sourceFile),sourceSha);assert.equal(hash(binaryFile),binarySha);assert.equal(hash(auditFile),priorAuditSha);
 const n=evidence.native;
 const broker=new Win32JobBrokerClientV2({receipt,mode:'controlled-self-test'});
 try{
  n.status='executing';n.brokerPid=broker.start();
  await broker.hello('codex-positive-budget-20261130');
  const backend=new Win32JobContainmentBackendV2({brokerClient:broker});
  for(let i=1;i<=2;i++){
   const job=await backend.launchContained({},null,{scopeId:'codex-positive-'+i,profile:'test_slow_exit_for_cutoff'});
   n.ownedPids.push(job.pid);
  }
  n.twoJobsAliveBeforeShutdown=n.ownedPids.length===2&&n.ownedPids.every(alive);
  assert.equal(n.twoJobsAliveBeforeShutdown,true);
  const originalWrite=broker.child.stdin.write.bind(broker.child.stdin);
  broker.child.stdin.write=(chunk,...args)=>{
   const msg=JSON.parse(Buffer.isBuffer(chunk)?chunk.toString('utf8'):String(chunk));
   if(msg.type==='shutdown'){
    const atMs=performance.now();
    n.shutdownWrites.push({reqId:msg.reqId,atMs,remainingMs:n.parentDeadlineMs-atMs});
   }
   return originalWrite(chunk,...args);
  };
  const originalSend=broker.sendRequest.bind(broker);
  broker.sendRequest=async(payload,opts)=>{
   const reply=await originalSend(payload,opts);
   if(payload.type==='shutdown'){n.shutdownReply=reply;n.replyAtMs=performance.now();}
   return reply;
  };
  n.parentDeadlineMs=performance.now()+250;
  const lock=await broker.setCleanupCutoff({cleanupDeadlineParentMs:n.parentDeadlineMs});
  n.lockReply=lock;n.lockReceivedAtMs=performance.now();
  assert.equal(lock.ok,true,'no retry: expired or delayed lock does not exercise requested path');
  n.result=await broker.shutdown({deadlineAt:n.parentDeadlineMs,timeoutMs:4000});
  n.completedAtMs=performance.now();
  assertPositiveBudgetProof(n);
  n.status='passed';
 }catch(error){
  n.status='failed';n.error={name:error.name,message:error.message};throw error;
 }finally{
  // Safety cleanup is separate from, and cannot rescue, the original in-budget proof.
  broker.destroyStdinForEof();
  if(broker.exitPromise)await Promise.race([broker.exitPromise,sleep(4000)]);
  for(const pid of [...n.ownedPids,...(n.brokerPid?[n.brokerPid]:[])])n.cleanup.push({pid,dead:await waitDead(pid)});
  assert.ok(n.cleanup.every(item=>item.dead),'owned process leak after safety cleanup');
 }
});

test('proof validator rejects missing dispatch, expired dispatch, late receipt and unverified native reply',()=>{
 const fixture={twoJobsAliveBeforeShutdown:true,parentDeadlineMs:1250,
  shutdownWrites:[{atMs:1010,remainingMs:240}],replyAtMs:1020,completedAtMs:1030,
  shutdownReply:{ok:true,shutdown:true,expiredBeforeOrDuringShutdown:false,inBudgetVerified:true,allVerifiedEmpty:true,unresolvedCount:0},
  result:{ok:true,inBudgetVerified:true}};
 assertPositiveBudgetProof(fixture);
 const faults=[
  ['adapter-only EOF without native dispatch',r=>{r.shutdownWrites=[];}],
  ['dispatch after cutoff',r=>{r.shutdownWrites[0]={atMs:1251,remainingMs:-1};}],
  ['late proof receipt',r=>{r.replyAtMs=1251;}],
  ['native proof expired',r=>{r.shutdownReply.inBudgetVerified=false;}],
  ['unresolved job',r=>{r.shutdownReply.unresolvedCount=1;}],
 ];
 for(const [name,mutate] of faults){const r=structuredClone(fixture);mutate(r);assert.throws(()=>assertPositiveBudgetProof(r),assert.AssertionError);evidence.validatorFaults.push({name,caught:true});}
});

test('native shutdown source clamps per-job wait and rejects a fixed-fresh-wait mutation',()=>{
 const source=fs.readFileSync(p(sourceFile),'utf8');assertNativeClamping(source);
 const faulty=source.replaceAll('uint waitMs = GetRemainingWaitMsLocked(MaxSingleWaitMs);','uint waitMs = 2000;');
 assert.notEqual(faulty,source);assert.throws(()=>assertNativeClamping(faulty),assert.AssertionError);
 evidence.nativeSourceClampingFault={name:'fixed fresh2000ms per-job wait',caught:true,method:'static contract guard; not a modified executable or forced kernel wait'};
});

after(()=>{
 evidence.postHashes={source:hash(sourceFile),binary:hash(binaryFile),priorAudit:hash(auditFile)};
 const timing=JSON.parse(fs.readFileSync(p('calibration/region-lab/approval.timing-feasibility-r1.json'),'utf8'));
 evidence.timingReceipt={attemptsAuthorized:timing.attemptsAuthorized,attemptConsumed:timing.attemptConsumed,measurementExecution:timing.measurementExecution};
 fs.writeFileSync(output,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
 assert.equal(evidence.postHashes.source,sourceSha);assert.equal(evidence.postHashes.binary,binarySha);assert.equal(evidence.postHashes.priorAudit,priorAuditSha);
 assert.equal(timing.attemptsAuthorized,0);assert.equal(timing.attemptConsumed,false);
});
