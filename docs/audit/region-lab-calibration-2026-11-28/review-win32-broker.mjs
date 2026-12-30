import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const repo=process.argv[2];
const output=process.argv[3];
const p=f=>path.join(repo,f);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const auditRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/win32-broker-native-checks.json';
assert.equal(sha(fs.readFileSync(p(auditRel))),'6d4e1eed0c576e2a882905a61e07bb4386264ef72d1d5011631964117c1e004d');
const submitted=read(auditRel);
let hashes=0;
for(const [f,h] of Object.entries(submitted.submittedHashes)){assert.equal(sha(fs.readFileSync(p(f))),h,f);hashes++;}
const pg='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
const sources=read(pg+'registration.json').sources;
const artifacts=read(pg+'manifest.json');
for(const [f,h] of Object.entries(sources))assert.equal(sha(fs.readFileSync(p(f))),h,f);
for(const [f,h] of Object.entries(artifacts))assert.equal(sha(fs.readFileSync(p(pg+f))),h,f);
const {Win32JobBrokerClient,Win32JobContainmentBackend}=await import(pathToFileURL(p('calibration/region-lab/lib/timing-r1-win32-broker-adapter.mjs')));
const makeFake=()=>{
 const b=Object.create(Win32JobBrokerClient.prototype);
 b.now=()=>0;b.timeOrigin=0;
 return b;
};
const launchResult={ok:true,jobId:'job-review',pid:12345,identityToken:'review',preExecutionBound:true,survivesWorkerTermination:true};
const order=[];
const b=makeFake();
b.launch=async()=>{order.push('broker-launch-reply-received');return launchResult;};
b.waitJobExit=async()=>({exitCode:0,stdout:'',stderr:''});
const backend=new Win32JobContainmentBackend({brokerClient:b});
await backend.launchContained({},()=>{},{scopeId:'review-order',onPreResume:()=>order.push('parent-onPreResume')});
assert.deepEqual(order,['broker-launch-reply-received','parent-onPreResume']);
const cs=fs.readFileSync(p('calibration/region-lab/native/timing-r1-win32-job-broker.cs'),'utf8');
const lines=cs.split(/\r?\n/);
const resumeLine=lines.findIndex(l=>l.includes('uint prevSuspend = NativeMethods.ResumeThread(threadHandle);'))+1;
const successReplyLine=lines.findIndex((l,i)=>i>resumeLine&&l.includes('"\\\"ok\\\":true,\\\"jobId\\\":"'))+1;
assert.ok(resumeLine>0&&successReplyLine>resumeLine);
const failed=makeFake();const rollbackEvents=[];
failed.launch=async()=>launchResult;
failed.terminate=async()=>({ok:false,reason:'TERMINATE_JOB_FAILED'});
failed.verify=async()=>({ok:false,exited:false,verified:false,reason:'JOB_QUERY_FAILED'});
const backendFailed=new Win32JobContainmentBackend({brokerClient:failed});
await assert.rejects(backendFailed.launchContained({},()=>{},{scopeId:'review-rollback',onPreResume:()=>{throw new Error('REGISTRATION_REFUSED');},onRollback:info=>rollbackEvents.push(info)}),/REGISTRATION_REFUSED/);
assert.equal(rollbackEvents[0].rolledBack,true);
const unframed=makeFake();
Object.assign(unframed,{lineBuffer:'',pending:new Map(),jobWaiters:new Map(),jobEvents:new Map()});
unframed.onStdoutData('x'.repeat(8192));
assert.equal(Buffer.byteLength(unframed.lineBuffer),8192);
const framed=makeFake();let response;
Object.assign(framed,{lineBuffer:'',pending:new Map([[1,{resolve:value=>{response=value;}}]]),jobWaiters:new Map(),jobEvents:new Map()});
const oversized=JSON.stringify({reqId:1,ok:true,padding:'x'.repeat(8192)});
framed.onStdoutData(oversized+'\n');
assert.equal(response.ok,true);
assert.ok(Buffer.byteLength(oversized)>4096);
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(receipt.attemptsAuthorized,0);assert.equal(receipt.attemptConsumed,false);
const result={
 date:'2026-11-30',kind:'codex-win32-broker-review',
 submittedAuditSha256:sha(fs.readFileSync(p(auditRel))),submittedFileHashesVerified:hashes,
 preservation:{frozenDiagnosticSources:Object.keys(sources).length,savedPgArtifacts:Object.keys(artifacts).length},
 independentSyntheticCounterexamples:{
  parentRegistrationAfterBrokerLaunch:{order,sourceResumeLine:resumeLine,sourceSuccessReplyLine:successReplyLine},
  rollbackClaimDespiteFailedTerminationAndProof:rollbackEvents[0],
  unboundedControlResponse:{retainedUnterminatedBytes:Buffer.byteLength(unframed.lineBuffer),acceptedOversizedFrameBytes:Buffer.byteLength(oversized),declaredLimitBytes:4096},
 },
 sourceOnlyDeadlineFinding:{terminateWaitMs:2000,shutdownChecksExpiryOnceBeforeLoop:true,remainingBudgetNotPassedToWait:true},
 nativeTests:'submitted 8/8, not independently replayed in this review',
 brokerCompiledOrExecutedByReviewer:false,physicalCampaignExecuted:false,
 acceptance:false,stage8Complete:false,
};
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(result,null,2));
