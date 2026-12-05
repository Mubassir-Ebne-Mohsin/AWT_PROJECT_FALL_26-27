import fs from'node:fs';import assert from'node:assert/strict';import{pathToFileURL}from'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const{Win32JobBrokerClientV4}=await import(pathToFileURL(root+'/calibration/region-lab/lib/timing-r2-win32-broker-client-v4.mjs'));
const receipt=JSON.parse(fs.readFileSync(root+'/calibration/region-lab/approval.timing-feasibility-r2.json','utf8'));
function probe(widen, at=7000){const c=new Win32JobBrokerClientV4({receipt,syntheticTransport:true,now:()=>at,timeOrigin:1000000,expectedHelperBinarySha256:'a'.repeat(64),transportFactory:()=>{throw Error('NO_NATIVE')}});
c.exited=true;c.exitCode=0;c.cutoffLocked=true;c.cutoffAcknowledged=true;c.brokerCutoffTicks=50000000;c.lockedCleanupDeadlineParentMs=6000;c.lockedCleanupDeadlineEpochMs=1006000;c.helloAnchor={sessionId:'s'};c.activeJobIds.add('job-1');
c.handleBrokerMessage({type:'emergency-cleanup-proof',sessionId:'s',trigger:'STDIN_EOF',cutoffBoundByParent:true,brokerCutoffTicks:50000000,expiredBeforeOrDuringCleanup:false,inBudgetVerified:true,allVerifiedEmpty:true,unresolvedCount:0,jobs:[{jobId:'job-1',scopeId:'scope',pid:123,identityToken:'s:job-1:123',exited:true,verified:true,rootExited:true,descendantsChecked:true,lateAfterCutoff:false,assignedCount:0,remainingPids:[],reason:null}]});
const result=c.getVerifiedEmergencyJobProof({jobId:'job-1',expectedTrigger:'STDIN_EOF',expectedPid:123,expectedIdentityToken:'s:job-1:123',expectedExitCode:0,...(widen?{deadlineAt:12000,cleanupDeadlineEpochMs:1012000}:{})});
return{widen,lockedDeadlineAt:6000,proofReceivedAt:at,verificationAt:at,result,ownershipRetained:c.activeJobIds.has('job-1')}}
const defaultCase=probe(false),widened=probe(true);assert.equal(defaultCase.result.verified,false);assert.equal(defaultCase.ownershipRetained,true);assert.equal(widened.result.verified,false);assert.equal(widened.ownershipRetained,true);
const positive=probe(true,3500);assert.equal(positive.result.verified,true);assert.equal(positive.ownershipRetained,false);fs.writeFileSync(new URL('./codex-stage-b-v6-positive-evidence.json',import.meta.url),JSON.stringify({defaultCase,widened,positive,nativeExecutions:0},null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({defaultRejected:!defaultCase.result.verified,widenedAccepted:widened.result.verified,widenedDeletedOwnership:!widened.ownershipRetained}));


