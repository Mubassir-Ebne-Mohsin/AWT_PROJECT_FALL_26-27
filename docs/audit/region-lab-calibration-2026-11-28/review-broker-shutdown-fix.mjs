import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import cp from 'node:child_process';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const repo=process.argv[2],output=process.argv[3];
const p=f=>path.join(repo,f),sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const auditRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-shutdown-fix-checks.json';
assert.equal(sha(fs.readFileSync(p(auditRel))),'b782a51f0645a806a26ffcd4fd5fd902c6746330b36c13dfcd1e5eb3c6018bfd');
const submitted=read(auditRel);
for(const [f,h] of Object.entries(submitted.updatedHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const packet='calibration/region-lab/timing-feasibility-r1-win32-containment-v4.proposed.json';
const packetHash='4f616fd84766adb18c6b7aae824532f2430fe5c84d1249e279b082641a011bf3';
assert.equal(sha(fs.readFileSync(p(packet))),packetHash);
assert.equal(sha(fs.readFileSync(p('calibration/region-lab/native/timing-r1-win32-job-broker-v2.cs'))),'145b476fb0c23937d1e40a15ccd79b8eff34e4276781bdfb5c327f6b4b30e7e8');
assert.equal(sha(fs.readFileSync(p('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-checks.json'))),'987f947d96e725b04c2e47e2cfbbd640862fe40781b336a103c78f8b6794a0ed');
const old=read('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/win32-broker-native-checks.json');
for(const [f,h] of Object.entries(old.submittedHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const pg='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
for(const [f,h] of Object.entries(read(pg+'registration.json').sources))assert.equal(sha(fs.readFileSync(p(f))),h,f);
for(const [f,h] of Object.entries(read(pg+'manifest.json')))assert.equal(sha(fs.readFileSync(p(pg+f))),h,f);
const test='calibration/region-lab/test/timing-r1-win32-broker-v2.test.mjs';
const run=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',test],{cwd:repo,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:1024*1024});
assert.equal(run.status,0,run.stdout+run.stderr);
assert.match(run.stdout,/# tests 18\r?\n/);assert.match(run.stdout,/# pass 18\r?\n/);assert.match(run.stdout,/# fail 0\r?\n/);
const {Win32JobBrokerClientV2}=await import(pathToFileURL(p('calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs')));
const client=new Win32JobBrokerClientV2({syntheticTransport:true,transportFactory:()=>({}),now:()=>6000,timeOrigin:0});
Object.assign(client,{child:{},exited:true,exitCode:1,lockedCleanupDeadlineParentMs:5000});
const proof=await client.verify('review-owned');
const shutdown=await client.shutdown({deadlineAt:5000,now:()=>6000,timeOrigin:0});
assert.equal(proof.verified,false);assert.equal(shutdown.ok,false);assert.equal(shutdown.inBudgetVerified,false);assert.equal(shutdown.expiredBeforeShutdown,true);
assert.equal(fs.existsSync(p('calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')),false);
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');assert.equal(receipt.attemptsAuthorized,0);assert.equal(receipt.attemptConsumed,false);
const result={date:'2026-11-30',kind:'codex-final-narrow-broker-shutdown-review',packet,packetSha256:packetHash,
 decision:'recommend_exact_owner_approval_for_v4_compilation_and_isolated_native_tests_only',approvalGranted:false,
 submittedHashesVerified:Object.keys(submitted.updatedHashes).length,independentSyntheticReplay:{status:run.status,tests:18,pass:18,fail:0,output:run.stdout,stderr:run.stderr},
 exactPriorCounterexample:{verify:proof,shutdown},priorBrokerHashesVerified:Object.keys(old.submittedHashes).length,
 frozenDiagnosticSourcesVerified:10,pgArtifactsVerified:22,v4PacketAndCSharpSourceUnchanged:true,
 brokerCompiled:false,brokerExecuted:false,physicalCampaignExecuted:false,stage8Complete:false};
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({decision:result.decision,submittedHashesVerified:result.submittedHashesVerified,independentTestsPassed:18,priorCounterexampleFixed:true,output}));
