import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const repo=process.argv[2],output=process.argv[3];
const p=f=>path.join(repo,f);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(p(f),'utf8'));
const auditRel='docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker-v2/win32-broker-v2-checks.json';
assert.equal(sha(fs.readFileSync(p(auditRel))),'987f947d96e725b04c2e47e2cfbbd640862fe40781b336a103c78f8b6794a0ed');
const audit=read(auditRel);
let verified=0;
for(const [f,h] of Object.entries(audit.submittedHashes)){assert.equal(sha(fs.readFileSync(p(f))),h,f);verified++;}
const oldAudit=read('docs/audit/stage8-antigravity-takeover/timing-r1-win32-broker/win32-broker-native-checks.json');
for(const [f,h] of Object.entries(oldAudit.submittedHashes))assert.equal(sha(fs.readFileSync(p(f))),h,f);
const pg='calibration/region-lab/pg-stability-runs/pg-stability-20261129-ready/';
for(const [f,h] of Object.entries(read(pg+'registration.json').sources))assert.equal(sha(fs.readFileSync(p(f))),h,f);
for(const [f,h] of Object.entries(read(pg+'manifest.json')))assert.equal(sha(fs.readFileSync(p(pg+f))),h,f);
assert.equal(fs.existsSync(p('calibration/region-lab/native/timing-r1-win32-job-broker-v2.exe')),false);
const {Win32JobBrokerClientV2}=await import(pathToFileURL(p('calibration/region-lab/lib/timing-r1-win32-broker-adapter-v2.mjs')));
const broker=Object.create(Win32JobBrokerClientV2.prototype);
Object.assign(broker,{
 child:{},exited:true,exitCode:1,protocolFault:null,
 now:()=>6000,timeOrigin:0,lockedCleanupDeadlineParentMs:5000,
});
const proof=await broker.verify('owned-job-with-no-exit-proof');
assert.equal(proof.exited,false);
assert.equal(proof.verified,false);
const shutdown=await broker.shutdown({deadlineAt:5000,now:()=>6000,timeOrigin:0});
assert.equal(shutdown.inBudgetVerified,true);
assert.equal(shutdown.exitCode,1);
const receipt=read('calibration/region-lab/approval.timing-feasibility-r1.json');
assert.equal(receipt.attemptsAuthorized,0);assert.equal(receipt.attemptConsumed,false);
const result={
 date:'2026-11-30',kind:'codex-broker-v2-corrective-review',
 submittedAuditSha256:sha(fs.readFileSync(p(auditRel))),submittedFileHashesVerified:verified,
 preservation:{priorBrokerSubmittedHashes:Object.keys(oldAudit.submittedHashes).length,frozenDiagnosticSources:10,pgArtifacts:22},
 independentSyntheticSuite:{tests:16,pass:16,fail:0,method:'Direct node --test --test-reporter=tap; native source check is static, not compilation'},
 independentShutdownCounterexample:{state:{brokerExited:true,exitCode:1,currentMs:6000,deadlineMs:5000,protocolFault:null},verify:proof,shutdown},
 decision:'narrow_shutdown_proof_correction_before_native_freeze',
 v4ProtocolDirectionAccepted:true,approvalGranted:false,brokerCompiled:false,brokerExecuted:false,physicalCampaignExecuted:false,stage8Complete:false,
};
fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(result,null,2));
