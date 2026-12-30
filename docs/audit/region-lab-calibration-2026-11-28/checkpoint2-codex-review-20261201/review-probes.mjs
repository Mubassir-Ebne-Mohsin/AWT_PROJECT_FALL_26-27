import fs from 'node:fs';
import assert from 'node:assert/strict';
import cp from 'node:child_process';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const root='C:/ADVANCED WEB TECH/AWT_PROJECT_FALL_26-27/STRESSFORGE';
const mod=async f=>import(pathToFileURL(path.join(root,f)).href);
const read=f=>JSON.parse(fs.readFileSync(path.join(root,f),'utf8'));
const sha=f=>createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex');
const packageFile='docs/audit/stage8-antigravity-takeover/timing-screen-package-20261201/timing-r1-v4-final-package-20261201.json';
const pkg=read(packageFile);
const {hash,makePlans,packet,authorization}=await mod('calibration/region-lab/lib/timing-r1-core.mjs');
const {timingSourcesV4}=await mod('calibration/region-lab/lib/timing-r1-harness-v4.mjs');
const inventory=timingSourcesV4(root);
assert.equal(sha(packageFile).slice(0,8),'2e0636de');
assert.deepEqual(inventory,pkg.finalSourcePins);assert.equal(hash(inventory),pkg.finalSourceInventorySha256);
assert.deepEqual(pkg.unchangedLimits,packet().limits);assert.deepEqual(pkg.unchangedAnalysis,packet().analysis);
assert.equal(pkg.unchangedSchedule.seed,packet().workload.seed);
for(const key of ['warmupMs','observationMs','drainMs','cooldownMs'])assert.equal(pkg.unchangedSchedule[key],packet().workload[key]);
const expected=makePlans().map(p=>({...p.cell,planSha256:p.sha256,scheduledRoots:p.roots.length}));
assert.deepEqual(pkg.unchangedSchedule.plans,expected);
const refs=[];
for(const group of [pkg.protocolAndContainmentPins,pkg.frozenBrokerAndRuntimeProvenance])for(const value of Object.values(group))if(value.file&&value.sha256){assert.equal(sha(value.file),value.sha256);refs.push(value.file);}
for(const v of Object.values(pkg.verificationAndReviewChain)){
 for(const [f,h] of [['report','sha256'],['audit',v.report?'auditSha256':'sha256'],['evidence',v.evidenceSha256?'evidenceSha256':'sha256'],['handoff','handoffSha256']])if(v[f]&&v[h]){assert.equal(sha(v[f]),v[h]);refs.push(v[f]);}
}
assert.equal(sha(pkg.supersedesHistoricalDraft.json),pkg.supersedesHistoricalDraft.jsonSha256);
assert.equal(sha(pkg.supersedesHistoricalDraft.guide),pkg.supersedesHistoricalDraft.guideSha256);
const baseline=read('docs/audit/region-lab-calibration-2026-11-28/v4-integration-correction-20261201/baseline.json');
for(const [f,h] of Object.entries(baseline.preservation))assert.equal(sha(f),h);
assert.equal(sha(pkg.attemptAndReceiptContract.currentReceiptFile),pkg.attemptAndReceiptContract.currentReceiptSha256);
const receipt=read(pkg.attemptAndReceiptContract.currentReceiptFile);assert.equal(receipt.attemptsAuthorized,0);
const cli=[];for(const args of [['--preflight'],['--measure',pkg.proposedRunId]]){
 const r=cp.spawnSync(process.execPath,['--max-old-space-size=192','calibration/region-lab/timing-feasibility-v4.mjs',...args],{cwd:root,encoding:'utf8',windowsHide:true,timeout:15000});const out=JSON.parse(r.stdout);
 assert.equal(r.status,2);assert.equal(out.error,'TIMING_R1_PHYSICAL_NOT_AUTHORIZED');assert.equal(out.ledgerExists,false);assert.equal(out.attemptConsumed,false);cli.push({args,status:r.status,out});
}
// Pure/stubbed counterexample: never writes or activates a receipt and cannot spawn a broker.
const wrong={...receipt,measurementExecution:'explicitly_authorized',attemptsAuthorized:1,attemptConsumed:false,packageSha256:'0'.repeat(64),finalSourceInventorySha256:'0'.repeat(64),runId:pkg.proposedRunId};
assert.equal(authorization(wrong,{physical:true}),true);
const {Win32JobBrokerClientV2}=await mod('calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs');
const {runTimingCampaignV4}=await mod('calibration/region-lab/lib/timing-r1-harness-v4.mjs');
const names=['start','shutdown','destroyStdinForEof'];const originals=Object.fromEntries(names.map(n=>[n,Win32JobBrokerClientV2.prototype[n]]));let startReached=0,error=null;
try{
 Win32JobBrokerClientV2.prototype.start=function(){startReached++;throw Error('CODEX_STUB_STOP_BEFORE_ANY_OS_SPAWN');};
 Win32JobBrokerClientV2.prototype.shutdown=async()=>({ok:false,inBudgetVerified:false});
 Win32JobBrokerClientV2.prototype.destroyStdinForEof=()=>{};
 await assert.rejects(runTimingCampaignV4({runId:'timing-r1-unapproved-run',receipt:wrong,containmentReceipt:read('calibration/region-lab/approval.timing-feasibility-r1-win32-containment-v4.json')}),e=>{error=e.message;return error==='CODEX_STUB_STOP_BEFORE_ANY_OS_SPAWN';});
 assert.equal(startReached,1);
}finally{for(const n of names)Win32JobBrokerClientV2.prototype[n]=originals[n];}
const result={packageSha256:sha(packageFile),inventorySha256:hash(inventory),sourcePins:Object.keys(inventory).length,plans:expected.length,frozenPreserved:Object.keys(baseline.preservation).length,reviewProvenanceRefs:refs.length,cli,counterexample:{inMemoryReceiptOnly:true,nativeBrokerStubbed:true,nativeWorkloads:false,wrongPackageHash:wrong.packageSha256,wrongInventoryHash:wrong.finalSourceInventorySha256,receiptRunId:wrong.runId,requestedRunId:'timing-r1-unapproved-run',brokerStartReached:startReached,error},receiptUnchanged:sha(pkg.attemptAndReceiptContract.currentReceiptFile)===pkg.attemptAndReceiptContract.currentReceiptSha256};
fs.writeFileSync(new URL('./checkpoint2-review-evidence.json',import.meta.url),JSON.stringify(result,null,2),{flag:'wx'});console.log(JSON.stringify(result));
